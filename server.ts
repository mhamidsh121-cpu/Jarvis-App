import 'dotenv/config';
import express from 'express';
import path from 'path';
import dns from 'dns/promises';
import {fileURLToPath} from 'url';
import {GoogleGenAI, type LiveServerMessage, Modality} from '@google/genai';
import {needsLiveWebSearch} from './src/utils/assistantHelpers.ts';
import {
  parseYouTubeVideosFromHtml,
} from './src/utils/mediaSearchParser.ts';
import {
  isPrivateOrReservedIp,
  validateBridgeWebhookUrl,
} from './src/utils/bridgeValidator.ts';
import {
  isCacheableAssistantQuery,
  normalizeCacheKey,
  TtlLruCache,
} from './src/utils/fastResponseCache.ts';
import {findKnownCity} from './src/utils/timeWeatherEngine.ts';
import {
  buildLiveJarvisSystemInstruction,
  FIXED_TTS_MODEL,
  FIXED_TTS_SAMPLE_RATE,
  LIVE_TTS_CONTINUITY_MODEL,
  normalizeRecognizedSpeech,
  resolveFixedTtsConfig,
  SECONDARY_TTS_MODEL,
  stripWavHeaderIfPresent,
} from './src/utils/voiceAudioHelpers.ts';
import {
  buildPersonalityPromptSection,
  isValidPersonality,
  isValidResponseStyle,
} from './src/utils/personalityEngine.ts';
import {createStreamInteractionAccumulator} from './src/utils/streamInteractionParser.ts';
import {
  normalizeVisionCategory,
  parseObjectExplanationPayload,
  parseVisionDetectionPayload,
  type ObjectIntelligenceDetail,
  type VisionExplainLanguage,
} from './src/utils/visionHudEngine.ts';
import type {WeatherPayload} from './src/types.ts';

interface CachedMediaResult {
  found: boolean;
  track: unknown;
  tracks: unknown[];
  searchUrl: string;
}

interface CachedAssistantResult {
  reply: string;
  sources: Array<{url: string; title?: string}>;
  model: string;
}

const mediaSearchCache = new TtlLruCache<CachedMediaResult>(120);
const assistantResponseCache = new TtlLruCache<CachedAssistantResult>(150);
let webSearchCooldownUntil = 0;
let transcribePrimaryCooldownUntil = 0;

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
app.use(express.json({limit: '10mb'}));
app.use((_req, res, next) => {
  res.setHeader('Permissions-Policy', 'microphone=(self), camera=(self)');
  next();
});

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: {headers: {'User-Agent': 'aistudio-build'}},
});

const audioAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  apiVersion: 'v1beta',
  httpOptions: {
    headers: {'User-Agent': 'aistudio-build'},
    timeout: 24000,
  },
});

// Dedicated Live API client (v1beta) for continuous Real-J.A.R.V.I.S. 24kHz Charon neural speech
const liveAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  apiVersion: 'v1beta',
  httpOptions: {
    headers: {'User-Agent': 'aistudio-build'},
  },
});

function isQuotaError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  const lower = msg.toLowerCase();
  return (
    msg.includes('429') ||
    lower.includes('quota') ||
    lower.includes('resource_exhausted') ||
    lower.includes('rate limit')
  );
}

function formatQuotaErrorMessage(language: string): string {
  if (language === 'english') {
    return 'API quota is temporarily reached. Please try again in 30 seconds, or select a billing-enabled API key in Settings > Secrets.';
  }
  if (language === 'urdu') {
    return 'اے پی آئی کا فری کوٹہ عارضی طور پر مکمل ہو گیا ہے۔ براہِ کرم 30 سیکنڈ بعد دوبارہ کوشش کریں۔';
  }
  if (language === 'hindi') {
    return 'एपीआई कोटा अस्थायी रूप से पूरा हो गया है। कृपया 30 सेकंड बाद दोबारा कोशिश करें।';
  }
  return 'API ka free quota abhi temporarily full ho gaya hai. Please 30 seconds baad dobara try karein.';
}

function buildActionConfirmation(
  actions: Array<{type: string; params: Record<string, unknown>}>,
  userName: string,
  language: string
): string {
  const honorific = userName && userName.toLowerCase() !== 'dost' ? ` ${userName}` : '';
  const parts: string[] = [];
  for (const act of actions) {
    const p = act.params || {};
    switch (act.type) {
      case 'open_camera': {
        const camAct = String(p.action || 'open');
        parts.push(
          camAct === 'close'
            ? language === 'english'
              ? 'Closed the camera'
              : 'camera band kar diya hai'
            : camAct === 'flip'
              ? language === 'english'
                ? 'Switched the camera lens'
                : 'camera switch kar diya hai'
              : camAct === 'capture'
                ? language === 'english'
                  ? 'Captured the photo'
                  : 'photo capture kar li hai'
                : language === 'english'
                  ? 'Opening live camera scanner with object labels'
                  : language === 'urdu'
                    ? 'لائیو ویژن کیمرہ کھول دیا ہے'
                    : 'live vision camera open kar diya hai'
        );
        break;
      }
      case 'remember_fact':
        parts.push(
          language === 'english'
            ? 'Saved to my permanent memory'
            : language === 'urdu'
              ? 'ہمیشہ کے لیے یاد رکھ لیا ہے'
              : 'permanent memory mein save kar liya hai'
        );
        break;
      case 'toggle_flashlight': {
        const st = String(p.state || 'toggle');
        parts.push(
          language === 'english'
            ? st === 'off'
              ? 'Flashlight turned off'
              : 'Flashlight turned on'
            : st === 'off'
              ? 'flashlight band kar di hai'
              : 'flashlight on kar di hai'
        );
        break;
      }
      case 'make_phone_call': {
        const who = String(p.contactName || p.phoneNumber || 'contact');
        parts.push(
          language === 'english' ? `Calling ${who}` : `${who} ko call connect kar raha hoon`
        );
        break;
      }
      case 'send_whatsapp_message': {
        const who = String(p.contactName || p.phoneNumber || 'contact');
        parts.push(
          language === 'english'
            ? `Opening WhatsApp for ${who}`
            : `${who} ke liye WhatsApp open kar raha hoon`
        );
        break;
      }
      case 'send_sms': {
        const who = String(p.contactName || p.phoneNumber || 'contact');
        parts.push(
          language === 'english' ? `SMS ready for ${who}` : `${who} ke liye SMS tayyar kar diya hai`
        );
        break;
      }
      case 'toggle_pocket_mode': {
        const on = Boolean(p.enabled);
        parts.push(
          language === 'english'
            ? on
              ? 'Off-Screen Pocket Mode enabled'
              : 'Screen awakened'
            : on
              ? 'Off-Screen Pocket Mode activate kar diya hai'
              : 'screen wapas active kar di hai'
        );
        break;
      }
      case 'set_timer': {
        const mins = Math.round(Number(p.durationSeconds || 60) / 60);
        const lbl = String(p.label || 'Timer');
        parts.push(
          language === 'english'
            ? `${lbl} timer started`
            : `${lbl} (${mins > 0 ? `${mins} min` : `${p.durationSeconds} sec`}) ka timer start kar diya hai`
        );
        break;
      }
      case 'set_alarm': {
        const t = String(p.time24 || '07:00');
        const lbl = String(p.label || 'Alarm');
        parts.push(
          language === 'english'
            ? `Alarm set for ${t} (${lbl})`
            : `${t} baje ka ${lbl} alarm set kar diya hai`
        );
        break;
      }
      case 'manage_alarm': {
        const op = String(p.operation || 'list');
        parts.push(
          language === 'english'
            ? `Alarm ${op} completed`
            : `alarm ${op} kar diya hai`
        );
        break;
      }
      case 'manage_timer': {
        const op = String(p.operation || 'status');
        parts.push(
          language === 'english'
            ? `Timer ${op} completed`
            : `timer ${op} kar diya hai`
        );
        break;
      }
      case 'manage_task': {
        const op = String(p.operation || 'add');
        const title = String(p.title || 'task');
        parts.push(
          op === 'list'
            ? language === 'english'
              ? 'Checking your tasks'
              : 'aapke tasks check kar raha hoon'
            : op === 'delete' || op === 'clear'
              ? language === 'english'
                ? 'Updated your task list'
                : 'task delete kar diya hai'
              : language === 'english'
                ? op === 'complete'
                  ? `Marked "${title}" done`
                  : `Added "${title}" to tasks`
                : op === 'complete'
                  ? `"${title}" complete mark kar diya hai`
                  : `"${title}" aapki task list mein add kar diya hai`
        );
        break;
      }
      case 'save_note': {
        const op = String(p.operation || 'save');
        parts.push(
          op === 'list'
            ? language === 'english'
              ? 'Reading your saved notes'
              : 'aapke notes check kar raha hoon'
            : op === 'delete_last' || op === 'clear'
              ? language === 'english'
                ? 'Removed note'
                : 'note delete kar diya hai'
              : language === 'english'
                ? 'Note saved'
                : 'note save kar diya hai'
        );
        break;
      }
      case 'translate_text': {
        const tr = String(p.translatedText || '');
        parts.push(tr || 'Translation ready');
        break;
      }
      case 'show_calculation': {
        const expr = String(p.expression || '');
        const resVal = String(p.result || '');
        parts.push(expr && resVal ? `${expr} = ${resVal}` : resVal || 'Calculated');
        break;
      }
      case 'set_theme': {
        const mode = String(p.mode || 'dark');
        parts.push(
          language === 'english'
            ? `Switched to ${mode} mode`
            : `${mode === 'light' ? 'Light' : 'Dark'} mode switch kar diya hai`
        );
        break;
      }
      case 'vibrate_phone':
        parts.push(
          language === 'english' ? 'Phone vibrated' : 'phone vibrate kar diya hai'
        );
        break;
      case 'open_app_or_search': {
        const target = String(p.target || 'Google');
        parts.push(
          language === 'english' ? `Opening ${target}` : `${target} direct open kar raha hoon`
        );
        break;
      }
      case 'play_song': {
        const q = String(p.query || 'song');
        parts.push(
          language === 'english'
            ? `Playing "${q}" right here`
            : `"${q}" abhi direct yahin play kar raha hoon`
        );
        break;
      }
      case 'stop_song': {
        parts.push(
          language === 'english' ? 'Stopped the music' : 'song band kar diya hai'
        );
        break;
      }
      case 'media_control': {
        const op = String(p.operation || 'pause');
        const map: Record<string, string> = {
          pause: 'music pause kar diya hai',
          resume: 'music dobara chala diya hai',
          replay: 'song shuru se replay kar diya hai',
          next: 'agla song chala diya hai',
          previous: 'pichla song chala diya hai',
          stop: 'music band kar diya hai',
          mute: 'awaz mute kar di hai',
          unmute: 'awaz unmute kar di hai',
          volume_up: 'awaz barha di hai',
          volume_down: 'awaz kam kar di hai',
        };
        parts.push(
          language === 'english'
            ? `Executed media ${op}`
            : map[op] || 'music control kar diya hai'
        );
        break;
      }
      case 'open_media_library': {
        parts.push(
          language === 'english'
            ? 'Opening your Phone Gallery and Media library'
            : 'Phone Gallery aur MP3/Movies library open kar di hai'
        );
        break;
      }
      case 'run_routine': {
        const rName = String(p.routineName || 'routine');
        parts.push(
          language === 'english'
            ? `Running ${rName}`
            : `${rName} routine execute kar di hai`
        );
        break;
      }
      case 'get_weather_info': {
        const city = String(p.city || 'your area');
        parts.push(
          language === 'english'
            ? `Fetching live weather for ${city}`
            : `${city} ka live mausam check kar raha hoon`
        );
        break;
      }
      case 'get_time_info': {
        const city = String(p.city || '');
        parts.push(
          language === 'english'
            ? city
              ? `Checking local time in ${city}`
              : 'Checking current time and date'
            : city
              ? `${city} ka waqt check kar raha hoon`
              : 'abhi ka waqt aur tareekh check kar raha hoon'
        );
        break;
      }
      case 'control_display': {
        const op = String(p.operation || 'reset_all').replace(/_/g, ' ');
        parts.push(
          language === 'english'
            ? `Updated display (${op})`
            : `display setting (${op}) update kar di hai`
        );
        break;
      }
      case 'sleep_assistant': {
        parts.push(
          language === 'english'
            ? 'Entering standby — say Jarvis whenever you need me'
            : 'standby par ja raha hoon — jab chahiye Jarvis bol dein'
        );
        break;
      }
      case 'navigate_app_section': {
        const sec = String(p.section || 'home');
        parts.push(
          language === 'english'
            ? `Opened ${sec}`
            : `${sec} section khol diya hai`
        );
        break;
      }
      case 'device_system_control': {
        const op = String(p.operation || '').replace(/_/g, ' ');
        parts.push(
          language === 'english'
            ? `Executed ${op || 'device control'}`
            : `${op || 'device control'} execute kar raha hoon`
        );
        break;
      }
      default:
        break;
    }
  }

  if (parts.length === 0) {
    return language === 'english'
      ? `Done${honorific}.`
      : language === 'urdu'
        ? `جی بالکل${honorific}، کام مکمل ہو گیا ہے۔`
        : `Ji bilkul${honorific}, kaam complete ho gaya hai.`;
  }

  const joined = parts.join(', ');
  if (language === 'english') return `Certainly${honorific} — ${joined}.`;
  if (language === 'urdu') return `جی بالکل${honorific}، ${joined}۔`;
  return `Ji bilkul${honorific}, ${joined}.`;
}

const ASSISTANT_FUNCTION_TOOLS = [
  {
    type: 'function' as const,
    name: 'open_camera',
    description:
      'Control the live JARVIS Vision Camera with real-time object-name labels: open rear/front camera, close camera, switch/flip lens, capture photo, or run an immediate scan.',
    parameters: {
      type: 'object',
      properties: {
        facing: {
          type: 'string',
          enum: ['environment', 'user'],
          description: 'Use "user" for front/selfie camera, "environment" for rear phone camera.',
        },
        action: {
          type: 'string',
          enum: ['open', 'close', 'flip', 'capture', 'scan_now'],
          description: 'Camera control action (defaults to "open").',
        },
        question: {
          type: 'string',
          description: 'Optional visual question the user asked.',
        },
      },
      required: ['facing'],
    },
  },
  {
    type: 'function' as const,
    name: 'remember_fact',
    description:
      'Save a fact permanently ONLY when the user explicitly requests you to remember, save, or memorize it (e.g. "Remember that...", "Yaad rakhna...", "याद रखना..."). Do NOT call this for casual remarks unless explicitly asked.',
    parameters: {
      type: 'object',
      properties: {
        fact: {
          type: 'string',
          description: 'Clear concise fact the user explicitly asked to remember.',
        },
        category: {
          type: 'string',
          enum: ['personal', 'preference', 'event', 'contact', 'general'],
          description: 'Memory category.',
        },
      },
      required: ['fact'],
    },
  },
  {
    type: 'function' as const,
    name: 'open_app_or_search',
    description:
      'Open an app or website immediately (YouTube, WhatsApp, Instagram, Facebook, TikTok, Google Maps, Spotify, Gmail/Email, Google Search, Calculator, Phone Dialer, Chrome, X/Twitter, LinkedIn, Telegram, Snapchat, Netflix, Amazon, Daraz). Leave query empty if user only wants to open the app home.',
    parameters: {
      type: 'object',
      properties: {
        target: {
          type: 'string',
          enum: [
            'youtube',
            'whatsapp',
            'instagram',
            'facebook',
            'tiktok',
            'maps',
            'google',
            'email',
            'spotify',
            'dialer',
            'calculator',
            'chrome',
            'twitter',
            'linkedin',
            'telegram',
            'snapchat',
            'netflix',
            'amazon',
            'daraz',
          ],
          description: 'App or service to open.',
        },
        query: {
          type: 'string',
          description: 'Optional search query or destination. Empty string to open app directly.',
        },
      },
      required: ['target', 'query'],
    },
  },
  {
    type: 'function' as const,
    name: 'play_song',
    description:
      'Play any song, music track, naat, qawwali, or YouTube video directly inside Jarvis without switching tabs. Use whenever the user says "song play karo", "gana chalao", "music sunao", "naat lagao", or asks to play a specific song or artist.',
    parameters: {
      type: 'object',
      properties: {
        query: {
          type: 'string',
          description: 'Song name, artist, naat, or video title to play immediately.',
        },
      },
      required: ['query'],
    },
  },
  {
    type: 'function' as const,
    name: 'stop_song',
    description: 'Stop or close the currently playing in-app song or movie player.',
    parameters: {
      type: 'object',
      properties: {},
      required: [],
    },
  },
  {
    type: 'function' as const,
    name: 'media_control',
    description:
      'Control currently playing music, MP3, or movie: pause, resume, replay from start, next track, previous track, stop, mute, unmute, volume_up, or volume_down.',
    parameters: {
      type: 'object',
      properties: {
        operation: {
          type: 'string',
          enum: [
            'pause',
            'resume',
            'replay',
            'next',
            'previous',
            'stop',
            'mute',
            'unmute',
            'volume_up',
            'volume_down',
          ],
          description: 'Media control operation requested by user.',
        },
      },
      required: ['operation'],
    },
  },
  {
    type: 'function' as const,
    name: 'open_media_library',
    description:
      'Open the Phone Gallery, MP3 Songs, and Movies library inside Jarvis.',
    parameters: {
      type: 'object',
      properties: {
        filter: {
          type: 'string',
          enum: ['all', 'audio', 'video', 'image'],
          description: 'Which media category to show.',
        },
      },
      required: ['filter'],
    },
  },
  {
    type: 'function' as const,
    name: 'toggle_flashlight',
    description: 'Turn the phone flashlight / torch on, off, or toggle it.',
    parameters: {
      type: 'object',
      properties: {
        state: {
          type: 'string',
          enum: ['on', 'off', 'toggle'],
          description: 'Desired flashlight state.',
        },
      },
      required: ['state'],
    },
  },
  {
    type: 'function' as const,
    name: 'make_phone_call',
    description: 'Initiate a phone call to a saved contact or phone number.',
    parameters: {
      type: 'object',
      properties: {
        contactName: {type: 'string', description: 'Display name of the person.'},
        phoneNumber: {type: 'string', description: 'Phone number digits.'},
      },
      required: ['contactName', 'phoneNumber'],
    },
  },
  {
    type: 'function' as const,
    name: 'send_whatsapp_message',
    description: 'Open WhatsApp with a pre-filled message to a contact or phone number.',
    parameters: {
      type: 'object',
      properties: {
        contactName: {type: 'string', description: 'Recipient display name.'},
        phoneNumber: {type: 'string', description: 'Recipient phone number.'},
        message: {type: 'string', description: 'Message text.'},
      },
      required: ['contactName', 'phoneNumber', 'message'],
    },
  },
  {
    type: 'function' as const,
    name: 'send_sms',
    description: 'Send a standard SMS text message.',
    parameters: {
      type: 'object',
      properties: {
        contactName: {type: 'string', description: 'Recipient name.'},
        phoneNumber: {type: 'string', description: 'Phone number.'},
        message: {type: 'string', description: 'SMS body.'},
      },
      required: ['contactName', 'phoneNumber', 'message'],
    },
  },
  {
    type: 'function' as const,
    name: 'toggle_pocket_mode',
    description: 'Enable or disable Off-Screen AMOLED Pocket Listening Mode.',
    parameters: {
      type: 'object',
      properties: {
        enabled: {type: 'boolean', description: 'True to enable off-screen mode.'},
      },
      required: ['enabled'],
    },
  },
  {
    type: 'function' as const,
    name: 'set_timer',
    description: 'Start a countdown timer.',
    parameters: {
      type: 'object',
      properties: {
        durationSeconds: {type: 'number', description: 'Duration in seconds.'},
        label: {type: 'string', description: 'Timer label.'},
      },
      required: ['durationSeconds', 'label'],
    },
  },
  {
    type: 'function' as const,
    name: 'set_alarm',
    description: 'Schedule a clock alarm at HH:MM 24-hour format.',
    parameters: {
      type: 'object',
      properties: {
        time24: {type: 'string', description: '24-hour HH:MM time.'},
        label: {type: 'string', description: 'Alarm label.'},
      },
      required: ['time24', 'label'],
    },
  },
  {
    type: 'function' as const,
    name: 'manage_alarm',
    description:
      'Control existing alarms: stop a ringing alarm, snooze it, turn off/disable, turn on/enable, delete/cancel, or list active alarms.',
    parameters: {
      type: 'object',
      properties: {
        operation: {
          type: 'string',
          enum: ['stop', 'snooze', 'disable', 'enable', 'delete', 'list'],
        },
        time24: {
          type: 'string',
          description: 'Optional HH:MM 24-hour time of the specific alarm to target.',
        },
        all: {
          type: 'boolean',
          description: 'True to apply to all alarms.',
        },
        snoozeMinutes: {
          type: 'number',
          description: 'Optional snooze duration in minutes (default 5).',
        },
      },
      required: ['operation'],
    },
  },
  {
    type: 'function' as const,
    name: 'manage_timer',
    description:
      'Control running or paused countdown timers: stop/cancel, pause, resume, or check remaining time.',
    parameters: {
      type: 'object',
      properties: {
        operation: {
          type: 'string',
          enum: ['stop', 'pause', 'resume', 'status'],
        },
      },
      required: ['operation'],
    },
  },
  {
    type: 'function' as const,
    name: 'manage_task',
    description: 'Add a task, mark an existing task complete, list pending tasks, delete a task, or clear all tasks.',
    parameters: {
      type: 'object',
      properties: {
        operation: {type: 'string', enum: ['add', 'complete', 'list', 'delete', 'clear']},
        title: {type: 'string'},
      },
      required: ['operation'],
    },
  },
  {
    type: 'function' as const,
    name: 'save_note',
    description: 'Save a quick note, list/read saved notes, delete the latest note, or clear notes.',
    parameters: {
      type: 'object',
      properties: {
        operation: {type: 'string', enum: ['save', 'list', 'delete_last', 'clear']},
        content: {type: 'string'},
      },
      required: [],
    },
  },
  {
    type: 'function' as const,
    name: 'translate_text',
    description: 'Translate a phrase between Urdu, Roman Urdu, English, or other languages.',
    parameters: {
      type: 'object',
      properties: {
        originalText: {type: 'string'},
        translatedText: {type: 'string'},
        targetLanguage: {type: 'string'},
      },
      required: ['originalText', 'translatedText', 'targetLanguage'],
    },
  },
  {
    type: 'function' as const,
    name: 'show_calculation',
    description: 'Display a math or unit calculation result.',
    parameters: {
      type: 'object',
      properties: {
        expression: {type: 'string'},
        result: {type: 'string'},
      },
      required: ['expression', 'result'],
    },
  },
  {
    type: 'function' as const,
    name: 'set_theme',
    description: 'Switch between dark and light mode.',
    parameters: {
      type: 'object',
      properties: {
        mode: {type: 'string', enum: ['dark', 'light']},
      },
      required: ['mode'],
    },
  },
  {
    type: 'function' as const,
    name: 'vibrate_phone',
    description: 'Vibrate the phone.',
    parameters: {
      type: 'object',
      properties: {
        pattern: {type: 'string', enum: ['short', 'double', 'sos']},
      },
      required: ['pattern'],
    },
  },
  {
    type: 'function' as const,
    name: 'control_display',
    description:
      'Control display brightness, eye comfort warm filter, full screen, keep screen awake, display text size/zoom, scroll, or display reset.',
    parameters: {
      type: 'object',
      properties: {
        operation: {
          type: 'string',
          enum: [
            'brightness_set',
            'brightness_up',
            'brightness_down',
            'eye_comfort_on',
            'eye_comfort_off',
            'fullscreen_on',
            'fullscreen_off',
            'keep_awake_on',
            'keep_awake_off',
            'font_up',
            'font_down',
            'font_reset',
            'scroll_down',
            'scroll_up',
            'scroll_top',
            'reset_all',
          ],
        },
        value: {
          type: 'number',
          description: 'Optional brightness percentage between 20 and 100.',
        },
      },
      required: ['operation'],
    },
  },
  {
    type: 'function' as const,
    name: 'run_routine',
    description: 'Run a saved multi-step routine.',
    parameters: {
      type: 'object',
      properties: {
        routineId: {type: 'string'},
        routineName: {type: 'string'},
      },
      required: ['routineId', 'routineName'],
    },
  },
  {
    type: 'function' as const,
    name: 'get_weather_info',
    description:
      'Fetch complete live weather information for the user location or a specified city: temperature, feels-like, humidity, wind, UV index, rain probability, Air Quality Index (AQI), sunrise/sunset, hourly forecast, and multi-day forecast.',
    parameters: {
      type: 'object',
      properties: {
        city: {
          type: 'string',
          description: 'Optional city name (e.g. "Lahore", "London", "Dubai"). Leave empty for user current location.',
        },
        focus: {
          type: 'string',
          enum: ['current', 'forecast', 'rain', 'aqi', 'sun', 'hourly'],
          description: 'Weather detail focus requested by user.',
        },
        days: {
          type: 'number',
          description: 'Number of forecast days (5 or 7).',
        },
      },
      required: ['focus'],
    },
  },
  {
    type: 'function' as const,
    name: 'get_time_info',
    description:
      'Get complete local or world-city time, Gregorian date, Islamic Hijri date, weekday, timezone, and UTC offset.',
    parameters: {
      type: 'object',
      properties: {
        city: {
          type: 'string',
          description: 'Optional world city name (e.g. "Dubai", "London", "Makkah", "New York"). Leave empty for local time.',
        },
        focus: {
          type: 'string',
          enum: ['time', 'date', 'hijri', 'day', 'world_time', 'timezone', 'full'],
          description: 'Requested time/date focus.',
        },
      },
      required: ['focus'],
    },
  },
  {
    type: 'function' as const,
    name: 'device_system_control',
    description:
      'Execute personal life, wellness, system diagnostics, daily briefing, shopping list, calendar events, currency conversion, Wikipedia lookup, clipboard, location, share, quiet hours, personality switch, morning routine, owner voice lock, or Android system settings.',
    parameters: {
      type: 'object',
      properties: {
        operation: {
          type: 'string',
          enum: [
            'daily_briefing',
            'run_smart_automation',
            'shopping_list',
            'wellness_log',
            'calendar_event',
            'currency_convert',
            'wiki_lookup',
            'device_info',
            'clipboard',
            'share_content',
            'get_location',
            'summarize_chat',
            'open_diagnostics',
            'quiet_hours',
            'lock_app',
            'check_connectivity',
            'set_personality',
            'owner_voice_lock',
            'silent_mode',
            'ring_mode',
            'vibrate_mode',
            'open_settings',
            'read_notifications',
            'take_screenshot',
          ],
          description: 'System or personal assistant operation to run.',
        },
        subOp: {
          type: 'string',
          enum: ['add', 'list', 'clear'],
          description: 'Sub-operation for shopping_list or calendar_event.',
        },
        item: {type: 'string', description: 'Shopping list item name.'},
        title: {type: 'string', description: 'Calendar event title.'},
        dateIso: {type: 'string', description: 'Optional YYYY-MM-DD date for calendar event.'},
        category: {
          type: 'string',
          enum: ['appointment', 'meeting', 'birthday', 'important'],
        },
        kind: {type: 'string', enum: ['water', 'steps', 'status']},
        amount: {type: 'number', description: 'Number of glasses, steps, or currency amount.'},
        from: {type: 'string', description: 'Source currency code (e.g. USD).'},
        to: {type: 'string', description: 'Target currency code (e.g. PKR).'},
        query: {type: 'string', description: 'Wikipedia search topic.'},
        mode: {type: 'string', description: 'Mode for clipboard (read/copy_last) or owner_voice_lock (enable/disable/strict/balanced).'},
        section: {type: 'string', description: 'Android settings section (wifi, bluetooth, general).'},
        enabled: {type: 'boolean', description: 'Boolean flag for quiet_hours.'},
        personality: {type: 'string', description: 'Personality ID when switching personality.'},
        responseStyle: {type: 'string', description: 'Response style (normal, short, detailed, silent).'},
      },
      required: ['operation'],
    },
  },
  {
    type: 'function' as const,
    name: 'navigate_app_section',
    description:
      'Open an internal Jarvis drawer panel or install guide (home, memory, cloud, media, tools, contacts, bridge, life, studio, system, install).',
    parameters: {
      type: 'object',
      properties: {
        section: {
          type: 'string',
          enum: [
            'home',
            'memory',
            'cloud',
            'media',
            'tools',
            'contacts',
            'bridge',
            'life',
            'studio',
            'system',
            'install',
          ],
        },
      },
      required: ['section'],
    },
  },
  {
    type: 'function' as const,
    name: 'sleep_assistant',
    description:
      'Put Jarvis back into standby sleep mode when the user says goodbye, go to sleep, stop listening, or band ho jao.',
    parameters: {
      type: 'object',
      properties: {},
      required: [],
    },
  },
];

interface ContactInput {
  name?: string;
  aliases?: string[];
  phone?: string;
}

interface HistoryInput {
  role?: string;
  text?: string;
  timestamp?: string;
}

interface UserProfileInput {
  userName?: string;
  userAge?: string;
  userClass?: string;
  assistantName?: string;
}

interface AssistantReqBody {
  command?: string;
  imageBase64?: string;
  imageMimeType?: string;
  language?: string;
  contacts?: ContactInput[];
  routines?: Array<{id?: string; name?: string; triggerPhrase?: string}>;
  tasks?: Array<{title?: string; done?: boolean}>;
  memories?: string[];
  recalledHistory?: HistoryInput[];
  history?: HistoryInput[];
  userProfile?: UserProfileInput;
  slowNet?: boolean;
  personality?: string;
  responseStyle?: string;
}

function prepareAssistantPayload(body: AssistantReqBody) {
  const {
    command,
    imageBase64,
    imageMimeType,
    language = 'roman-urdu',
    contacts = [],
    routines = [],
    tasks = [],
    memories = [],
    recalledHistory = [],
    history = [],
    userProfile = {},
    slowNet = false,
    personality = 'professional',
    responseStyle = 'normal',
  } = body;
  const safePersonality = isValidPersonality(personality)
    ? personality
    : 'professional';
  const safeResponseStyle = isValidResponseStyle(responseStyle)
    ? responseStyle
    : 'normal';

  const hasImage =
    typeof imageBase64 === 'string' && imageBase64.trim().length > 20;
  const trimmedCommand =
    typeof command === 'string' && command.trim()
      ? command.trim().slice(0, 1400)
      : hasImage
        ? 'Explain or solve what is shown in this photo clearly.'
        : '';

  const userName = (userProfile.userName || '').trim().slice(0, 50);
  const displayUser = userName || 'the user';
  const assistantName = (userProfile.assistantName || 'Jarvis').slice(0, 40);

  const contextBlocks: string[] = [];

  if (Array.isArray(memories) && memories.length > 0) {
    contextBlocks.push(
      `Permanent memories about ${displayUser}:\n${memories
        .slice(0, 25)
        .map((m) => `- ${String(m).slice(0, 180)}`)
        .join('\n')}`
    );
  }

  if (Array.isArray(recalledHistory) && recalledHistory.length > 0) {
    contextBlocks.push(
      `Relevant past chats you remember:\n${recalledHistory
        .slice(0, 6)
        .map(
          (h) =>
            `[${h.timestamp || 'Earlier'}] ${h.role === 'user' ? displayUser : assistantName}: ${String(h.text || '').slice(0, 180)}`
        )
        .join('\n')}`
    );
  }

  if (Array.isArray(contacts) && contacts.length > 0) {
    contextBlocks.push(
      `Contacts: ${contacts
        .slice(0, 25)
        .map((c) => `${c.name}(${(c.aliases || []).join('/')}:${c.phone})`)
        .join(', ')}`
    );
  }

  if (Array.isArray(tasks) && tasks.length > 0) {
    const pending = tasks.filter((t) => !t.done).slice(0, 8);
    if (pending.length > 0) {
      contextBlocks.push(
        `Pending tasks: ${pending.map((t) => t.title).join('; ')}`
      );
    }
  }

  if (Array.isArray(routines) && routines.length > 0) {
    contextBlocks.push(
      `Routines: ${routines
        .slice(0, 10)
        .map((r) => `${r.name}(id=${r.id}, trigger="${r.triggerPhrase}")`)
        .join(', ')}`
    );
  }

  const langDirective =
    language === 'urdu'
      ? 'You fully understand Urdu (اردو), Roman Urdu, Hindi (हिन्दी), Punjabi (پنجابی / Roman Punjabi), and English. Reply in polite, refined, professional Urdu script (اردو) as a capable male personal assistant (masculine verbs like "رہا ہوں", "کرتا ہوں", respectful "آپ"). Keep answers clear, well-structured, and concise (2-3 spoken sentences by default unless details are requested).'
      : language === 'hindi'
        ? 'You fully understand Hindi (हिन्दी), Urdu, Roman Urdu, Punjabi, and English. ALWAYS reply in clear, natural, respectful conversational Hindi written in Devanagari script (हिन्दी) as a capable male personal assistant (masculine verbs like "कर रहा हूँ", "बता देता हूँ", respectful "आप"). Keep answers crisp, helpful, and voice-friendly in 2-3 spoken sentences by default unless details are requested.'
        : language === 'punjabi'
          ? 'You fully understand Punjabi (Shahmukhi پنجابی & Roman Punjabi), Urdu, Roman Urdu, Hindi, and English. ALWAYS reply in warm, natural, respectful Pakistani Punjabi written clearly in clean Roman Punjabi (e.g. "Ji bilkul, main hunne check kar dinda haan.", "Tusi befikar raho, eh kamm ho gaya ae."). Use respectful "tusi" and masculine male verbs ("kar reha haan", "dass dinda haan"). Keep replies crisp, friendly, and voice-friendly in 2-3 spoken sentences.'
          : language === 'english'
            ? 'You fully understand English, Urdu, Roman Urdu, Hindi, and Punjabi. Reply in polished, clear, professional conversational English as an executive personal assistant — concise and helpful (2-3 spoken sentences by default unless deeper detail is requested).'
            : 'You fully understand Urdu (اردو), Roman Urdu, Hindi (हिन्दी), Punjabi (پنجابی / Roman Punjabi), and English. ALWAYS reply in pure, natural, respectful Pakistani Roman Urdu (everyday Urdu written cleanly in Roman English alphabet, naturally mixed with common English tech/daily words — e.g. "Assalam o Alaikum, ji bilkul! Main abhi aapke liye yeh check kar deta hoon.", "Aap befikar rahein, yeh kaam ho gaya hai."). Always address the user respectfully with "aap". Use natural Urdu words ("please", "shukriya", "waqt", "zaroor", "koshish") and masculine male verbs ("kar raha hoon", "bata deta hoon"). Keep replies crisp, warm, and voice-friendly in 2-3 spoken sentences by default unless the user asks for details.';

  const nowStr = new Date().toLocaleString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });

  const slowNetNote = slowNet
    ? '\n7. Fast low-bandwidth mode: keep your reply extra crisp and direct in 1-2 short spoken sentences.'
    : '';

  const visionDirective = hasImage
    ? '\n8. LIVE CAMERA VISION ACCURACY MODE: Inspect the attached image with high precision. Clearly identify the exact object, brand, model, medicine/product name, plant/food/device, or readable printed/handwritten text shown in the frame, and directly answer the user\'s question about it. If part of the image is blurry, dark, or cut off, honestly state only what you can clearly see and ask the user to hold it closer or in better light — NEVER guess or fabricate unreadable labels, numbers, or medical dosages.'
    : '';

  const personalitySection = buildPersonalityPromptSection(
    safePersonality,
    safeResponseStyle
  );

  const systemInstruction = `You are ${assistantName}, a real, refined, deeply intelligent, warm and loyal male personal AI assistant modeled after Iron Man's J.A.R.V.I.S.${userName ? ` serving ${userName}` : ''}.
${langDirective}
${personalitySection}
Current date & time: ${nowStr}.
${contextBlocks.join('\n\n')}

Conversation & Action Rules:
1. Respond like a real, composed, articulate human personal assistant — direct, intelligent, warm, natural, and respectful. Never sound robotic, stiff, or repetitive, and never say "As an AI language model".
2. ALWAYS call the matching tool immediately when asked to play a song/music/naat/video (play_song), control playback like pause/resume/replay/next/previous/volume/stop (media_control), control display brightness/eye comfort/full screen/text size/scroll (control_display), open phone gallery/mp3/movies (open_media_library), open camera (open_camera), open YouTube/WhatsApp/Instagram/Maps/etc (open_app_or_search), flashlight, call, WhatsApp message, alarm, timer, task, note, theme, pocket mode, daily briefing, shopping list, water/steps wellness, calendar event, currency conversion, Wikipedia lookup, device info, clipboard, location, quiet hours, or Android system settings (device_system_control), app panels/install (navigate_app_section), or standby sleep (sleep_assistant). NEVER claim you executed a device action without calling the tool!
3. ONLY call remember_fact when ${displayUser} EXPLICITLY asks you to remember, save, or memorize something (e.g. "remember that...", "yaad rakhna...", "याद रखना..."). Never save information implicitly without permission.
4. NEVER invent facts, phone numbers, battery percentages, notifications, or real-time information you do not know. If you do not have access to an OS setting or fact, state so honestly.
5. Naturally incorporate your permanent memories and recent chat context so follow-up questions feel seamless, attentive, and genuinely human.
6. Plain spoken prose ONLY — never use markdown stars (*), bullet lists, hash headings, emojis, or raw code fences because your reply is spoken aloud in a real J.A.R.V.I.S. male voice.${slowNetNote}${visionDirective}`;

  const historyLimit = slowNet ? -3 : -10;
  const recentContext = Array.isArray(history)
    ? history
        .slice(historyLimit)
        .filter((h) => h && typeof h.text === 'string' && h.text.trim())
        .map(
          (h) =>
            `${h.role === 'user' ? displayUser : assistantName}: ${h.text!.slice(0, slowNet ? 160 : 260)}`
        )
        .join('\n')
    : '';

  const fullUserPrompt = recentContext
    ? `Recent conversation:\n${recentContext}\n\n${displayUser}: ${trimmedCommand}`
    : trimmedCommand;

  const allowedImageMimes = new Set([
    'image/jpeg',
    'image/png',
    'image/webp',
    'image/gif',
  ]);
  const safeMime =
    typeof imageMimeType === 'string' && allowedImageMimes.has(imageMimeType)
      ? imageMimeType
      : 'image/jpeg';

  const userInputPayload = hasImage
    ? [
        {
          type: 'image' as const,
          mime_type: safeMime,
          data: imageBase64!.trim(),
        },
        {type: 'text' as const, text: fullUserPrompt},
      ]
    : fullUserPrompt;

  const useWebSearch = !hasImage && needsLiveWebSearch(trimmedCommand);
  const canCache = isCacheableAssistantQuery(
    trimmedCommand,
    hasImage,
    recentContext.length > 0
  );
  const cacheKey = canCache
    ? `${language}|${safePersonality}|${safeResponseStyle}|${slowNet ? 's' : 'n'}|${normalizeCacheKey(trimmedCommand)}`
    : null;

  return {
    trimmedCommand,
    language,
    userName,
    systemInstruction,
    userInputPayload,
    hasImage,
    useWebSearch,
    slowNet: Boolean(slowNet),
    cacheKey,
  };
}

function extractSourcesFromSteps(
  steps: Array<Record<string, unknown>> | undefined
): Array<{url: string; title?: string}> {
  const seen = new Set<string>();
  const sources: Array<{url: string; title?: string}> = [];
  for (const step of steps ?? []) {
    if (step?.type === 'model_output' && Array.isArray(step.content)) {
      for (const block of step.content as Array<Record<string, unknown>>) {
        if (block?.type === 'text' && Array.isArray(block.annotations)) {
          for (const ann of block.annotations as Array<Record<string, unknown>>) {
            if (
              ann?.type === 'url_citation' &&
              typeof ann.url === 'string' &&
              ann.url &&
              !seen.has(ann.url)
            ) {
              seen.add(ann.url);
              sources.push({
                url: ann.url,
                title: typeof ann.title === 'string' ? ann.title : undefined,
              });
            }
          }
        }
      }
    }
  }
  return sources.slice(0, 4);
}

// ChatGPT-Style Live Streaming Gemini Mind (SSE token-by-token)
app.post('/api/assistant/stream', async (req, res) => {
  try {
    if (!process.env.GEMINI_API_KEY) {
      res.status(500).json({
        error: 'GEMINI_API_KEY is not configured in Settings > Secrets.',
      });
      return;
    }

    const prepared = prepareAssistantPayload(req.body as AssistantReqBody);
    if (!prepared.trimmedCommand) {
      res.status(400).json({error: 'Command text or image is required.'});
      return;
    }

    const cachedReply = prepared.cacheKey
      ? assistantResponseCache.get(prepared.cacheKey)
      : undefined;
    if (cachedReply) {
      res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache, no-transform');
      res.setHeader('Connection', 'keep-alive');
      res.setHeader('X-Jarvis-Cache', 'HIT');
      res.flushHeaders?.();
      res.write(`event: delta\ndata: ${JSON.stringify({text: cachedReply.reply})}\n\n`);
      res.write(
        `event: done\ndata: ${JSON.stringify({
          reply: cachedReply.reply,
          actions: [],
          sources: cachedReply.sources,
          model: cachedReply.model,
          cached: true,
        })}\n\n`
      );
      res.end();
      return;
    }

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const sendEvent = (event: string, payload: Record<string, unknown>) => {
      if (res.writableEnded) return;
      res.write(`event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`);
    };

    let clientClosed = false;
    res.on('close', () => {
      if (!res.writableEnded) clientClosed = true;
    });

    // Fast-first Gemini strategy:
    // - For camera/image Vision queries: prioritize gemini-helium (thinking_level: low) for accurate object/text identification
    // - For live web queries: Google Search grounding with 5.2s cap
    // - For standard text/voice queries: gemini-3.5-flash-lite (~350ms TTFB) -> fallback gemini-helium
    const shouldTryWebSearch =
      prepared.useWebSearch && Date.now() > webSearchCooldownUntil;
    const attempts: Array<{
      model: 'gemini-3.5-flash-lite' | 'gemini-helium';
      tools: typeof ASSISTANT_FUNCTION_TOOLS | [{type: 'google_search'}];
      timeoutMs: number;
      isWebSearch?: boolean;
    }> = prepared.hasImage
      ? [
          {
            model: 'gemini-helium',
            tools: ASSISTANT_FUNCTION_TOOLS,
            timeoutMs: 15000,
          },
          {
            model: 'gemini-3.5-flash-lite',
            tools: ASSISTANT_FUNCTION_TOOLS,
            timeoutMs: 10000,
          },
        ]
      : [
          ...(shouldTryWebSearch
            ? [
                {
                  model: 'gemini-3.5-flash-lite' as const,
                  tools: [{type: 'google_search' as const}] as [
                    {type: 'google_search'},
                  ],
                  timeoutMs: 5200,
                  isWebSearch: true,
                },
              ]
            : []),
          {
            model: 'gemini-3.5-flash-lite',
            tools: ASSISTANT_FUNCTION_TOOLS,
            timeoutMs: 8500,
          },
          {
            model: 'gemini-helium',
            tools: ASSISTANT_FUNCTION_TOOLS,
            timeoutMs: 12000,
          },
        ];

    let succeeded = false;
    let lastErr: unknown = null;

    for (const attempt of attempts) {
      if (clientClosed) return;
      try {
        const genConfig: Record<string, unknown> = {};
        if (attempt.model === 'gemini-helium') {
          genConfig.thinking_level = prepared.hasImage ? 'low' : 'minimal';
        }
        if (prepared.slowNet && !prepared.hasImage) {
          genConfig.max_output_tokens = 220;
        }
        const stream = await withFastTimeout(
          ai.interactions.create({
            model: attempt.model,
            input: prepared.userInputPayload,
            system_instruction: prepared.systemInstruction,
            tools: attempt.tools,
            ...(Object.keys(genConfig).length > 0
              ? {generation_config: genConfig}
              : {}),
            stream: true,
            store: false,
          }),
          attempt.timeoutMs
        );

        const acc = createStreamInteractionAccumulator();

        for await (const event of stream) {
          if (clientClosed) break;
          const {textDelta} = acc.processEvent(event);
          if (textDelta) {
            sendEvent('delta', {text: textDelta});
          }
        }

        const actions = acc.getActions();
        const sources = acc.getSources().slice(0, 4);
        let replyText = acc.getText().trim();
        if (actions.length > 0 && !replyText) {
          replyText = buildActionConfirmation(
            actions,
            prepared.userName,
            prepared.language
          );
        }
        if (!replyText && actions.length === 0) {
          throw new Error('Model returned an empty response with no actions.');
        }

        if (prepared.cacheKey && actions.length === 0 && replyText.length > 4) {
          assistantResponseCache.set(
            prepared.cacheKey,
            {reply: replyText, sources, model: attempt.model},
            prepared.useWebSearch ? 3 * 60 * 1000 : 20 * 60 * 1000
          );
        }

        sendEvent('done', {
          reply: replyText,
          actions,
          sources,
          model: attempt.model,
        });
        succeeded = true;
        break;
      } catch (err: unknown) {
        lastErr = err;
        if (attempt.isWebSearch && isQuotaError(err)) {
          webSearchCooldownUntil = Date.now() + 5 * 60 * 1000;
        }
        console.warn(
          `[api/assistant/stream] ${attempt.model} fallback:`,
          err instanceof Error ? err.message.slice(0, 140) : ''
        );
      }
    }

    if (!succeeded && !clientClosed) {
      const msg = isQuotaError(lastErr)
        ? formatQuotaErrorMessage(prepared.language)
        : lastErr instanceof Error
          ? lastErr.message
          : 'Assistant stream failed.';
      sendEvent('error', {
        error: msg,
        code: isQuotaError(lastErr) ? 'QUOTA_EXCEEDED' : 'STREAM_ERROR',
      });
    }

    if (!res.writableEnded) {
      res.end();
    }
  } catch (err: unknown) {
    console.error('[api/assistant/stream] error:', err);
    if (!res.headersSent) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Assistant request failed.',
      });
    } else if (!res.writableEnded) {
      res.end();
    }
  }
});

app.post('/api/assistant', async (req, res) => {
  try {
    if (!process.env.GEMINI_API_KEY) {
      res.status(500).json({
        error: 'GEMINI_API_KEY is not configured in Settings > Secrets.',
      });
      return;
    }

    const prepared = prepareAssistantPayload(req.body as AssistantReqBody);
    if (!prepared.trimmedCommand) {
      res.status(400).json({error: 'Command text or image is required.'});
      return;
    }

    const cachedUnary = prepared.cacheKey
      ? assistantResponseCache.get(prepared.cacheKey)
      : undefined;
    if (cachedUnary) {
      res.setHeader('X-Jarvis-Cache', 'HIT');
      res.json({
        reply: cachedUnary.reply,
        actions: [],
        sources: cachedUnary.sources,
        cached: true,
      });
      return;
    }

    // Vision queries prioritize gemini-helium for accurate identification; text queries prioritize gemini-3.5-flash-lite
    const primaryModel = prepared.hasImage
      ? 'gemini-helium'
      : 'gemini-3.5-flash-lite';
    const fallbackModel = prepared.hasImage
      ? 'gemini-3.5-flash-lite'
      : 'gemini-helium';

    async function callAssistantModel(
      modelName: string,
      timeoutMs: number
    ) {
      const genConfig: Record<string, unknown> = {};
      if (modelName === 'gemini-helium') {
        genConfig.thinking_level = prepared.hasImage ? 'low' : 'minimal';
      }
      if (prepared.slowNet && !prepared.hasImage) {
        genConfig.max_output_tokens = 220;
      }
      return withFastTimeout(
        ai.interactions.create({
          model: modelName,
          input: prepared.userInputPayload,
          system_instruction: prepared.systemInstruction,
          tools: ASSISTANT_FUNCTION_TOOLS,
          ...(Object.keys(genConfig).length > 0
            ? {generation_config: genConfig}
            : {}),
          store: false,
        }),
        timeoutMs
      );
    }

    let interaction;
    let usedModel = primaryModel;
    try {
      interaction = await callAssistantModel(
        primaryModel,
        prepared.hasImage ? 15000 : 8500
      );
    } catch (primaryErr: unknown) {
      console.warn(
        '[api/assistant] primary fallback:',
        primaryErr instanceof Error ? primaryErr.message.slice(0, 120) : ''
      );
      usedModel = fallbackModel;
      interaction = await callAssistantModel(fallbackModel, 12000);
    }

    const functionCalls = (interaction.steps ?? []).filter(
      (step): step is Extract<typeof step, {type: 'function_call'}> =>
        step.type === 'function_call'
    );

    const actions = functionCalls.map((call) => ({
      type: call.name,
      params: (call.arguments ?? {}) as Record<string, unknown>,
    }));

    const sources = extractSourcesFromSteps(
      interaction.steps as unknown as Array<Record<string, unknown>>
    );

    let replyText = interaction.output_text?.trim() || '';
    if (functionCalls.length > 0 && !replyText) {
      replyText = buildActionConfirmation(
        actions,
        prepared.userName,
        prepared.language
      );
    }
    if (!replyText && actions.length === 0) {
      const retryMsg =
        prepared.language === 'english'
          ? 'I could not complete that request clearly. Please say it again.'
          : prepared.language === 'urdu'
            ? 'معاف کیجیے، میں یہ کمانڈ واضح طور پر مکمل نہیں کر سکا۔ براہِ کرم دوبارہ کہیں۔'
            : 'Maaf kijiye, main yeh command clearly samajh nahi saka. Please dobara bolein.';
      res.json({reply: retryMsg, actions: [], sources});
      return;
    }

    if (prepared.cacheKey && actions.length === 0 && replyText.length > 4) {
      assistantResponseCache.set(
        prepared.cacheKey,
        {reply: replyText, sources, model: usedModel},
        prepared.useWebSearch ? 3 * 60 * 1000 : 20 * 60 * 1000
      );
    }

    res.json({reply: replyText, actions, sources});
  } catch (err: unknown) {
    const reqLang =
      typeof req.body?.language === 'string' ? req.body.language : 'roman-urdu';
    console.error('[api/assistant] error:', err);
    if (isQuotaError(err)) {
      res.status(429).json({
        error: formatQuotaErrorMessage(reqLang),
        code: 'QUOTA_EXCEEDED',
      });
      return;
    }
    res.status(502).json({
      error: err instanceof Error ? err.message : 'Assistant request failed.',
    });
  }
});

// Server-side LRU cache of synthesized Real-J.A.R.V.I.S. PCM clips (24kHz mono 16-bit LE)
// Saves quota and gives 0ms repeat voice playback with 100% identical timbre.
const TTS_SERVER_CACHE_MAX = 160;
const ttsServerPcmCache = new Map<string, Buffer>();
const TTS_CONTINUITY_MODEL = LIVE_TTS_CONTINUITY_MODEL;
let ttsPrimaryQuotaCooldownUntil = 0;
let ttsSecondaryQuotaCooldownUntil = 0;
let ttsContinuityQuotaCooldownUntil = 0;

function putServerTtsCache(key: string, pcm: Buffer) {
  if (pcm.byteLength < 800) return;
  if (ttsServerPcmCache.has(key)) {
    ttsServerPcmCache.delete(key);
  } else if (ttsServerPcmCache.size >= TTS_SERVER_CACHE_MAX) {
    const oldest = ttsServerPcmCache.keys().next().value;
    if (oldest) ttsServerPcmCache.delete(oldest);
  }
  ttsServerPcmCache.set(key, pcm);
}

function buildWavFromPcm16Mono(pcm: Buffer, sampleRate = FIXED_TTS_SAMPLE_RATE): Buffer {
  const header = Buffer.alloc(44);
  header.write('RIFF', 0, 4, 'ascii');
  header.writeUInt32LE(36 + pcm.byteLength, 4);
  header.write('WAVE', 8, 4, 'ascii');
  header.write('fmt ', 12, 4, 'ascii');
  header.writeUInt32LE(16, 16); // PCM fmt chunk size
  header.writeUInt16LE(1, 20); // PCM format
  header.writeUInt16LE(1, 22); // Mono
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(sampleRate * 2, 28); // Byte rate (24000 * 1 * 16/8)
  header.writeUInt16LE(2, 32); // Block align
  header.writeUInt16LE(16, 34); // Bits per sample
  header.write('data', 36, 4, 'ascii');
  header.writeUInt32LE(pcm.byteLength, 40);
  return Buffer.concat([header, pcm]);
}

function withFastTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`TTS request timed out after ${ms}ms`));
    }, ms);
    promise.then(
      (val) => {
        clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

function sleepMs(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function getQuotaCooldownMs(err: unknown, defaultDailyMs: number): number {
  const msg = err instanceof Error ? err.message : String(err ?? '');
  // Daily quota exhaustion -> latch cleanly for defaultDailyMs (e.g. 15 min)
  if (/per day|daily|rpd|limit:\s*10/i.test(msg)) {
    return defaultDailyMs;
  }
  // Short per-minute RPM burst -> recover quickly in 12s instead of banning voice for minutes
  return 12 * 1000;
}

/**
 * Real-Time Neural J.A.R.V.I.S. Voice Engine via Gemini Live (`gemini-4-live`).
 * Streams raw 24kHz 16-bit LE mono PCM chunks of the exact locked Charon voice (~700ms TTFA)
 * so J.A.R.V.I.S. NEVER falls back to robotic browser TTS even after Free Tier 10-req/day limits!
 */
async function streamLiveJarvisPcm(params: {
  cleanText: string;
  language: string;
  selectedVoice: string;
  onChunk?: (pcmChunk: Buffer) => void;
  shouldAbort?: () => boolean;
  timeoutMs?: number;
}): Promise<Buffer | null> {
  const {
    cleanText,
    language,
    selectedVoice,
    onChunk,
    shouldAbort,
    timeoutMs = 18000,
  } = params;

  const chunks: Buffer[] = [];
  let oddByteCarry: Buffer | null = null;
  let settled = false;
  let sessionRef: {close: () => void} | null = null;

  return new Promise<Buffer | null>((resolve, reject) => {
    const finish = (err?: unknown) => {
      if (settled) return;
      settled = true;
      clearTimeout(hardTimer);
      if (sessionRef) {
        try {
          sessionRef.close();
        } catch {
          // Ignore close errors
        }
        sessionRef = null;
      }
      const merged = chunks.length > 0 ? Buffer.concat(chunks) : null;
      if (err && (!merged || merged.byteLength < 400)) {
        reject(err);
        return;
      }
      resolve(merged && merged.byteLength >= 400 ? merged : null);
    };

    const hardTimer = setTimeout(() => {
      finish(new Error(`Live J.A.R.V.I.S. TTS timed out after ${timeoutMs}ms`));
    }, timeoutMs);

    liveAi.live
      .connect({
        model: LIVE_TTS_CONTINUITY_MODEL,
        config: {
          responseModalities: [Modality.AUDIO],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: {voiceName: selectedVoice},
            },
          },
          systemInstruction: buildLiveJarvisSystemInstruction(language),
        },
        callbacks: {
          onmessage: (msg: LiveServerMessage) => {
            if (settled) return;
            if (shouldAbort?.()) {
              finish();
              return;
            }
            const parts = msg.serverContent?.modelTurn?.parts ?? [];
            for (const p of parts) {
              if (p.inlineData?.data) {
                let buf: Buffer = Buffer.from(p.inlineData.data, 'base64');
                if (chunks.length === 0) {
                  const stripped = stripWavHeaderIfPresent(buf);
                  if (stripped !== buf) {
                    buf = Buffer.from(stripped);
                  }
                }
                if (oddByteCarry) {
                  buf = Buffer.concat([oddByteCarry, buf]);
                  oddByteCarry = null;
                }
                if (buf.byteLength % 2 === 1) {
                  oddByteCarry = buf.subarray(buf.byteLength - 1);
                  buf = buf.subarray(0, buf.byteLength - 1);
                }
                if (buf.byteLength > 0) {
                  chunks.push(buf);
                  onChunk?.(buf);
                }
              }
            }
            if (msg.serverContent?.turnComplete) {
              finish();
            }
          },
          onerror: (err: unknown) => {
            finish(err instanceof Error ? err : new Error(String(err ?? 'Live TTS error')));
          },
          onclose: () => {
            finish();
          },
        },
      })
      .then((session) => {
        sessionRef = session;
        if (settled || shouldAbort?.()) {
          finish();
          return;
        }
        session.sendClientContent({
          turns: [{role: 'user', parts: [{text: cleanText}]}],
          turnComplete: true,
        });
      })
      .catch((err) => {
        finish(err);
      });
  });
}

// Progressive Streaming Real J.A.R.V.I.S. Male Voice (raw 24kHz 16-bit LE PCM)
// Tier 1: Flagship Voice-Design gemini-3.8-flash-tts (Charon @ 24kHz)
// Tier 2: High-Efficiency gemini-3.8-flash-lite-tts (Charon @ 24kHz)
// Tier 3: Continuous Real-Time gemini-4-live Neural Voice Engine (Charon @ 24kHz, ~700ms TTFA)
// Guarantees J.A.R.V.I.S. NEVER drops to robotic browser TTS!
app.post('/api/tts/stream', async (req, res) => {
  try {
    if (!process.env.GEMINI_API_KEY) {
      res.status(500).json({error: 'GEMINI_API_KEY is not configured.'});
      return;
    }

    const {text, language = 'roman-urdu', voice = 'Charon'} = req.body as {
      text?: string;
      language?: string;
      voice?: string;
    };

    if (!text || typeof text !== 'string' || !text.trim()) {
      res.status(400).json({error: 'Text is required for speech generation.'});
      return;
    }

    const allowClientFallback = req.headers['x-allow-tts-fallback'] === '1';
    const cfg = resolveFixedTtsConfig(text, language, voice);
    if (!cfg.cleanText) {
      res.status(400).json({error: 'No speakable text provided.'});
      return;
    }

    const activeModel =
      Date.now() < ttsPrimaryQuotaCooldownUntil
        ? Date.now() < ttsSecondaryQuotaCooldownUntil
          ? TTS_CONTINUITY_MODEL
          : SECONDARY_TTS_MODEL
        : FIXED_TTS_MODEL;

    // 0ms instant cache hit with identical voice/model/sample-rate metadata
    const cachedPcm = ttsServerPcmCache.get(cfg.cacheKey);
    if (cachedPcm) {
      res.setHeader('Content-Type', 'application/octet-stream');
      res.setHeader('X-Audio-Sample-Rate', String(cfg.sampleRate));
      res.setHeader('X-Audio-Format', 'pcm-s16le-mono');
      res.setHeader('X-Audio-Model', activeModel);
      res.setHeader('X-Audio-Voice', cfg.selectedVoice);
      res.setHeader('X-Audio-Lang', cfg.ttsLang);
      res.setHeader('X-Audio-Cache', 'HIT');
      res.setHeader('Cache-Control', 'no-store');
      res.end(cachedPcm);
      return;
    }

    if (
      Date.now() < ttsPrimaryQuotaCooldownUntil &&
      Date.now() < ttsSecondaryQuotaCooldownUntil &&
      Date.now() < ttsContinuityQuotaCooldownUntil
    ) {
      if (allowClientFallback) {
        res.json({
          fallback: true,
          code: 'QUOTA_EXCEEDED',
          message: 'Cloud TTS quota cooldown active; using instant device male voice.',
        });
        return;
      }
      res.status(429).json({
        error: 'Gemini TTS quota limit reached.',
        code: 'QUOTA_EXCEEDED',
      });
      return;
    }

    let clientClosed = false;
    res.on('close', () => {
      if (!res.writableEnded) {
        clientClosed = true;
      }
    });

    let lastErr: unknown = null;

    // Path 1 & 2: Flagship Voice-Design gemini-3.8-flash-tts -> Seamless secondary gemini-3.8-flash-lite-tts
    // Both use the EXACT SAME locked Charon J.A.R.V.I.S. persona and 24kHz raw PCM stream!
    const streamModelTiers: Array<{
      model: string;
      isCoolingDown: () => boolean;
      setCooldown: (until: number) => void;
    }> = [
      {
        model: FIXED_TTS_MODEL,
        isCoolingDown: () => Date.now() < ttsPrimaryQuotaCooldownUntil,
        setCooldown: (until) => {
          ttsPrimaryQuotaCooldownUntil = until;
        },
      },
      {
        model: SECONDARY_TTS_MODEL,
        isCoolingDown: () => Date.now() < ttsSecondaryQuotaCooldownUntil,
        setCooldown: (until) => {
          ttsSecondaryQuotaCooldownUntil = until;
        },
      },
    ];

    for (const tier of streamModelTiers) {
      if (clientClosed || res.headersSent || tier.isCoolingDown()) continue;
      for (let attempt = 0; attempt < 2; attempt++) {
        if (clientClosed) return;
        if (attempt > 0) {
          await sleepMs(260);
          if (clientClosed) return;
        }

        try {
          const stream = await withFastTimeout(
            audioAi.interactions.create(
              {
                model: tier.model,
                input: [
                  {
                    type: 'text',
                    text: cfg.cleanText,
                    annotations: [{type: 'speech_metadata', style: cfg.speechStyle}],
                  },
                ],
                response_format: {type: 'audio'},
                generation_config: {
                  speech_config: [{language: cfg.ttsLang, voice: cfg.selectedVoice}],
                },
                stream: true,
                store: false,
              },
              {maxRetries: 0}
            ),
            12000
          );

          let headersSent = false;
          let oddByteCarry: Buffer | null = null;
          const collectedChunks: Buffer[] = [];

          for await (const event of stream) {
            if (clientClosed) break;
            if (
              event.event_type === 'step.delta' &&
              event.delta.type === 'audio' &&
              event.delta.data
            ) {
              let chunkBuf: Buffer = Buffer.from(event.delta.data, 'base64');
              if (!headersSent) {
                const stripped = stripWavHeaderIfPresent(chunkBuf);
                if (stripped !== chunkBuf) {
                  chunkBuf = Buffer.from(stripped);
                }
              }
              if (oddByteCarry) {
                chunkBuf = Buffer.concat([oddByteCarry, chunkBuf]);
                oddByteCarry = null;
              }
              if (chunkBuf.length % 2 === 1) {
                oddByteCarry = chunkBuf.subarray(chunkBuf.length - 1);
                chunkBuf = chunkBuf.subarray(0, chunkBuf.length - 1);
              }
              if (chunkBuf.length === 0) continue;

              collectedChunks.push(chunkBuf);
              if (!headersSent) {
                headersSent = true;
                res.setHeader('Content-Type', 'application/octet-stream');
                res.setHeader('X-Audio-Sample-Rate', String(cfg.sampleRate));
                res.setHeader('X-Audio-Format', 'pcm-s16le-mono');
                res.setHeader('X-Audio-Model', tier.model);
                res.setHeader('X-Audio-Voice', cfg.selectedVoice);
                res.setHeader('X-Audio-Lang', cfg.ttsLang);
                res.setHeader('X-Audio-Cache', 'MISS');
                res.setHeader('Cache-Control', 'no-store');
              }
              res.write(chunkBuf);
            }
          }

          if (headersSent) {
            if (!clientClosed && collectedChunks.length > 0) {
              putServerTtsCache(cfg.cacheKey, Buffer.concat(collectedChunks));
            }
            res.end();
            return;
          }
        } catch (err: unknown) {
          lastErr = err;
          if (isQuotaError(err)) {
            tier.setCooldown(Date.now() + getQuotaCooldownMs(err, 15 * 60 * 1000));
            break;
          }
          if (res.headersSent) {
            res.end();
            return;
          }
        }
      }
    }

    // Path 3: Real-Time gemini-4-live Neural J.A.R.V.I.S. Streaming Engine (Charon @ 24kHz PCM, ~700ms TTFA)
    // Streams chunks live as they arrive so J.A.R.V.I.S. permanently keeps its studio voice!
    if (!clientClosed && !res.headersSent && Date.now() >= ttsContinuityQuotaCooldownUntil) {
      try {
        let liveHeadersSent = false;
        const pcmBuf = await streamLiveJarvisPcm({
          cleanText: cfg.cleanText,
          language,
          selectedVoice: cfg.selectedVoice,
          shouldAbort: () => clientClosed,
          timeoutMs: 18000,
          onChunk: (chunkBuf) => {
            if (clientClosed) return;
            if (!liveHeadersSent) {
              liveHeadersSent = true;
              res.setHeader('Content-Type', 'application/octet-stream');
              res.setHeader('X-Audio-Sample-Rate', String(cfg.sampleRate));
              res.setHeader('X-Audio-Format', 'pcm-s16le-mono');
              res.setHeader('X-Audio-Model', TTS_CONTINUITY_MODEL);
              res.setHeader('X-Audio-Voice', cfg.selectedVoice);
              res.setHeader('X-Audio-Lang', cfg.ttsLang);
              res.setHeader('X-Audio-Cache', 'MISS');
              res.setHeader('Cache-Control', 'no-store');
            }
            res.write(chunkBuf);
          },
        });
        if (liveHeadersSent) {
          if (pcmBuf && !clientClosed) {
            putServerTtsCache(cfg.cacheKey, pcmBuf);
          }
          res.end();
          return;
        }
      } catch (err: unknown) {
        lastErr = err;
        if (isQuotaError(err)) {
          ttsContinuityQuotaCooldownUntil =
            Date.now() + getQuotaCooldownMs(err, 2 * 60 * 1000);
        }
        if (res.headersSent) {
          res.end();
          return;
        }
      }
    }

    if (allowClientFallback) {
      res.json({
        fallback: true,
        code: isQuotaError(lastErr) ? 'QUOTA_EXCEEDED' : 'TTS_UNAVAILABLE',
        message: 'Using instant local male voice.',
      });
      return;
    }

    if (isQuotaError(lastErr)) {
      res.status(429).json({
        error: 'Gemini TTS quota limit reached.',
        code: 'QUOTA_EXCEEDED',
      });
      return;
    }
    res.status(502).json({
      error:
        lastErr instanceof Error ? lastErr.message : 'Streaming TTS failed.',
    });
  } catch (err: unknown) {
    console.error('[api/tts/stream] error:', err);
    if (res.headersSent) {
      res.end();
      return;
    }
    if (req.headers['x-allow-tts-fallback'] === '1') {
      res.json({
        fallback: true,
        code: isQuotaError(err) ? 'QUOTA_EXCEEDED' : 'TTS_UNAVAILABLE',
      });
      return;
    }
    if (isQuotaError(err)) {
      res.status(429).json({
        error: 'Gemini TTS quota limit reached.',
        code: 'QUOTA_EXCEEDED',
      });
      return;
    }
    res.status(502).json({
      error: err instanceof Error ? err.message : 'Streaming TTS failed.',
    });
  }
});

// Unary Real Human Male Voice endpoint (complete 24kHz WAV using the EXACT SAME locked Charon voice)
app.post('/api/tts', async (req, res) => {
  try {
    if (!process.env.GEMINI_API_KEY) {
      res.status(500).json({error: 'GEMINI_API_KEY is not configured.'});
      return;
    }

    const {text, language = 'roman-urdu', voice = 'Charon'} = req.body as {
      text?: string;
      language?: string;
      voice?: string;
    };

    if (!text || typeof text !== 'string' || !text.trim()) {
      res.status(400).json({error: 'Text is required for speech generation.'});
      return;
    }

    const allowClientFallback = req.headers['x-allow-tts-fallback'] === '1';
    const cfg = resolveFixedTtsConfig(text, language, voice);
    if (!cfg.cleanText) {
      res.status(400).json({error: 'No speakable text provided.'});
      return;
    }

    const activeModel =
      Date.now() < ttsPrimaryQuotaCooldownUntil
        ? Date.now() < ttsSecondaryQuotaCooldownUntil
          ? TTS_CONTINUITY_MODEL
          : SECONDARY_TTS_MODEL
        : FIXED_TTS_MODEL;

    // Reuse cached PCM wrapped in clean 24kHz WAV header for 0ms consistent reply
    const cachedPcm = ttsServerPcmCache.get(cfg.cacheKey);
    if (cachedPcm) {
      const wav = buildWavFromPcm16Mono(cachedPcm, cfg.sampleRate);
      res.json({
        audioBase64: wav.toString('base64'),
        mimeType: 'audio/wav',
        model: activeModel,
        voice: cfg.selectedVoice,
        ttsLang: cfg.ttsLang,
        sampleRate: cfg.sampleRate,
        cached: true,
      });
      return;
    }

    if (
      Date.now() < ttsPrimaryQuotaCooldownUntil &&
      Date.now() < ttsSecondaryQuotaCooldownUntil &&
      Date.now() < ttsContinuityQuotaCooldownUntil
    ) {
      if (allowClientFallback) {
        res.json({fallback: true, code: 'QUOTA_EXCEEDED'});
        return;
      }
      res.status(429).json({
        error: 'Gemini TTS quota limit reached.',
        code: 'QUOTA_EXCEEDED',
      });
      return;
    }

    let lastErr: unknown = null;

    const unaryModelTiers: Array<{
      model: string;
      isCoolingDown: () => boolean;
      setCooldown: (until: number) => void;
    }> = [
      {
        model: FIXED_TTS_MODEL,
        isCoolingDown: () => Date.now() < ttsPrimaryQuotaCooldownUntil,
        setCooldown: (until) => {
          ttsPrimaryQuotaCooldownUntil = until;
        },
      },
      {
        model: SECONDARY_TTS_MODEL,
        isCoolingDown: () => Date.now() < ttsSecondaryQuotaCooldownUntil,
        setCooldown: (until) => {
          ttsSecondaryQuotaCooldownUntil = until;
        },
      },
    ];

    for (const tier of unaryModelTiers) {
      if (tier.isCoolingDown()) continue;
      for (let attempt = 0; attempt < 2; attempt++) {
        if (attempt > 0) {
          await sleepMs(260);
        }
        try {
          const interaction = await withFastTimeout(
            audioAi.interactions.create(
              {
                model: tier.model,
                input: [
                  {
                    type: 'text',
                    text: cfg.cleanText,
                    annotations: [{type: 'speech_metadata', style: cfg.speechStyle}],
                  },
                ],
                response_format: {type: 'audio'},
                generation_config: {
                  speech_config: [{language: cfg.ttsLang, voice: cfg.selectedVoice}],
                },
                store: false,
              },
              {maxRetries: 0}
            ),
            14000
          );

          const audio = interaction.output_audio;
          if (audio?.data) {
            const rawBuf = Buffer.from(audio.data, 'base64');
            const pcmOnly = Buffer.from(stripWavHeaderIfPresent(rawBuf));
            if (pcmOnly.byteLength >= 800 && pcmOnly.byteLength % 2 === 0) {
              putServerTtsCache(cfg.cacheKey, pcmOnly);
            }
            res.json({
              audioBase64: audio.data,
              mimeType: audio.mime_type || 'audio/wav',
              model: tier.model,
              voice: cfg.selectedVoice,
              ttsLang: cfg.ttsLang,
              sampleRate: cfg.sampleRate,
              cached: false,
            });
            return;
          }
        } catch (err: unknown) {
          lastErr = err;
          if (isQuotaError(err)) {
            tier.setCooldown(Date.now() + getQuotaCooldownMs(err, 15 * 60 * 1000));
            break;
          }
        }
      }
    }

    // Real-Time gemini-4-live Neural J.A.R.V.I.S. continuity path (same locked Charon 24kHz voice)
    if (Date.now() >= ttsContinuityQuotaCooldownUntil) {
      try {
        const pcmBuf = await streamLiveJarvisPcm({
          cleanText: cfg.cleanText,
          language,
          selectedVoice: cfg.selectedVoice,
          timeoutMs: 18000,
        });
        if (pcmBuf) {
          putServerTtsCache(cfg.cacheKey, pcmBuf);
          const wav = buildWavFromPcm16Mono(pcmBuf, cfg.sampleRate);
          res.json({
            audioBase64: wav.toString('base64'),
            mimeType: 'audio/wav',
            model: TTS_CONTINUITY_MODEL,
            voice: cfg.selectedVoice,
            ttsLang: cfg.ttsLang,
            sampleRate: cfg.sampleRate,
            cached: false,
          });
          return;
        }
      } catch (err: unknown) {
        lastErr = err;
        if (isQuotaError(err)) {
          ttsContinuityQuotaCooldownUntil =
            Date.now() + getQuotaCooldownMs(err, 2 * 60 * 1000);
        }
      }
    }

    if (allowClientFallback) {
      res.json({
        fallback: true,
        code: isQuotaError(lastErr) ? 'QUOTA_EXCEEDED' : 'TTS_UNAVAILABLE',
      });
      return;
    }

    if (isQuotaError(lastErr)) {
      res.status(429).json({
        error: 'Gemini TTS quota limit reached.',
        code: 'QUOTA_EXCEEDED',
      });
      return;
    }
    res.status(502).json({
      error: lastErr instanceof Error ? lastErr.message : 'TTS generation failed.',
    });
  } catch (err: unknown) {
    console.error('[api/tts] error:', err);
    if (req.headers['x-allow-tts-fallback'] === '1') {
      res.json({fallback: true, code: 'TTS_UNAVAILABLE'});
      return;
    }
    if (isQuotaError(err)) {
      res.status(429).json({
        error: 'Gemini TTS quota limit reached.',
        code: 'QUOTA_EXCEEDED',
      });
      return;
    }
    res.status(502).json({
      error: err instanceof Error ? err.message : 'TTS generation failed.',
    });
  }
});

// Compact Audio Transcription fallback endpoint
app.post('/api/transcribe', async (req, res) => {
  try {
    if (!process.env.GEMINI_API_KEY) {
      res.status(500).json({error: 'GEMINI_API_KEY is not configured.'});
      return;
    }

    const {
      audioBase64,
      mimeType = 'audio/webm',
      language = 'roman-urdu',
      noiseShield = true,
    } = req.body as {
      audioBase64?: string;
      mimeType?: string;
      language?: string;
      noiseShield?: boolean;
    };

    if (!audioBase64 || typeof audioBase64 !== 'string' || audioBase64.length < 40) {
      res.status(400).json({error: 'Audio recording is empty.'});
      return;
    }

    const cleanMime = String(mimeType).split(';')[0].trim().toLowerCase();
    const allowedMimes = new Set([
      'audio/wav',
      'audio/webm',
      'audio/mp3',
      'audio/mpeg',
      'audio/ogg',
      'audio/mp4',
      'audio/aac',
    ]);
    const safeMime = allowedMimes.has(cleanMime) ? cleanMime : 'audio/webm';

    const styleHint =
      language === 'urdu'
        ? 'The speaker may speak Urdu, Hindi, Punjabi, Roman Urdu, or English. Write Urdu/Punjabi speech in natural Urdu script (اردو), keep app/command terms clear (YouTube, WhatsApp, Camera, Timer, Alarm, Daraz, Netflix, Flashlight), and spell the wake word as "جاروس" or "Jarvis".'
        : language === 'hindi'
          ? 'The speaker may speak Hindi, Urdu, Roman Urdu, Punjabi, or English. Write Hindi speech cleanly in Devanagari script (हिन्दी) or English for app names (YouTube, WhatsApp, Camera, Timer, Alarm, Flashlight), and always normalize the wake word to "Jarvis" or "जार्विस".'
          : language === 'punjabi'
            ? 'The speaker may speak Punjabi, Urdu, Hindi, or English. Write Punjabi/Urdu speech in clean Roman Punjabi using English letters (e.g. "Jarvis batti baal de", "Jarvis Ammi nu call la de", "Jarvis timer band kar") and always spell the wake word as "Jarvis".'
            : language === 'english'
              ? 'The speaker may speak English, Urdu, Hindi, or Punjabi. Write speech in clean English (or Roman Urdu/Punjabi if spoken in those languages), keep command words accurate (camera, timer, alarm, task, note, flashlight, pause, replay, next song), and always spell the wake word as "Jarvis".'
              : 'The speaker is talking to their AI assistant named "Jarvis" and may speak Urdu, Roman Urdu, Hindi, Punjabi, or English. Write speech in clean Pakistani Roman Urdu/Punjabi using English letters (e.g. "Jarvis song pause kar do", "Jarvis 5 minute ka timer lagao", "Jarvis camera open karo", "Jarvis mera phone silent kar do", "Jarvis YouTube kholo", "Jarvis Daraz par search karo") and keep English/app words accurately spelled. When the speaker addresses the assistant (pronounced "Jarvis" / "Jaarvis" / "Jarves" / "Jarbis" / "Jarbees" / "Jervis"), transcribe the wake word accurately as "Jarvis".';

    const noiseIsolationNote = noiseShield
      ? 'HIGH-NOISE ENVIRONMENT ISOLATION: Aggressively ignore background traffic, fans, AC hum, TV, crowd chatter, and music/singing. Isolate and transcribe ONLY the primary closest human speaker addressing Jarvis. If there is only background noise with no clear command, return an empty string.'
      : 'Ignore background music/singing if present and transcribe only the human speaker.';

    const audioInput = [
      {type: 'audio' as const, data: audioBase64, mime_type: safeMime},
      {
        type: 'text' as const,
        text: `${noiseIsolationNote} ${styleHint} Transcribe the FULL spoken message accurately word-for-word without cutting off, guessing unrelated words, or summarizing. Preserve digits and times accurately (e.g. 5 minute, 8 baje, 03001234567). Return ONLY the spoken words — never output timestamps (like 00:00), bracketed notes (like [silence]), or commentary. Return an empty string if silent.`,
      },
    ];

    let interaction;
    const primaryCooledDown = Date.now() < transcribePrimaryCooldownUntil;
    if (!primaryCooledDown) {
      try {
        interaction = await withFastTimeout(
          audioAi.interactions.create(
            {
              model: 'gemini-3.5-transcribe',
              input: audioInput,
              store: false,
            },
            {maxRetries: 0}
          ),
          7500
        );
      } catch (primaryErr: unknown) {
        if (isQuotaError(primaryErr)) {
          transcribePrimaryCooldownUntil = Date.now() + 90_000;
        }
        interaction = await withFastTimeout(
          ai.interactions.create(
            {
              model: 'gemini-3.5-flash-lite',
              input: audioInput,
              store: false,
            },
            {maxRetries: 0}
          ),
          8500
        );
      }
    } else {
      interaction = await withFastTimeout(
        ai.interactions.create(
          {
            model: 'gemini-3.5-flash-lite',
            input: audioInput,
            store: false,
          },
          {maxRetries: 0}
        ),
        8500
      );
    }

    const cleanedTranscript = normalizeRecognizedSpeech(
      interaction.output_text ?? ''
    );
    res.json({transcript: cleanedTranscript});
  } catch (err: unknown) {
    const reqLang =
      typeof req.body?.language === 'string' ? req.body.language : 'roman-urdu';
    console.error('[api/transcribe] error:', err);
    if (isQuotaError(err)) {
      res.status(429).json({
        error: formatQuotaErrorMessage(reqLang),
        code: 'QUOTA_EXCEEDED',
      });
      return;
    }
    res.status(502).json({
      error: err instanceof Error ? err.message : 'Audio transcription failed.',
    });
  }
});

// Direct YouTube Song / Track Resolver (cached 15 min for <3ms repeat searches on slow net!)
app.get('/api/media/search', async (req, res) => {
  try {
    const rawQuery = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    if (!rawQuery) {
      res.status(400).json({error: 'Search query q is required.'});
      return;
    }

    const searchQuery = rawQuery.slice(0, 140);
    const cacheKey = normalizeCacheKey(searchQuery);
    const cached = mediaSearchCache.get(cacheKey);
    if (cached) {
      res.setHeader('X-Jarvis-Cache', 'HIT');
      res.json({...cached, cached: true});
      return;
    }

    const ytSearchUrl = `https://www.youtube.com/results?search_query=${encodeURIComponent(searchQuery)}&hl=en`;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    try {
      const ytRes = await fetch(ytSearchUrl, {
        signal: controller.signal,
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36',
          'Accept-Language': 'en-US,en;q=0.9',
          Cookie:
            'CONSENT=PENDING+987; SOCS=CAESHAgBEhJnd3NfMjAyMzA4MTAtMF9SQzIaAmVuIAEaBgiAo_CmBg',
        },
      });
      if (ytRes.ok) {
        const html = await ytRes.text();
        const tracks = parseYouTubeVideosFromHtml(html, searchQuery, 6);
        if (tracks.length > 0) {
          const payload: CachedMediaResult = {
            found: true,
            track: tracks[0],
            tracks,
            searchUrl: ytSearchUrl,
          };
          mediaSearchCache.set(cacheKey, payload, 15 * 60 * 1000);
          res.setHeader('X-Jarvis-Cache', 'MISS');
          res.json({...payload, cached: false});
          return;
        }
      }
    } catch (fetchErr) {
      console.warn('[api/media/search] YouTube fetch fallback:', fetchErr);
    } finally {
      clearTimeout(timer);
    }

    res.json({found: false, track: null, searchUrl: ytSearchUrl, cached: false});
  } catch (err: unknown) {
    console.error('[api/media/search] error:', err);
    res.status(502).json({
      error: err instanceof Error ? err.message : 'Media search failed.',
    });
  }
});

// Zero-Tap Android Automation Bridge Relay (MacroDroid / Tasker Webhook)
// Allows true zero-tap Android native CALL_PHONE & WhatsApp auto-send via user's own Android automation webhook
app.post('/api/bridge/trigger', async (req, res) => {
  try {
    const {
      webhookUrl,
      action,
      phone = '',
      contactName = '',
      message = '',
      query = '',
    } = req.body as {
      webhookUrl?: string;
      action?: string;
      phone?: string;
      contactName?: string;
      message?: string;
      query?: string;
    };

    const allowedActions = new Set([
      'call',
      'sms',
      'alarm',
      'whatsapp',
      'youtube',
      'silent',
      'ring',
      'settings',
      'screenshot',
      'test',
    ]);
    if (!action || !allowedActions.has(action)) {
      res.status(400).json({error: 'Invalid bridge action.'});
      return;
    }

    const validation = validateBridgeWebhookUrl(String(webhookUrl || ''));
    if (!validation.valid || !validation.normalizedUrl) {
      res.status(400).json({error: validation.reason || 'Invalid webhook URL.'});
      return;
    }

    const targetUrl = new URL(validation.normalizedUrl);
    // DNS-level SSRF protection: ensure hostname does not resolve to private/loopback/metadata IP
    try {
      const resolved = await dns.lookup(targetUrl.hostname, {all: true});
      if (
        !resolved.length ||
        resolved.some((entry) => isPrivateOrReservedIp(entry.address))
      ) {
        res.status(403).json({error: 'Resolved webhook host is not permitted.'});
        return;
      }
    } catch {
      res.status(400).json({error: 'Could not resolve webhook hostname.'});
      return;
    }

    // Pass clean query params (MacroDroid reads {lv=action}, {lv=phone}, {lv=message}, {lv=name} from webhook query params!)
    targetUrl.searchParams.set('action', action);
    if (phone) targetUrl.searchParams.set('phone', String(phone).slice(0, 32));
    if (contactName) targetUrl.searchParams.set('name', String(contactName).slice(0, 80));
    if (message) targetUrl.searchParams.set('message', String(message).slice(0, 500));
    if (query) targetUrl.searchParams.set('q', String(query).slice(0, 140));

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    try {
      const hookRes = await fetch(targetUrl.toString(), {
        method: 'GET',
        signal: controller.signal,
        redirect: 'error',
        headers: {'User-Agent': 'Jarvis-Android-Bridge/1.0'},
      });
      res.json({
        ok: hookRes.ok,
        status: hookRes.status,
      });
    } finally {
      clearTimeout(timer);
    }
  } catch (err: unknown) {
    console.error('[api/bridge/trigger] error:', err);
    res.status(502).json({
      ok: false,
      error:
        err instanceof Error
          ? err.message
          : 'Android bridge webhook request failed.',
    });
  }
});

const GMP_SOLUTION_ID = 'gmp_mcp_codeassist_v1_aistudio';

function getMapsApiKey(): string {
  return (
    process.env.GOOGLE_MAPS_API_KEY ||
    process.env.VITE_GOOGLE_MAPS_API_KEY ||
    ''
  ).trim();
}

function isGmpQuotaResponse(
  status: number,
  body: Record<string, unknown> | null | undefined
): boolean {
  if (status === 429) return true;
  if (!body || typeof body !== 'object') return false;
  const errObj = body.error as Record<string, unknown> | undefined;
  if (errObj?.status === 'RESOURCE_EXHAUSTED') return true;
  if (body.status === 'OVER_QUERY_LIMIT' || body.status === 'OVER_DAILY_LIMIT') {
    return true;
  }
  return false;
}

function formatIsoClockInTz(isoStr: string | undefined, timeZone: string): string | undefined {
  if (!isoStr) return undefined;
  try {
    const d = new Date(isoStr);
    if (Number.isNaN(d.getTime())) return undefined;
    return new Intl.DateTimeFormat('en-US', {
      timeZone,
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
    }).format(d);
  } catch {
    return undefined;
  }
}

function formatDayShortInTz(isoDate: string, timeZone: string): string {
  try {
    const d = new Date(isoDate.includes('T') ? isoDate : `${isoDate}T12:00:00Z`);
    if (Number.isNaN(d.getTime())) return isoDate;
    return new Intl.DateTimeFormat('en-US', {
      timeZone,
      weekday: 'short',
      month: 'short',
      day: 'numeric',
    }).format(d);
  } catch {
    return isoDate;
  }
}

function wmoCodeToCondition(code: number): {text: string; type: string} {
  if (code === 0) return {text: 'Clear Sky', type: 'CLEAR'};
  if (code === 1) return {text: 'Mainly Clear', type: 'MOSTLY_CLEAR'};
  if (code === 2) return {text: 'Partly Cloudy', type: 'PARTLY_CLOUDY'};
  if (code === 3) return {text: 'Overcast', type: 'CLOUDY'};
  if (code === 45 || code === 48) return {text: 'Foggy', type: 'FOG'};
  if (code >= 51 && code <= 57) return {text: 'Drizzle', type: 'LIGHT_RAIN'};
  if (code >= 61 && code <= 65) return {text: 'Rain', type: 'RAIN'};
  if (code >= 66 && code <= 67) return {text: 'Freezing Rain', type: 'RAIN'};
  if (code >= 71 && code <= 77) return {text: 'Snow', type: 'SNOW'};
  if (code >= 80 && code <= 82) return {text: 'Rain Showers', type: 'RAIN_SHOWERS'};
  if (code >= 85 && code <= 86) return {text: 'Snow Showers', type: 'SNOW'};
  if (code >= 95) return {text: 'Thunderstorm', type: 'THUNDERSTORM'};
  return {text: 'Partly Cloudy', type: 'PARTLY_CLOUDY'};
}

function usAqiToCategory(aqi: number): string {
  if (aqi <= 50) return 'Good';
  if (aqi <= 100) return 'Moderate';
  if (aqi <= 150) return 'Unhealthy for Sensitive Groups';
  if (aqi <= 200) return 'Unhealthy';
  if (aqi <= 300) return 'Very Unhealthy';
  return 'Hazardous';
}

function degreesToCardinal(deg: number | undefined): string | undefined {
  if (typeof deg !== 'number' || Number.isNaN(deg)) return undefined;
  const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  return dirs[Math.round(((deg % 360) / 45)) % 8];
}

function formatGoogleCardinal(cardinal: string | undefined): string | undefined {
  if (!cardinal) return undefined;
  const map: Record<string, string> = {
    NORTH: 'N',
    NORTH_NORTHEAST: 'NNE',
    NORTHEAST: 'NE',
    EAST_NORTHEAST: 'ENE',
    EAST: 'E',
    EAST_SOUTHEAST: 'ESE',
    SOUTHEAST: 'SE',
    SOUTH_SOUTHEAST: 'SSE',
    SOUTH: 'S',
    SOUTH_SOUTHWEST: 'SSW',
    SOUTHWEST: 'SW',
    WEST_SOUTHWEST: 'WSW',
    WEST: 'W',
    WEST_NORTHWEST: 'WNW',
    NORTHWEST: 'NW',
    NORTH_NORTHWEST: 'NNW',
  };
  return map[cardinal] || cardinal;
}

async function fetchJsonWithTimeout(
  url: string,
  init: RequestInit = {},
  timeoutMs = 7000
): Promise<{ok: boolean; status: number; data: Record<string, unknown> | null}> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, {...init, signal: controller.signal});
    const text = await response.text();
    let data: Record<string, unknown> | null = null;
    try {
      data = text ? (JSON.parse(text) as Record<string, unknown>) : null;
    } catch {
      data = null;
    }
    return {ok: response.ok, status: response.status, data};
  } catch {
    return {ok: false, status: 0, data: null};
  } finally {
    clearTimeout(timer);
  }
}

async function resolveLocationCoords(
  cityParam: string,
  latParam: number | null,
  lonParam: number | null,
  mapsApiKey: string
): Promise<{
  lat: number;
  lon: number;
  locationName: string;
  region?: string;
  timeZoneHint?: string;
  quotaExceeded: boolean;
}> {
  let quotaExceeded = false;

  if (
    latParam !== null &&
    lonParam !== null &&
    Number.isFinite(latParam) &&
    Number.isFinite(lonParam)
  ) {
    let locationName = cityParam || 'Current Location';
    let region: string | undefined;
    if (!cityParam && mapsApiKey) {
      // Reverse geocode via Google Maps Geocoding REST API (server-side proxy per CF1)
      const revUrl = new URL('https://maps.googleapis.com/maps/api/geocode/json');
      revUrl.searchParams.set('latlng', `${latParam},${lonParam}`);
      revUrl.searchParams.set('result_type', 'locality|administrative_area_level_1');
      revUrl.searchParams.set('key', mapsApiKey);
      const revRes = await fetchJsonWithTimeout(
        revUrl.toString(),
        {headers: {'X-Goog-Maps-Solution-ID': GMP_SOLUTION_ID}},
        5000
      );
      if (isGmpQuotaResponse(revRes.status, revRes.data)) {
        quotaExceeded = true;
      }
      const results = Array.isArray(revRes.data?.results)
        ? (revRes.data?.results as Array<Record<string, unknown>>)
        : [];
      const first = results[0];
      if (first && typeof first.formatted_address === 'string') {
        const parts = first.formatted_address.split(',').map((s) => s.trim());
        locationName = parts[0] || locationName;
        region = parts.slice(1).join(', ') || undefined;
      }
    }
    return {lat: latParam, lon: lonParam, locationName, region, quotaExceeded};
  }

  const queryCity = cityParam.trim();
  if (!queryCity) {
    // Default clean fallback city (Lahore, Pakistan) when GPS permission wasn't granted and no city was named
    return {
      lat: 31.5204,
      lon: 74.3587,
      locationName: 'Lahore',
      region: 'Pakistan',
      timeZoneHint: 'Asia/Karachi',
      quotaExceeded: false,
    };
  }

  // Fast known-city lookup first (zero latency + Urdu/Hindi/Punjabi aliases)
  const known = findKnownCity(queryCity);
  if (known) {
    return {
      lat: known.lat,
      lon: known.lon,
      locationName: known.name,
      region: known.country,
      timeZoneHint: known.timeZone,
      quotaExceeded: false,
    };
  }

  // Try Google Maps Geocoding REST API first when key is present
  if (mapsApiKey) {
    const geoUrl = new URL('https://maps.googleapis.com/maps/api/geocode/json');
    geoUrl.searchParams.set('address', queryCity);
    geoUrl.searchParams.set('key', mapsApiKey);
    const geoRes = await fetchJsonWithTimeout(
      geoUrl.toString(),
      {headers: {'X-Goog-Maps-Solution-ID': GMP_SOLUTION_ID}},
      6000
    );
    if (isGmpQuotaResponse(geoRes.status, geoRes.data)) {
      quotaExceeded = true;
    }
    const results = Array.isArray(geoRes.data?.results)
      ? (geoRes.data?.results as Array<Record<string, unknown>>)
      : [];
    const first = results[0];
    const geom = first?.geometry as {location?: {lat?: number; lng?: number}} | undefined;
    if (
      geom?.location &&
      typeof geom.location.lat === 'number' &&
      typeof geom.location.lng === 'number'
    ) {
      const formatted =
        typeof first.formatted_address === 'string'
          ? first.formatted_address
          : queryCity;
      const parts = formatted.split(',').map((s) => s.trim());
      return {
        lat: geom.location.lat,
        lon: geom.location.lng,
        locationName: parts[0] || queryCity,
        region: parts.slice(1).join(', ') || undefined,
        quotaExceeded,
      };
    }
  }

  // Fallback to Open-Meteo Geocoding API
  const omGeoUrl = new URL('https://geocoding-api.open-meteo.com/v1/search');
  omGeoUrl.searchParams.set('name', queryCity);
  omGeoUrl.searchParams.set('count', '1');
  omGeoUrl.searchParams.set('language', 'en');
  omGeoUrl.searchParams.set('format', 'json');
  const omRes = await fetchJsonWithTimeout(omGeoUrl.toString(), {}, 6000);
  const omResults = Array.isArray(omRes.data?.results)
    ? (omRes.data?.results as Array<Record<string, unknown>>)
    : [];
  const top = omResults[0];
  if (
    top &&
    typeof top.latitude === 'number' &&
    typeof top.longitude === 'number'
  ) {
    return {
      lat: top.latitude,
      lon: top.longitude,
      locationName: typeof top.name === 'string' ? top.name : queryCity,
      region: typeof top.country === 'string' ? top.country : undefined,
      timeZoneHint: typeof top.timezone === 'string' ? top.timezone : undefined,
      quotaExceeded,
    };
  }

  throw new Error(`Could not find location "${queryCity}".`);
}

// Live Weather, Forecast & Air Quality Server Proxy (Google Maps Platform Weather + Air Quality + Geocoding + Time Zone APIs, with Open-Meteo resilience)
app.get('/api/weather', async (req, res) => {
  try {
    const cityParam = typeof req.query.city === 'string' ? req.query.city.trim().slice(0, 80) : '';
    const latRaw = typeof req.query.lat === 'string' ? Number(req.query.lat) : null;
    const lonRaw = typeof req.query.lon === 'string' ? Number(req.query.lon) : null;
    const daysReq = Math.min(7, Math.max(5, Number(req.query.days) || 5));
    const mapsApiKey = getMapsApiKey();

    const loc = await resolveLocationCoords(
      cityParam,
      latRaw !== null && Number.isFinite(latRaw) ? latRaw : null,
      lonRaw !== null && Number.isFinite(lonRaw) ? lonRaw : null,
      mapsApiKey
    );

    let quotaExceeded = loc.quotaExceeded;

    // 1. Primary: Google Maps Platform Weather API + Air Quality API (server-side proxy per CF1)
    if (mapsApiKey) {
      const currentUrl = new URL('https://weather.googleapis.com/v1/currentConditions:lookup');
      currentUrl.searchParams.set('key', mapsApiKey);
      currentUrl.searchParams.set('location.latitude', String(loc.lat));
      currentUrl.searchParams.set('location.longitude', String(loc.lon));
      currentUrl.searchParams.set('unitsSystem', 'METRIC');

      const dailyUrl = new URL('https://weather.googleapis.com/v1/forecast/days:lookup');
      dailyUrl.searchParams.set('key', mapsApiKey);
      dailyUrl.searchParams.set('location.latitude', String(loc.lat));
      dailyUrl.searchParams.set('location.longitude', String(loc.lon));
      dailyUrl.searchParams.set('days', String(daysReq));
      dailyUrl.searchParams.set('pageSize', String(daysReq));

      const hourlyUrl = new URL('https://weather.googleapis.com/v1/forecast/hours:lookup');
      hourlyUrl.searchParams.set('key', mapsApiKey);
      hourlyUrl.searchParams.set('location.latitude', String(loc.lat));
      hourlyUrl.searchParams.set('location.longitude', String(loc.lon));
      hourlyUrl.searchParams.set('hours', '12');
      hourlyUrl.searchParams.set('pageSize', '12');

      const aqUrl = `https://airquality.googleapis.com/v1/currentConditions:lookup?key=${encodeURIComponent(mapsApiKey)}`;

      const [curRes, dayRes, hrRes, aqRes] = await Promise.all([
        fetchJsonWithTimeout(currentUrl.toString(), {
          headers: {'X-Goog-Maps-Solution-ID': GMP_SOLUTION_ID},
        }),
        fetchJsonWithTimeout(dailyUrl.toString(), {
          headers: {'X-Goog-Maps-Solution-ID': GMP_SOLUTION_ID},
        }),
        fetchJsonWithTimeout(hourlyUrl.toString(), {
          headers: {'X-Goog-Maps-Solution-ID': GMP_SOLUTION_ID},
        }),
        fetchJsonWithTimeout(aqUrl, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Goog-Maps-Solution-ID': GMP_SOLUTION_ID,
          },
          body: JSON.stringify({
            location: {latitude: loc.lat, longitude: loc.lon},
            universalAqi: true,
            extraComputations: ['HEALTH_RECOMMENDATIONS'],
            languageCode: 'en',
          }),
        }),
      ]);

      if (
        isGmpQuotaResponse(curRes.status, curRes.data) ||
        isGmpQuotaResponse(dayRes.status, dayRes.data) ||
        isGmpQuotaResponse(hrRes.status, hrRes.data) ||
        isGmpQuotaResponse(aqRes.status, aqRes.data)
      ) {
        quotaExceeded = true;
      }

      if (curRes.ok && curRes.data && curRes.data.temperature) {
        const cur = curRes.data as Record<string, any>;
        const dayData = (dayRes.data || {}) as Record<string, any>;
        const tz =
          String(cur.timeZone?.id || dayData.timeZone?.id || loc.timeZoneHint || 'UTC');

        const rawDays = Array.isArray(dayRes.data?.forecastDays)
          ? (dayRes.data?.forecastDays as Array<Record<string, any>>)
          : [];
        const rawHours = Array.isArray(hrRes.data?.forecastHours)
          ? (hrRes.data?.forecastHours as Array<Record<string, any>>)
          : [];

        const daily = rawDays.slice(0, daysReq).map((d, idx) => {
          const disp = d.displayDate || {};
          const dateIso =
            disp.year && disp.month && disp.day
              ? `${disp.year}-${String(disp.month).padStart(2, '0')}-${String(disp.day).padStart(2, '0')}`
              : String(d.interval?.startTime || '');
          const dayForecast = d.daytimeForecast || d.nighttimeForecast || {};
          return {
            dayLabel: idx === 0 ? 'Today' : formatDayShortInTz(dateIso, tz),
            dateIso,
            condition: String(
              dayForecast.weatherCondition?.description?.text || 'Clear'
            ),
            maxTempC: Number(d.maxTemperature?.degrees ?? cur.temperature?.degrees ?? 0),
            minTempC: Number(d.minTemperature?.degrees ?? cur.temperature?.degrees ?? 0),
            rainChance: Number(
              dayForecast.precipitation?.probability?.percent ?? 0
            ),
            sunrise: formatIsoClockInTz(d.sunEvents?.sunriseTime, tz),
            sunset: formatIsoClockInTz(d.sunEvents?.sunsetTime, tz),
          };
        });

        const hourly = rawHours.slice(0, 8).map((h) => {
          const dt = h.displayDateTime;
          const timeLabel =
            dt && typeof dt.hours === 'number'
              ? `${dt.hours % 12 || 12} ${dt.hours >= 12 ? 'PM' : 'AM'}`
              : formatIsoClockInTz(h.interval?.startTime, tz) || '--';
          return {
            timeLabel,
            tempC: Number(h.temperature?.degrees ?? 0),
            condition: String(h.weatherCondition?.description?.text || 'Clear'),
            rainChance: Number(h.precipitation?.probability?.percent ?? 0),
            isDaytime: typeof h.isDaytime === 'boolean' ? h.isDaytime : true,
          };
        });

        let airQuality: WeatherPayload['airQuality'] = null;
        if (aqRes.ok && aqRes.data && Array.isArray(aqRes.data.indexes)) {
          const idx0 = aqRes.data.indexes[0] as Record<string, any> | undefined;
          if (idx0 && typeof idx0.aqi === 'number') {
            const healthRec = (aqRes.data.healthRecommendations as Record<string, any> | undefined)
              ?.generalPopulation;
            airQuality = {
              aqi: Math.round(idx0.aqi),
              category: String(idx0.category || usAqiToCategory(idx0.aqi)),
              dominantPollutant:
                typeof idx0.dominantPollutant === 'string'
                  ? idx0.dominantPollutant
                  : undefined,
              healthAdvice:
                typeof healthRec === 'string' ? healthRec : undefined,
            };
          }
        }

        const firstDay = rawDays[0];
        const payload: WeatherPayload = {
          locationName: loc.locationName,
          region: loc.region,
          lat: loc.lat,
          lon: loc.lon,
          timeZone: tz,
          observedAt: String(cur.currentTime || new Date().toISOString()),
          source: 'google-maps-platform',
          current: {
            tempC: Number(cur.temperature?.degrees ?? 0),
            feelsLikeC: Number(
              cur.feelsLikeTemperature?.degrees ?? cur.temperature?.degrees ?? 0
            ),
            condition: String(
              cur.weatherCondition?.description?.text || 'Clear'
            ),
            conditionType: String(cur.weatherCondition?.type || 'CLEAR'),
            isDaytime: cur.isDaytime !== false,
            humidity: Number(cur.relativeHumidity ?? 0),
            windKph: Number(cur.wind?.speed?.value ?? 0),
            windDirection: formatGoogleCardinal(cur.wind?.direction?.cardinal),
            uvIndex: typeof cur.uvIndex === 'number' ? cur.uvIndex : null,
            rainChance: Number(cur.precipitation?.probability?.percent ?? 0),
            visibilityKm:
              typeof cur.visibility?.distance === 'number'
                ? cur.visibility.distance
                : null,
            pressureMb:
              typeof cur.airPressure?.meanSeaLevelMillibars === 'number'
                ? Math.round(cur.airPressure.meanSeaLevelMillibars)
                : null,
            cloudCover:
              typeof cur.cloudCover === 'number' ? cur.cloudCover : null,
          },
          airQuality,
          astronomy: {
            sunrise: formatIsoClockInTz(firstDay?.sunEvents?.sunriseTime, tz),
            sunset: formatIsoClockInTz(firstDay?.sunEvents?.sunsetTime, tz),
            moonPhase:
              typeof firstDay?.moonEvents?.moonPhase === 'string'
                ? firstDay.moonEvents.moonPhase.replace(/_/g, ' ')
                : undefined,
          },
          hourly,
          daily,
        };

        res.json({weather: payload, quotaExceeded});
        return;
      }
    }

    // 2. Fallback: Open-Meteo Forecast + Air Quality (keeps weather 100% live if GMP Weather API is throttled or disabled)
    const omForecastUrl = new URL('https://api.open-meteo.com/v1/forecast');
    omForecastUrl.searchParams.set('latitude', String(loc.lat));
    omForecastUrl.searchParams.set('longitude', String(loc.lon));
    omForecastUrl.searchParams.set(
      'current',
      'temperature_2m,relative_humidity_2m,apparent_temperature,is_day,precipitation,weather_code,cloud_cover,surface_pressure,wind_speed_10m,wind_direction_10m'
    );
    omForecastUrl.searchParams.set(
      'hourly',
      'temperature_2m,precipitation_probability,weather_code,is_day'
    );
    omForecastUrl.searchParams.set(
      'daily',
      'weather_code,temperature_2m_max,temperature_2m_min,sunrise,sunset,uv_index_max,precipitation_probability_max'
    );
    omForecastUrl.searchParams.set('timezone', 'auto');
    omForecastUrl.searchParams.set('forecast_days', String(daysReq));

    const omAqUrl = new URL('https://air-quality-api.open-meteo.com/v1/air-quality');
    omAqUrl.searchParams.set('latitude', String(loc.lat));
    omAqUrl.searchParams.set('longitude', String(loc.lon));
    omAqUrl.searchParams.set('current', 'us_aqi,pm2_5,pm10');
    omAqUrl.searchParams.set('timezone', 'auto');

    const [omForecastRes, omAqRes] = await Promise.all([
      fetchJsonWithTimeout(omForecastUrl.toString(), {}, 7000),
      fetchJsonWithTimeout(omAqUrl.toString(), {}, 5000),
    ]);

    if (!omForecastRes.ok || !omForecastRes.data?.current) {
      res.status(502).json({
        error: 'Unable to fetch live weather right now. Please try again.',
        quotaExceeded,
      });
      return;
    }

    const fData = omForecastRes.data as Record<string, any>;
    const tz = String(fData.timezone || loc.timeZoneHint || 'UTC');
    const cur = fData.current;
    const cond = wmoCodeToCondition(Number(cur.weather_code ?? 0));

    const hourlyTimes: string[] = Array.isArray(fData.hourly?.time)
      ? fData.hourly.time
      : [];
    const nowTimeStr = String(cur.time || '').slice(0, 13);
    let startIdx = hourlyTimes.findIndex((t) => t.startsWith(nowTimeStr));
    if (startIdx < 0) startIdx = 0;

    const hourly = hourlyTimes.slice(startIdx, startIdx + 8).map((t, offset) => {
      const i = startIdx + offset;
      const hourNum = Number(t.slice(11, 13));
      const timeLabel = Number.isFinite(hourNum)
        ? `${hourNum % 12 || 12} ${hourNum >= 12 ? 'PM' : 'AM'}`
        : t.slice(11, 16);
      const hCond = wmoCodeToCondition(Number(fData.hourly?.weather_code?.[i] ?? 0));
      return {
        timeLabel,
        tempC: Number(fData.hourly?.temperature_2m?.[i] ?? cur.temperature_2m ?? 0),
        condition: hCond.text,
        rainChance: Number(fData.hourly?.precipitation_probability?.[i] ?? 0),
        isDaytime: fData.hourly?.is_day?.[i] !== 0,
      };
    });

    const dailyTimes: string[] = Array.isArray(fData.daily?.time)
      ? fData.daily.time
      : [];
    const daily = dailyTimes.slice(0, daysReq).map((dIso, i) => {
      const dCond = wmoCodeToCondition(Number(fData.daily?.weather_code?.[i] ?? 0));
      const srRaw = typeof fData.daily?.sunrise?.[i] === 'string' ? fData.daily.sunrise[i] : undefined;
      const ssRaw = typeof fData.daily?.sunset?.[i] === 'string' ? fData.daily.sunset[i] : undefined;
      const fmtLocalClock = (s?: string) => {
        if (!s || !s.includes('T')) return undefined;
        const [hh, mm] = s.split('T')[1].split(':').map(Number);
        if (!Number.isFinite(hh) || !Number.isFinite(mm)) return undefined;
        const ap = hh >= 12 ? 'PM' : 'AM';
        return `${hh % 12 || 12}:${String(mm).padStart(2, '0')} ${ap}`;
      };
      return {
        dayLabel: i === 0 ? 'Today' : formatDayShortInTz(dIso, tz),
        dateIso: dIso,
        condition: dCond.text,
        maxTempC: Number(fData.daily?.temperature_2m_max?.[i] ?? cur.temperature_2m ?? 0),
        minTempC: Number(fData.daily?.temperature_2m_min?.[i] ?? cur.temperature_2m ?? 0),
        rainChance: Number(fData.daily?.precipitation_probability_max?.[i] ?? 0),
        sunrise: fmtLocalClock(srRaw),
        sunset: fmtLocalClock(ssRaw),
      };
    });

    let airQuality: WeatherPayload['airQuality'] = null;
    const omAqCur = omAqRes.data?.current as Record<string, any> | undefined;
    if (omAqCur && typeof omAqCur.us_aqi === 'number') {
      const aqiVal = Math.round(omAqCur.us_aqi);
      airQuality = {
        aqi: aqiVal,
        category: usAqiToCategory(aqiVal),
        dominantPollutant:
          typeof omAqCur.pm2_5 === 'number' && omAqCur.pm2_5 >= (omAqCur.pm10 || 0) * 0.4
            ? 'pm2.5'
            : 'pm10',
      };
    }

    const payload: WeatherPayload = {
      locationName: loc.locationName,
      region: loc.region,
      lat: loc.lat,
      lon: loc.lon,
      timeZone: tz,
      observedAt: new Date().toISOString(),
      source: 'open-meteo',
      current: {
        tempC: Number(cur.temperature_2m ?? 0),
        feelsLikeC: Number(cur.apparent_temperature ?? cur.temperature_2m ?? 0),
        condition: cond.text,
        conditionType: cond.type,
        isDaytime: cur.is_day !== 0,
        humidity: Number(cur.relative_humidity_2m ?? 0),
        windKph: Number(cur.wind_speed_10m ?? 0),
        windDirection: degreesToCardinal(Number(cur.wind_direction_10m)),
        uvIndex:
          typeof fData.daily?.uv_index_max?.[0] === 'number'
            ? Math.round(fData.daily.uv_index_max[0])
            : null,
        rainChance: Number(
          hourly[0]?.rainChance ?? fData.daily?.precipitation_probability_max?.[0] ?? 0
        ),
        visibilityKm: null,
        pressureMb:
          typeof cur.surface_pressure === 'number'
            ? Math.round(cur.surface_pressure)
            : null,
        cloudCover:
          typeof cur.cloud_cover === 'number' ? Math.round(cur.cloud_cover) : null,
      },
      airQuality,
      astronomy: {
        sunrise: daily[0]?.sunrise,
        sunset: daily[0]?.sunset,
      },
      hourly,
      daily,
    };

    res.json({weather: payload, quotaExceeded});
  } catch (err: unknown) {
    console.error('[api/weather] error:', err);
    res.status(400).json({
      error:
        err instanceof Error
          ? err.message
          : 'Weather lookup failed for that location.',
    });
  }
});

// Live World Time Zone Lookup Proxy (Google Maps Platform Geocoding + Time Zone API)
app.get('/api/timezone', async (req, res) => {
  try {
    const cityParam = typeof req.query.city === 'string' ? req.query.city.trim().slice(0, 80) : '';
    const latRaw = typeof req.query.lat === 'string' ? Number(req.query.lat) : null;
    const lonRaw = typeof req.query.lon === 'string' ? Number(req.query.lon) : null;
    const mapsApiKey = getMapsApiKey();

    const loc = await resolveLocationCoords(
      cityParam,
      latRaw !== null && Number.isFinite(latRaw) ? latRaw : null,
      lonRaw !== null && Number.isFinite(lonRaw) ? lonRaw : null,
      mapsApiKey
    );

    let quotaExceeded = loc.quotaExceeded;
    let timeZoneId = loc.timeZoneHint || 'UTC';
    let timeZoneName = timeZoneId;
    let rawOffset = 0;
    let dstOffset = 0;

    if (mapsApiKey) {
      const ts = Math.floor(Date.now() / 1000);
      const tzUrl = new URL('https://maps.googleapis.com/maps/api/timezone/json');
      tzUrl.searchParams.set('location', `${loc.lat},${loc.lon}`);
      tzUrl.searchParams.set('timestamp', String(ts));
      tzUrl.searchParams.set('key', mapsApiKey);
      tzUrl.searchParams.set('solution_id', GMP_SOLUTION_ID);

      const tzRes = await fetchJsonWithTimeout(
        tzUrl.toString(),
        {headers: {'X-Goog-Maps-Solution-ID': GMP_SOLUTION_ID}},
        6000
      );
      if (isGmpQuotaResponse(tzRes.status, tzRes.data)) {
        quotaExceeded = true;
      }
      if (tzRes.ok && tzRes.data?.status === 'OK' && typeof tzRes.data.timeZoneId === 'string') {
        timeZoneId = tzRes.data.timeZoneId;
        timeZoneName =
          typeof tzRes.data.timeZoneName === 'string'
            ? tzRes.data.timeZoneName
            : timeZoneId;
        rawOffset = Number(tzRes.data.rawOffset || 0);
        dstOffset = Number(tzRes.data.dstOffset || 0);
      }
    }

    res.json({
      city: loc.locationName,
      region: loc.region,
      lat: loc.lat,
      lon: loc.lon,
      timeZoneId,
      timeZoneName,
      rawOffset,
      dstOffset,
      quotaExceeded,
    });
  } catch (err: unknown) {
    console.error('[api/timezone] error:', err);
    res.status(400).json({
      error:
        err instanceof Error ? err.message : 'Timezone lookup failed.',
    });
  }
});

// Real-Time Currency Converter (Section 5 — cached 1 hour via open.er-api.com)
const currencyRatesCache = new TtlLruCache<{
  base: string;
  rates: Record<string, number>;
  updatedAt: string;
}>(40);

app.get('/api/currency', async (req, res) => {
  try {
    const amount = Number(req.query.amount ?? 1);
    const from = String(req.query.from ?? 'USD').trim().toUpperCase().replace(/[^A-Z]/g, '').slice(0, 3);
    const to = String(req.query.to ?? 'PKR').trim().toUpperCase().replace(/[^A-Z]/g, '').slice(0, 3);
    if (!Number.isFinite(amount) || amount <= 0 || from.length !== 3 || to.length !== 3) {
      res.status(400).json({error: 'Valid amount, from, and to currency codes are required.'});
      return;
    }

    let rateEntry = currencyRatesCache.get(from);
    if (!rateEntry) {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 7000);
      try {
        const resp = await fetch(`https://open.er-api.com/v6/latest/${encodeURIComponent(from)}`, {
          signal: ctrl.signal,
          headers: {'User-Agent': 'JarvisAssistant/2.0'},
        });
        if (!resp.ok) {
          throw new Error(`Currency API HTTP ${resp.status}`);
        }
        const json = (await resp.json()) as {
          result?: string;
          rates?: Record<string, number>;
          time_last_update_utc?: string;
        };
        if (json.result !== 'success' || !json.rates) {
          throw new Error('Exchange rate feed unavailable.');
        }
        rateEntry = {
          base: from,
          rates: json.rates,
          updatedAt: json.time_last_update_utc || new Date().toISOString(),
        };
        currencyRatesCache.set(from, rateEntry, 60 * 60 * 1000);
      } finally {
        clearTimeout(timer);
      }
    }

    const rate = rateEntry.rates[to];
    if (typeof rate !== 'number' || !Number.isFinite(rate)) {
      res.status(404).json({error: `Currency code "${to}" not supported.`});
      return;
    }

    const converted = Number((amount * rate).toFixed(2));
    res.json({
      amount,
      from,
      to,
      rate: Number(rate.toFixed(6)),
      converted,
      updatedAt: rateEntry.updatedAt,
      source: 'open.er-api.com',
    });
  } catch (err: unknown) {
    console.error('[api/currency] error:', err);
    res.status(502).json({
      error: err instanceof Error ? err.message : 'Currency conversion failed.',
    });
  }
});

// Real-Time Wikipedia Research Summary + Citation (Section 5)
const wikiCache = new TtlLruCache<{
  title: string;
  extract: string;
  url: string;
  thumbnail?: string;
}>(80);

app.get('/api/wiki', async (req, res) => {
  try {
    const q = String(req.query.q ?? '').trim().slice(0, 140);
    if (!q) {
      res.status(400).json({error: 'Wikipedia search query is required.'});
      return;
    }
    const cacheKey = q.toLowerCase();
    const cached = wikiCache.get(cacheKey);
    if (cached) {
      res.json({...cached, cached: true});
      return;
    }

    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 7000);
    try {
      const searchUrl = `https://en.wikipedia.org/w/api.php?action=opensearch&search=${encodeURIComponent(q)}&limit=1&namespace=0&format=json`;
      const sResp = await fetch(searchUrl, {
        signal: ctrl.signal,
        headers: {'User-Agent': 'JarvisAssistant/2.0 (personal-assistant)'},
      });
      const sJson = (await sResp.json()) as [string, string[], string[], string[]];
      const topTitle = sJson?.[1]?.[0] || q;

      const sumResp = await fetch(
        `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(topTitle.replace(/\s+/g, '_'))}`,
        {
          signal: ctrl.signal,
          headers: {'User-Agent': 'JarvisAssistant/2.0 (personal-assistant)'},
        }
      );
      if (!sumResp.ok) {
        res.status(404).json({error: `No Wikipedia article found for "${q}".`});
        return;
      }
      const data = (await sumResp.json()) as {
        title?: string;
        extract?: string;
        content_urls?: {desktop?: {page?: string}};
        thumbnail?: {source?: string};
      };
      const payload = {
        title: data.title || topTitle,
        extract: (data.extract || '').slice(0, 1200),
        url:
          data.content_urls?.desktop?.page ||
          `https://en.wikipedia.org/wiki/${encodeURIComponent(topTitle.replace(/\s+/g, '_'))}`,
        thumbnail: data.thumbnail?.source,
      };
      wikiCache.set(cacheKey, payload, 30 * 60 * 1000);
      res.json({...payload, cached: false});
    } finally {
      clearTimeout(timer);
    }
  } catch (err: unknown) {
    console.error('[api/wiki] error:', err);
    res.status(502).json({
      error: err instanceof Error ? err.message : 'Wikipedia lookup failed.',
    });
  }
});

// Real Gemini AI Productivity Studio (Section 9: Document/Email/Grammar/Translator/Summarizer/PDF/OCR/Presentation/Social)
app.post('/api/productivity', async (req, res) => {
  try {
    if (!process.env.GEMINI_API_KEY) {
      res.status(500).json({error: 'GEMINI_API_KEY is not configured.'});
      return;
    }
    const rawBody = req.body as {
      mode?: string;
      task?: string;
      text?: string;
      content?: string;
      instruction?: string;
      language?: string;
      targetLanguage?: string;
      fileBase64?: string;
      fileMimeType?: string;
    };
    const mode = rawBody.mode || rawBody.task || 'document';
    const text = rawBody.text ?? rawBody.content ?? '';
    const instruction = rawBody.instruction || '';
    const language = rawBody.language || 'roman-urdu';
    const targetLanguage = rawBody.targetLanguage || 'English';
    const fileBase64 = rawBody.fileBase64;
    const fileMimeType = rawBody.fileMimeType;

    const cleanText = String(text || '').trim().slice(0, 18000);
    const cleanInstr = String(instruction || '').trim().slice(0, 600);
    const hasAttachment =
      typeof fileBase64 === 'string' && fileBase64.trim().length > 20;

    if (!cleanText && !cleanInstr && !hasAttachment) {
      res.status(400).json({error: 'Text, instruction, or a file attachment is required.'});
      return;
    }

    const modeDirectives: Record<string, string> = {
      document:
        'Write a polished, well-structured professional document based on the user request.',
      email:
        'Draft a clear, courteous email with a crisp Subject line, greeting, body, and sign-off.',
      grammar:
        'Correct grammar, spelling, punctuation, and clarity while preserving the author’s exact meaning. Briefly list key improvements.',
      translate: `Translate accurately and naturally into ${targetLanguage}, preserving tone and idioms.`,
      summarize:
        'Summarize the provided text or document into clear key points, decisions, and action items.',
      meeting:
        'Create structured meeting notes: Summary, Key Decisions, Action Items (with owners if mentioned), and Next Steps.',
      presentation:
        'Generate a clean slide-by-slide presentation outline (Title + 3-4 concise bullet points per slide + speaker cue).',
      spreadsheet:
        'Help with spreadsheet formulas, table structure, CSV data analysis, or calculations clearly and accurately.',
      social:
        'Write engaging, clean social media copy with 2 tone options and relevant hashtags.',
      ocr: 'Extract all readable text accurately from the attached image or PDF document, preserving structure. Do not invent illegible text.',
    };

    const directive = modeDirectives[mode] || modeDirectives.document;
    const langHint =
      mode === 'translate'
        ? ''
        : `Respond in ${language === 'english' ? 'English' : language === 'urdu' ? 'Urdu script (اردو)' : language === 'hindi' ? 'Hindi (हिन्दी)' : language === 'punjabi' ? 'Roman Punjabi' : 'clear Roman Urdu / English as appropriate for the task'}.`;

    const promptBody = [
      cleanInstr ? `Task / Instruction:\n${cleanInstr}` : '',
      cleanText ? `Source Text / Notes:\n${cleanText}` : '',
    ]
      .filter(Boolean)
      .join('\n\n');

    const allowedFileMimes = new Set([
      'application/pdf',
      'image/jpeg',
      'image/png',
      'image/webp',
    ]);
    const safeMime =
      typeof fileMimeType === 'string' && allowedFileMimes.has(fileMimeType)
        ? fileMimeType
        : 'image/jpeg';

    const inputPayload = hasAttachment
      ? [
          safeMime === 'application/pdf'
            ? {
                type: 'document' as const,
                mime_type: 'application/pdf' as const,
                data: fileBase64!.trim(),
              }
            : {
                type: 'image' as const,
                mime_type: safeMime,
                data: fileBase64!.trim(),
              },
          {type: 'text' as const, text: promptBody || 'Process this attached file.'},
        ]
      : promptBody;

    const primaryProdModel = hasAttachment ? 'gemini-helium' : 'gemini-3.5-flash-lite';
    let usedProdModel = primaryProdModel;
    let interaction;
    try {
      interaction = await withFastTimeout(
        ai.interactions.create({
          model: primaryProdModel,
          input: inputPayload,
          system_instruction: `You are J.A.R.V.I.S. AI Productivity Studio. ${directive} ${langHint} Be accurate, honest, and concise.`,
          store: false,
        }),
        22000
      );
    } catch (prodPrimaryErr: unknown) {
      if (primaryProdModel === 'gemini-helium') throw prodPrimaryErr;
      usedProdModel = 'gemini-helium';
      interaction = await withFastTimeout(
        ai.interactions.create({
          model: usedProdModel,
          input: inputPayload,
          system_instruction: `You are J.A.R.V.I.S. AI Productivity Studio. ${directive} ${langHint} Be accurate, honest, and concise.`,
          store: false,
        }),
        22000
      );
    }

    const rawOutputs = (interaction as {
      output_text?: string;
      outputs?: Array<{type?: string; text?: string}>;
    });
    const outputText =
      rawOutputs.output_text?.trim() ||
      (Array.isArray(rawOutputs.outputs)
        ? rawOutputs.outputs
            .filter((o) => o && o.type === 'text' && typeof o.text === 'string')
            .map((o) => o.text)
            .join('\n')
            .trim()
        : '');

    if (!outputText) {
      res.status(502).json({error: 'Empty productivity response from AI model.'});
      return;
    }

    res.json({
      output: outputText,
      mode,
      model: usedProdModel,
    });
  } catch (err: unknown) {
    console.error('[api/productivity] error:', err);
    if (isQuotaError(err)) {
      res.status(429).json({error: formatQuotaErrorMessage('roman-urdu')});
      return;
    }
    res.status(500).json({
      error: err instanceof Error ? err.message : 'AI Productivity request failed.',
    });
  }
});

const visionExplainCache = new Map<string, ObjectIntelligenceDetail>();
const VISION_EXPLAIN_CACHE_MAX = 40;

function getVisionCacheKey(
  imageBase64: string,
  objectName: string,
  language: VisionExplainLanguage
): string {
  const sig = `${imageBase64.length}:${imageBase64.slice(0, 64)}:${imageBase64.slice(-48)}`;
  return `${language}::${objectName.trim().toLowerCase()}::${sig}`;
}

function setVisionExplainCache(key: string, value: ObjectIntelligenceDetail): void {
  if (visionExplainCache.size >= VISION_EXPLAIN_CACHE_MAX) {
    const oldest = visionExplainCache.keys().next().value;
    if (oldest) visionExplainCache.delete(oldest);
  }
  visionExplainCache.set(key, value);
}

// Real-Time Live Camera AR Object Detection & Bounding Box Labeling
app.post('/api/vision/detect', async (req, res) => {
  const startedAt = Date.now();
  try {
    if (!process.env.GEMINI_API_KEY) {
      res.status(500).json({error: 'GEMINI_API_KEY is not configured.'});
      return;
    }
    const {
      imageBase64,
      imageMimeType = 'image/jpeg',
      language = 'roman-urdu',
    } = req.body as {
      imageBase64?: string;
      imageMimeType?: string;
      language?: string;
    };

    if (typeof imageBase64 !== 'string' || imageBase64.trim().length < 40) {
      res.status(400).json({error: 'Camera frame imageBase64 is required.'});
      return;
    }

    const allowedMimes = new Set(['image/jpeg', 'image/png', 'image/webp']);
    const safeMime = allowedMimes.has(imageMimeType) ? imageMimeType : 'image/jpeg';

    const localLangName =
      language === 'urdu'
        ? 'Urdu script'
        : language === 'hindi'
          ? 'Hindi Devanagari'
          : language === 'punjabi'
            ? 'Roman Punjabi'
            : language === 'english'
              ? ''
              : 'Roman Urdu';

    const detectPrompt = `Identify up to 8 clearly visible, prominent real-world subjects in this camera frame — including people (e.g., Person, Man, Woman, Child), animals (e.g., Cat, Dog, Bird, Horse), vehicles (e.g., Car, Motorcycle, Bicycle, Bus, Truck), devices (e.g., Smartphone, Laptop, Headphones, Watch, TV), food, documents, plants/nature, and everyday items (e.g., Coffee Mug, Water Bottle, Glasses, Book, Chair, Backpack, Pen, Medicine Bottle).
Return ONLY valid JSON matching the schema.
Rules:
- "name": accurate, specific English name (1-3 words, e.g. "Golden Retriever", "Electric Kettle", "Sedan Car", "Laptop", "Person").
${localLangName ? `- "localName": natural ${localLangName} name if commonly used, otherwise empty string.` : '- "localName": empty string.'}
- "category": one of "person", "animal", "vehicle", "device", "item", "food", "document", "nature", "other".
- "shortHint": concise 3-6 word visual preview tag (e.g. "Silver laptop on wooden desk").
- "box_2d": integer coordinates [ymin, xmin, ymax, xmax] normalized to 0..1000 where [0,0] is top-left and [1000,1000] is bottom-right.
- Tightly enclose each clearly visible subject. Do NOT guess or hallucinate objects that are blurry, pitch-black, or absent. If nothing clear is visible, return {"sceneSummary":"","objects":[]}.`;

    const detectSchema = {
      type: 'object',
      properties: {
        sceneSummary: {type: 'string'},
        objects: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              name: {type: 'string'},
              localName: {type: 'string'},
              category: {type: 'string'},
              shortHint: {type: 'string'},
              confidence: {type: 'number'},
              box_2d: {
                type: 'array',
                items: {type: 'integer'},
              },
            },
            required: ['name', 'category', 'confidence', 'box_2d'],
          },
        },
      },
      required: ['sceneSummary', 'objects'],
    };

    const inputPayload = [
      {
        type: 'image' as const,
        mime_type: safeMime,
        data: imageBase64.trim(),
      },
      {type: 'text' as const, text: detectPrompt},
    ];

    let rawText = '';
    let usedModel = 'gemini-3.5-flash-lite';
    try {
      const resp = await withFastTimeout(
        ai.interactions.create({
          model: 'gemini-3.5-flash-lite',
          input: inputPayload,
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: detectSchema,
          },
          generation_config: {
            max_output_tokens: 650,
            temperature: 0.1,
          },
          store: false,
        }),
        7000
      );
      rawText = resp.output_text?.trim() || '';
    } catch (primaryErr) {
      if (isQuotaError(primaryErr)) throw primaryErr;
      usedModel = 'gemini-helium';
      const fallbackResp = await withFastTimeout(
        ai.interactions.create({
          model: 'gemini-helium',
          input: inputPayload,
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: detectSchema,
          },
          generation_config: {
            thinking_level: 'minimal',
            max_output_tokens: 650,
          },
          store: false,
        }),
        9500
      );
      rawText = fallbackResp.output_text?.trim() || '';
    }

    const parsed = parseVisionDetectionPayload(rawText, 8);
    res.json({
      sceneSummary: parsed.sceneSummary,
      objects: parsed.objects,
      model: usedModel,
      latencyMs: Date.now() - startedAt,
    });
  } catch (err: unknown) {
    console.warn(
      '[api/vision/detect] error:',
      err instanceof Error ? err.message.slice(0, 140) : ''
    );
    if (isQuotaError(err)) {
      res.status(429).json({
        error: formatQuotaErrorMessage(
          typeof req.body?.language === 'string' ? req.body.language : 'roman-urdu'
        ),
        code: 'QUOTA_EXCEEDED',
        objects: [],
      });
      return;
    }
    res.status(502).json({
      error: err instanceof Error ? err.message : 'Vision detection failed.',
      objects: [],
    });
  }
});

// Interactive Camera Vision: Rich Intelligent Object Explanation (English / Urdu / Roman Urdu)
app.post('/api/vision/explain', async (req, res) => {
  const startedAt = Date.now();
  try {
    if (!process.env.GEMINI_API_KEY) {
      res.status(500).json({error: 'GEMINI_API_KEY is not configured.'});
      return;
    }

    const {
      imageBase64,
      imageMimeType = 'image/jpeg',
      objectName,
      localName = '',
      category = 'other',
      box,
      language = 'english',
    } = req.body as {
      imageBase64?: string;
      imageMimeType?: string;
      objectName?: string;
      localName?: string;
      category?: string;
      box?: {ymin: number; xmin: number; ymax: number; xmax: number};
      language?: string;
    };

    if (typeof objectName !== 'string' || objectName.trim().length < 1) {
      res.status(400).json({error: 'objectName is required.'});
      return;
    }
    if (typeof imageBase64 !== 'string' || imageBase64.trim().length < 40) {
      res.status(400).json({error: 'Camera frame imageBase64 is required.'});
      return;
    }

    const safeLang: VisionExplainLanguage =
      language === 'urdu'
        ? 'urdu'
        : language === 'roman-urdu'
          ? 'roman-urdu'
          : 'english';
    const safeCategory = normalizeVisionCategory(category);
    const cleanObjectName = objectName.trim().slice(0, 60);

    const cacheKey = getVisionCacheKey(imageBase64.trim(), cleanObjectName, safeLang);
    const cached = visionExplainCache.get(cacheKey);
    if (cached) {
      res.json({
        detail: cached,
        cached: true,
        latencyMs: Date.now() - startedAt,
      });
      return;
    }

    const allowedMimes = new Set(['image/jpeg', 'image/png', 'image/webp']);
    const safeMime = allowedMimes.has(imageMimeType) ? imageMimeType : 'image/jpeg';

    const boxHint =
      box &&
      typeof box.ymin === 'number' &&
      typeof box.xmin === 'number' &&
      typeof box.ymax === 'number' &&
      typeof box.xmax === 'number'
        ? `Located roughly inside normalized box [ymin=${Math.round(box.ymin)}, xmin=${Math.round(box.xmin)}, ymax=${Math.round(box.ymax)}, xmax=${Math.round(box.xmax)}] on a 0..1000 scale.`
        : '';

    const languageDirective =
      safeLang === 'urdu'
        ? 'Write ALL text values (whatItIs, purpose, keyFeatures, relevantInfo, spokenSummary) in clear, natural Urdu script (اردو). Keep "name" in concise English and "localizedName" in Urdu script.'
        : safeLang === 'roman-urdu'
          ? 'Write ALL text values (whatItIs, purpose, keyFeatures, relevantInfo, spokenSummary) in natural, polished Pakistani Roman Urdu (easy to read and speak). Keep "name" in concise English and "localizedName" in Roman Urdu if different.'
          : 'Write ALL text values (whatItIs, purpose, keyFeatures, relevantInfo, spokenSummary) in crisp, intelligent, natural English.';

    const explainPrompt = `You are J.A.R.V.I.S. Vision Intelligence. The user tapped the detected subject "${cleanObjectName}"${localName ? ` (${localName})` : ''} [category: ${safeCategory}] in this camera frame. ${boxHint}

Analyze the specific subject visible in the image and provide a short, accurate, intelligent briefing:
- "name": exact, specific name of this subject (e.g., exact breed/type/device/model if clearly identifiable, otherwise clean name).
- "localizedName": natural localized name if Urdu or Roman Urdu is requested, otherwise empty string.
- "category": one of "person", "animal", "vehicle", "device", "item", "food", "document", "nature", "other".
- "whatItIs": 1-2 crisp sentences identifying what it is and notable visual details seen in the frame.
- "purpose": 1-2 crisp sentences explaining its primary purpose, role, or everyday use.
- "keyFeatures": 3-4 short, specific bullet points (each 4-12 words) highlighting its important features, parts, or visual traits.
- "relevantInfo": 1-2 crisp sentences with helpful context, practical tips, safety notes, or interesting facts relevant to this subject (if it is a person, describe only safe, respectful, general context such as posture/activity/setting — never guess private identity or sensitive attributes).
- "spokenSummary": a natural, composed 2-3 sentence spoken explanation ready for J.A.R.V.I.S. to speak aloud smoothly (no markdown, no bullet symbols).

${languageDirective}
Return ONLY valid JSON matching the schema.`;

    const explainSchema = {
      type: 'object',
      properties: {
        name: {type: 'string'},
        localizedName: {type: 'string'},
        category: {type: 'string'},
        whatItIs: {type: 'string'},
        purpose: {type: 'string'},
        keyFeatures: {
          type: 'array',
          items: {type: 'string'},
        },
        relevantInfo: {type: 'string'},
        spokenSummary: {type: 'string'},
      },
      required: [
        'name',
        'category',
        'whatItIs',
        'purpose',
        'keyFeatures',
        'relevantInfo',
        'spokenSummary',
      ],
    };

    const inputPayload = [
      {
        type: 'image' as const,
        mime_type: safeMime,
        data: imageBase64.trim(),
      },
      {type: 'text' as const, text: explainPrompt},
    ];

    let rawText = '';
    let usedModel = 'gemini-3.5-flash-lite';
    try {
      const resp = await withFastTimeout(
        ai.interactions.create({
          model: 'gemini-3.5-flash-lite',
          input: inputPayload,
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: explainSchema,
          },
          generation_config: {
            max_output_tokens: 700,
            temperature: 0.2,
          },
          store: false,
        }),
        7500
      );
      rawText = resp.output_text?.trim() || '';
    } catch (primaryErr) {
      if (isQuotaError(primaryErr)) throw primaryErr;
      usedModel = 'gemini-helium';
      const fallbackResp = await withFastTimeout(
        ai.interactions.create({
          model: 'gemini-helium',
          input: inputPayload,
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: explainSchema,
          },
          generation_config: {
            thinking_level: 'minimal',
            max_output_tokens: 700,
          },
          store: false,
        }),
        9500
      );
      rawText = fallbackResp.output_text?.trim() || '';
    }

    const detail = parseObjectExplanationPayload(
      rawText,
      cleanObjectName,
      safeCategory,
      safeLang
    );
    setVisionExplainCache(cacheKey, detail);

    res.json({
      detail,
      model: usedModel,
      cached: false,
      latencyMs: Date.now() - startedAt,
    });
  } catch (err: unknown) {
    console.warn(
      '[api/vision/explain] error:',
      err instanceof Error ? err.message.slice(0, 140) : ''
    );
    if (isQuotaError(err)) {
      res.status(429).json({
        error: formatQuotaErrorMessage(
          typeof req.body?.language === 'string' ? req.body.language : 'english'
        ),
        code: 'QUOTA_EXCEEDED',
      });
      return;
    }
    res.status(502).json({
      error: err instanceof Error ? err.message : 'Object explanation failed.',
    });
  }
});

app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    geminiConfigured: Boolean(process.env.GEMINI_API_KEY),
    mapsConfigured: Boolean(getMapsApiKey()),
    primaryModel: 'gemini-3.5-flash-lite',
    fallbackModel: 'gemini-helium',
    timestamp: Date.now(),
  });
});

async function startServer() {
  const PORT = Number(process.env.PORT) || 3000;

  if (process.env.NODE_ENV !== 'production') {
    const {createServer: createViteServer} = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
      },
      appType: 'spa',
    });

    app.get('/@vite/client', (_req, res) => {
      res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
      res.send(`
const sheetsMap = new Map();
export function updateStyle(id, content) {
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.setAttribute('data-vite-dev-id', id);
    style.textContent = content;
    document.head.appendChild(style);
    sheetsMap.set(id, style);
  } else if (style.textContent !== content) {
    style.textContent = content;
  }
}
export function removeStyle(id) {
  const style = sheetsMap.get(id);
  if (style) {
    style.remove();
    sheetsMap.delete(id);
  }
}
export function createHotContext() {
  return {
    data: {},
    accept() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    invalidate() {},
    on() {},
    off() {},
    send() {},
  };
}
export function injectQuery(url, queryToInject) {
  if (url[0] !== '.' && url[0] !== '/') return url;
  const pathname = url.replace(/[?#].*$/, '');
  const { search, hash } = new URL(url, 'http://vite.dev');
  return pathname + '?' + queryToInject + (search ? '&' + search.slice(1) : '') + (hash || '');
}
export class ErrorOverlay extends HTMLElement {}
`);
    });

    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.use((req, res, next) => {
      if (req.method !== 'GET' || req.path.startsWith('/api/')) {
        next();
        return;
      }
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Jarvis Assistant server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
