import {
  AppLaunchTarget,
  AssistantAction,
  Contact,
  LanguageMode,
  WakeSensitivity,
} from '../types';
import {parseDisplayVoiceCommand} from './displayControl';
import {isSleepCommand} from './echoGuard';
import {
  extractDirectPhoneNumber,
  extractMessageBody,
  formatTime12h,
  parseAlarmManagementCommand,
  parseAlarmTime24,
} from './alarmCallSmsEngine';
import {
  buildTimeSnapshot,
  formatTimeSpokenReply,
  parseTimeQuery,
  parseWeatherQuery,
} from './timeWeatherEngine';
import {
  evaluateSpokenMath,
  evaluateUnitConversion,
} from './personalAssistantTools';
import {parsePersonalityVoiceCommand} from './personalityEngine';

export interface WakeDetectionResult {
  detected: boolean;
  commandAfterWake: string;
}

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function levenshteinDistance(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  if (Math.abs(a.length - b.length) > 2) return 3;
  const dp: number[] = Array.from({length: b.length + 1}, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = i - 1;
    dp[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const temp = dp[j];
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + cost);
      prev = temp;
    }
  }
  return dp[b.length];
}

const wakeRegexCache = new Map<string, RegExp>();

function getCompiledWakeRegex(
  customWakeWord: string,
  assistantName: string,
  sensitivity: WakeSensitivity
): RegExp {
  const cw = customWakeWord.trim().toLowerCase();
  const cn = assistantName.trim().toLowerCase();
  const cacheKey = `${sensitivity}|${cw}|${cn}`;
  const cached = wakeRegexCache.get(cacheKey);
  if (cached) return cached;

  const strictNames = new Set<string>([
    'jarvis',
    'جاروس',
    'جارویس',
    'जार्विस',
    'जर्विस',
    'जारविस',
    'ਜਾਰਵਿਸ',
    'ਜਰਵਿਸ',
  ]);

  const phoneticNames = new Set<string>([
    ...strictNames,
    'jervis',
    'jarves',
    'jarvish',
    'jarvas',
    'jarviz',
    'jarvies',
    'jarviss',
    'jarvesh',
    'jarwis',
    'jarwish',
    'jarwas',
    'jarbis',
    'jarfis',
    'jarvees',
    'jaavis',
    'javis',
    'jarvix',
    'jaarvis',
    'jarvus',
    'jarbus',
    'jarvez',
    'jarbez',
    'jawis',
    'jerwish',
    'jar vis',
    'jar wish',
    'charvis',
    'garvis',
    'djarvis',
    'zarvis',
    'jharvis',
    'jaurvis',
    'jarvys',
    'jarbees',
    'gervis',
    'darvis',
    'جاروش',
    'جاروز',
    'جارس',
    'جروس',
    'جرویس',
    'جاروِس',
    'جاروَس',
    'جاروِش',
    'جاورس',
    'جاڑوس',
    'जर्वीस',
    'जार्वीस',
    'जारविश',
    'जार्विश',
    'ਜਾਰਵੀਸ',
    'ਜਾਰਵਿਸ਼',
  ]);

  const baseNames = sensitivity === 'low' ? strictNames : phoneticNames;
  if (cw.length >= 2) baseNames.add(cw);
  if (cn.length >= 2) baseNames.add(cn);

  const prefixes = [
    'hey',
    'hi',
    'hello',
    'ok',
    'okay',
    'suno',
    'sun',
    'oye',
    'aye',
    'ae',
    'arey',
    'veere',
    'veer',
    'paaji',
    'bhaji',
    'bhaaji',
    'chalo',
    'wake up',
    'uth jao',
    'utho',
    'uth',
    'jaag jao',
    'ہیلو',
    'سنو',
    'سن',
    'اے',
    'اوئے',
    'ویرے',
    'پاجی',
    'جاگو',
    'हे',
    'सुनो',
    'हेलो',
  ];

  const candidates = new Set<string>();
  for (const name of baseNames) {
    candidates.add(name);
    candidates.add(`${name} bhai`);
    candidates.add(`${name} ji`);
    candidates.add(`${name} sir`);
    candidates.add(`${name} boss`);
    candidates.add(`${name} dost`);
    candidates.add(`${name} veere`);
    candidates.add(`${name} paaji`);
    candidates.add(`${name} بھائی`);
    candidates.add(`${name} جی`);
    candidates.add(`${name} سر`);
    candidates.add(`${name} ویرے`);
    candidates.add(`${name} जी`);
    candidates.add(`${name} सर`);
    for (const p of prefixes) {
      candidates.add(`${p} ${name}`);
    }
  }

  const pattern = Array.from(candidates)
    .sort((a, b) => b.length - a.length)
    .map(escapeRegex)
    .join('|');

  const compiled = new RegExp(
    `(?:^|[\\s,.:;!?])(${pattern})(?=$|[\\s,.:;!?'-])`,
    'i'
  );
  if (wakeRegexCache.size > 24) {
    wakeRegexCache.clear();
  }
  wakeRegexCache.set(cacheKey, compiled);
  return compiled;
}

/**
 * Detects "Jarvis" wake word across English, Roman Urdu, Urdu, Hindi, and Punjabi
 * with configurable sensitivity (`low` / `balanced` / `high`) to block accidental
 * triggers from TV, music, or background conversations.
 */
export function detectWakeWord(
  transcript: string,
  customWakeWord = 'Jarvis',
  assistantName = 'Jarvis',
  sensitivity: WakeSensitivity = 'balanced'
): WakeDetectionResult {
  const clean = transcript.trim();
  if (!clean) return {detected: false, commandAfterWake: ''};

  const cw = customWakeWord.trim().toLowerCase();
  const cn = assistantName.trim().toLowerCase();
  const regex = getCompiledWakeRegex(customWakeWord, assistantName, sensitivity);
  const match = clean.match(regex);
  if (match) {
    const startIdx = match.index ?? 0;
    const prefixText = clean.slice(0, startIdx).trim();
    const wordsBefore = prefixText ? prefixText.split(/\s+/).filter(Boolean).length : 0;
    const totalWords = clean.split(/\s+/).filter(Boolean).length;

    // Anti-TV / anti-chatter position guard:
    // - low (Strict): wake word must be within the first 2 words (0-1 preceding words)
    // - balanced: wake word must be within the first 4 words unless utterance is short (<= 5 words)
    // - high: allows wake word up to 6 words in
    const maxWordsBefore =
      sensitivity === 'low' ? 1 : sensitivity === 'balanced' ? 3 : 5;
    if (wordsBefore > maxWordsBefore && !(sensitivity !== 'low' && totalWords <= 5)) {
      return {detected: false, commandAfterWake: ''};
    }

    const afterWake = clean
      .slice(startIdx + match[0].length)
      .replace(/^[\s,.:;!?-]+/, '')
      .replace(/^(?:ji|bhai|veere|paaji|bhaji|please|zara|ذرا|جی|जी|जरा)\b[\s,.:;!?-]*/i, '')
      .trim();

    return {
      detected: true,
      commandAfterWake: afterWake,
    };
  }

  // Low sensitivity disables fuzzy edit-distance fallback to avoid false TV/music activations
  if (sensitivity === 'low') {
    return {detected: false, commandAfterWake: ''};
  }

  // Noise-resilient phonetic & fuzzy edit-distance<=1 fallback on the opening words
  const fuzzyTargets = ['jarvis'];
  if (cw.length >= 5 && !fuzzyTargets.includes(cw)) fuzzyTargets.push(cw);
  if (cn.length >= 5 && !fuzzyTargets.includes(cn)) fuzzyTargets.push(cn);

  const tokens = clean.split(/\s+/);
  const scanLimit = Math.min(tokens.length, sensitivity === 'high' ? 6 : 3);
  for (let i = 0; i < scanLimit; i++) {
    const stripped = tokens[i].replace(/^[^a-zA-Z]+|[^a-zA-Z]+$/g, '').toLowerCase();
    if (stripped.length < 4) continue;
    const phoneticHit = /^(?:j[ae]r[vwbf][ieao][szx]?h?|charv[iea]s|garv[iea]s|d?jarv[iea]s)$/i.test(
      stripped
    );
    const fuzzyHit =
      !phoneticHit &&
      fuzzyTargets.some(
        (target) =>
          stripped.length >= target.length - 1 &&
          stripped.length <= target.length + 1 &&
          levenshteinDistance(stripped, target) <= 1
      );
    if (phoneticHit || fuzzyHit) {
      const afterWake = tokens
        .slice(i + 1)
        .join(' ')
        .replace(/^[\s,.:;!?-]+/, '')
        .replace(/^(?:ji|bhai|veere|paaji|bhaji|please|zara)\b[\s,.:;!?-]*/i, '')
        .trim();
      return {
        detected: true,
        commandAfterWake: afterWake,
      };
    }
  }

  return {detected: false, commandAfterWake: ''};
}

/**
 * Scans all SpeechRecognition N-best alternatives for the wake word so noisy rooms or
 * multilingual accents catch "Jarvis" even when alternative #0 misheard it.
 */
export function detectWakeAcrossAlternatives(
  alternatives: string[],
  customWakeWord = 'Jarvis',
  assistantName = 'Jarvis',
  sensitivity: WakeSensitivity = 'balanced'
): WakeDetectionResult {
  let bestHit: WakeDetectionResult = {detected: false, commandAfterWake: ''};
  for (const raw of alternatives) {
    const clean = (raw || '').trim();
    if (!clean) continue;
    const res = detectWakeWord(clean, customWakeWord, assistantName, sensitivity);
    if (res.detected) {
      if (res.commandAfterWake.length > bestHit.commandAfterWake.length || !bestHit.detected) {
        bestHit = res;
      }
      if (res.commandAfterWake.length >= 2) {
        return res;
      }
    }
  }
  return bestHit;
}

export interface FastRouteResult {
  reply: string;
  actions: AssistantAction[];
  skipNetwork: true;
}

function findContactMatch(
  text: string,
  contacts: Contact[]
): Contact | undefined {
  const lower = text.toLowerCase();
  for (const c of contacts) {
    if (c.name && lower.includes(c.name.toLowerCase())) {
      return c;
    }
    for (const alias of c.aliases || []) {
      if (alias.length >= 2 && lower.includes(alias.toLowerCase())) {
        return c;
      }
    }
  }
  return undefined;
}

function extractPhoneNumber(text: string, allowShortCodes = false): string {
  return extractDirectPhoneNumber(text, allowShortCodes);
}

/**
 * Extracts the actual WhatsApp or SMS message body from natural phrasing.
 */
export function extractWhatsAppMessage(text: string, contactName?: string): string {
  return extractMessageBody(text, contactName);
}

function parseSimpleMath(text: string): {expression: string; result: string} | null {
  const lower = text.toLowerCase();

  // Percentage calculations ("20% of 500", "20 percent of 500")
  const pctMatch = lower.match(
    /(\d+(?:\.\d+)?)\s*(?:%|percent|fisad|प्रतिशत)\s*(?:of|ka|ki)\s*(\d+(?:\.\d+)?)/i
  );
  if (pctMatch) {
    const p = Number(pctMatch[1]);
    const base = Number(pctMatch[2]);
    if (Number.isFinite(p) && Number.isFinite(base)) {
      const val = (p / 100) * base;
      const formatted = Number.isInteger(val)
        ? String(val)
        : Number(val.toFixed(4)).toString();
      return {expression: `${pctMatch[1]}% of ${pctMatch[2]}`, result: formatted};
    }
  }

  const normalized = lower
    .replace(/(?:\b(?:plus|jama)\b|जमा)/g, '+')
    .replace(/(?:\b(?:minus|ghata)\b|घटा)/g, '-')
    .replace(/(?:\b(?:times|multiply\s+by|multiplied\s+by|into|zarb|guna|x)\b|×|गुणा)/g, '*')
    .replace(/(?:\b(?:divided\s+by|divide\s+by|taqseem|bhaag)\b|÷|भाग)/g, '/');

  const match = normalized.match(/(\d+(?:\.\d+)?)\s*([+\-*/])\s*(\d+(?:\.\d+)?)/);
  if (!match) return null;

  const a = Number(match[1]);
  const op = match[2];
  const b = Number(match[3]);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  if (op === '/' && b === 0) return null;

  let val = 0;
  if (op === '+') val = a + b;
  else if (op === '-') val = a - b;
  else if (op === '*') val = a * b;
  else if (op === '/') val = a / b;

  const formatted = Number.isInteger(val)
    ? String(val)
    : Number(val.toFixed(4)).toString();
  return {
    expression: `${match[1]} ${op} ${match[3]}`,
    result: formatted,
  };
}

// Alarm parsing is delegated to alarmCallSmsEngine.ts (parseAlarmTime24)

const APP_PATTERNS: Array<{
  target: AppLaunchTarget;
  label: string;
  re: RegExp;
}> = [
  {target: 'youtube', label: 'YouTube', re: /(?:\b(?:youtube|you\s+tube)\b|یوٹیوب|यूट्यूब)/i},
  {target: 'whatsapp', label: 'WhatsApp', re: /(?:\b(?:whatsapp|whats\s+app)\b|واٹس\s*ایپ|व्हाट्सएप|व्हाट्सऐप)/i},
  {target: 'instagram', label: 'Instagram', re: /(?:\b(?:instagram|insta)\b|انسٹاگرام|इंस्टाग्राम)/i},
  {target: 'facebook', label: 'Facebook', re: /(?:\b(?:facebook|fb)\b|فیس\s*بک|फेसबुक)/i},
  {target: 'tiktok', label: 'TikTok', re: /(?:\b(?:tiktok|tik\s+tok)\b|ٹک\s*ٹاک|टिकटॉक)/i},
  {target: 'maps', label: 'Google Maps', re: /(?:\b(?:google\s+maps|maps|location|direction)\b|نقشہ|मैप्स)/i},
  {target: 'spotify', label: 'Spotify', re: /\b(?:spotify|music\s+app)\b/i},
  {target: 'email', label: 'Gmail / Email', re: /(?:\b(?:gmail|email|mail)\b|जीमेल)/i},
  {target: 'calculator', label: 'Calculator', re: /(?:\b(?:calculator)\b|کیلکولیٹر|कैलकुलेटर)/i},
  {target: 'dialer', label: 'Phone Dialer', re: /(?:\b(?:dialer|phone\s+dialer|keypad)\b|ڈائلر|डायलर)/i},
  {target: 'chrome', label: 'Chrome', re: /(?:\b(?:chrome|browser)\b|क्रोम)/i},
  {target: 'twitter', label: 'X (Twitter)', re: /(?:\b(?:twitter|x\s+app)\b|ٹویٹر|ट्विटर)/i},
  {target: 'linkedin', label: 'LinkedIn', re: /\b(?:linkedin|linked\s+in)\b/i},
  {target: 'telegram', label: 'Telegram', re: /(?:\b(?:telegram)\b|ٹیلیگرام|टेलीग्राम)/i},
  {target: 'snapchat', label: 'Snapchat', re: /(?:\b(?:snapchat|snap)\b|سنیپ\s*چیٹ|स्नैपचैट)/i},
  {target: 'netflix', label: 'Netflix', re: /(?:\b(?:netflix)\b|نیٹ\s*فلکس|नेटफ्लिक्स)/i},
  {target: 'amazon', label: 'Amazon', re: /(?:\b(?:amazon)\b|ایمازون|अमेज़न)/i},
  {target: 'daraz', label: 'Daraz', re: /(?:\b(?:daraz)\b|دراز)/i},
  {target: 'google', label: 'Google', re: /(?:\b(?:google)\b|گوگل|गूगल)/i},
];

function extractSearchQueryForApp(raw: string, appLabel: string): string {
  // e.g. "youtube par cricket highlights chalao" -> "cricket highlights"
  // e.g. "open youtube" -> ""
  const cleaned = raw
    .replace(
      /\b(open|launch|start|kholo|khol\s*do|khol|chala\s*do|chalao|on\s+karo|karo|kardo|please|jarvis|hey|phone|app|par|pe|mein|main|for|search|play|lagao|laga\s*do|dikhao|dekho)\b/gi,
      ' '
    )
    .replace(new RegExp(escapeRegex(appLabel), 'gi'), ' ')
    .replace(/\b(youtube|you\s+tube|google\s+maps|maps|google|whatsapp|instagram|facebook|tiktok|spotify|gmail|email|chrome|browser|calculator|twitter|linkedin|telegram|snapchat|netflix|amazon|daraz)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned;
}

/**
 * 0ms Local Fast-Path Command Router.
 * Handles direct device, app, camera, call, WhatsApp, timer, alarm, time, math,
 * flashlight, pocket mode, and explicit remember commands IMMEDIATELY without waiting
 * for a slow network roundtrip!
 */
export function routeFastLocalCommand(
  rawCommand: string,
  options: {
    contacts: Contact[];
    language: LanguageMode;
    userName: string;
    hasActiveMedia?: boolean;
    routines?: Array<{id: string; name: string; triggerPhrase: string}>;
    batteryLevel?: number | null;
    batteryCharging?: boolean | null;
    isOffline?: boolean;
  }
): FastRouteResult | null {
  const rawTrimmed = rawCommand.trim();
  if (!rawTrimmed) return null;
  // Strip leading wake-word prefix so both typed ("jarvis song pause kar do") and voice commands route identically!
  const text =
    rawTrimmed
      .replace(
        /^(?:(?:hey|ok|okay|yo|hello|hi|suno|sun|listen|bhai|ji)\s+)?(?:jarvis|jarves|jarvish|jarvix|jarwis|jarviz|جاروس|جارویس|जार्विस)(?:\s+(?:ji|bhai|sir|please|plz))?[\s,.:!?-]+/i,
        ''
      )
      .trim() || rawTrimmed;
  const lower = text.toLowerCase();
  const {
    contacts,
    language,
    userName,
    hasActiveMedia = false,
    routines = [],
    batteryLevel = null,
    batteryCharging = null,
    isOffline = false,
  } = options;
  const cleanUser =
    userName && userName.trim().toLowerCase() !== 'dost'
      ? userName.trim()
      : '';
  const suffix = cleanUser ? ` ${cleanUser}` : '';

  // 00. CONVERSATION SLEEP MODE ("Go to sleep", "Stop listening", "Good night Jarvis", "so jao")
  if (isSleepCommand(rawTrimmed)) {
    const reply =
      language === 'english'
        ? `Entering sleep mode${suffix}. Say Jarvis anytime when you need me.`
        : language === 'urdu'
          ? `جی بالکل${suffix}، سلیپ موڈ میں جا رہا ہوں۔ جب ضرورت ہو جاروس کہہ کر بلا لیجیے گا۔`
          : language === 'hindi'
            ? `जी बिल्कुल${suffix}, स्लीप मोड में जा रहा हूँ। जब ज़रूरत हो जार्विस कहकर बुला लीजिएगा।`
            : language === 'punjabi'
              ? `Ji bilkul${suffix}, sleep mode vich ja reha haan. Jadon lor hove Jarvis bol dena.`
              : `Ji bilkul${suffix}, sleep mode mein ja raha hoon. Jab zaroorat ho bas "Jarvis" bol dijiye.`;
    return {
      reply,
      actions: [{type: 'sleep_assistant', params: {}}],
      skipNetwork: true,
    };
  }

  // 00B. HONEST DEVICE SYSTEM CONTROLS (Silent/Ring Mode, Connectivity Check, Settings, Notifications, Screenshot)
  // Internet Connectivity Check (100% live verified in App.tsx via navigator.onLine + /api/health ping)
  if (
    /(?:internet|wifi|wi-fi|network|connectivity|connection|net|انٹرنیٹ|इंटरनेट)/i.test(
      lower
    ) &&
    /(?:check|status|working|connected|online|offline|chal\s*raha|aa\s*raha|hai\s*kya|batao|test|چیک|चेक)/i.test(
      lower
    )
  ) {
    const reply =
      language === 'english'
        ? `Checking internet and API connectivity now${suffix}.`
        : language === 'urdu'
          ? `ابھی انٹرنیٹ اور سسٹم کنکشن چیک کر رہا ہوں${suffix}۔`
          : language === 'hindi'
            ? `अभी इंटरनेट और सर्वर कनेक्शन चेक कर रहा हूँ${suffix}।`
            : `Abhi internet aur API connection check kar raha hoon${suffix}.`;
    return {
      reply,
      actions: [
        {
          type: 'device_system_control',
          params: {operation: 'check_connectivity'},
        },
      ],
      skipNetwork: true,
    };
  }

  // Phone Silent / Ring / Vibrate Mode ("Jarvis, mera phone silent kar do", "put phone on silent")
  if (
    /(?:phone|mobile|ringer|ringtone|فون|फोन)/i.test(lower) &&
    /(?:silent|mute|vibrate|ring\s*mode|normal\s*mode|general\s*mode|unmute|سائلنٹ|साइलेंट)/i.test(
      lower
    ) &&
    !/(?:song|music|video|youtube)/i.test(lower)
  ) {
    const operation = /(?:unmute|ring\s*mode|normal\s*mode|general\s*mode|sound\s*on)/i.test(
      lower
    )
      ? 'ring_mode'
      : /vibrate/i.test(lower)
        ? 'vibrate_mode'
        : 'silent_mode';
    const reply =
      language === 'english'
        ? `Checking device ringer control capability${suffix}.`
        : language === 'hindi'
          ? `फोन साइलेंट कंट्रोल चेक कर रहा हूँ${suffix}।`
          : `Phone silent mode control verify kar raha hoon${suffix}.`;
    return {
      reply,
      actions: [{type: 'device_system_control', params: {operation}}],
      skipNetwork: true,
    };
  }

  // Open Phone System Settings ("open phone settings", "wifi settings kholo", "battery settings")
  if (
    /(?:settings|setting|سیٹنگ|सेटिंग्स)/i.test(lower) &&
    /(?:open|khol|show|go\s+to|dikha|کھول|खोलो)/i.test(lower)
  ) {
    const section = /wifi|wi-fi/i.test(lower)
      ? 'wifi'
      : /bluetooth/i.test(lower)
        ? 'bluetooth'
        : /battery/i.test(lower)
          ? 'battery'
          : /display|brightness/i.test(lower)
            ? 'display'
            : /sound|volume|silent/i.test(lower)
              ? 'sound'
              : 'main';
    const reply =
      language === 'english'
        ? `Checking Android settings access for ${section}${suffix}.`
        : `Phone ${section} settings check kar raha hoon${suffix}.`;
    return {
      reply,
      actions: [
        {
          type: 'device_system_control',
          params: {operation: 'open_settings', section},
        },
      ],
      skipNetwork: true,
    };
  }

  // Read Phone Notifications ("read my notifications", "notifications parho")
  if (
    /(?:notifications?|نوٹیفکیشن|नोटिफिकेशन)/i.test(lower) &&
    /(?:read|parh|padh|check|bata|show|sunao|پڑھو|पढ़ो|बताओ)/i.test(lower)
  ) {
    const reply =
      language === 'english'
        ? `Checking notification access permission${suffix}.`
        : `Notification access permission check kar raha hoon${suffix}.`;
    return {
      reply,
      actions: [
        {
          type: 'device_system_control',
          params: {operation: 'read_notifications'},
        },
      ],
      skipNetwork: true,
    };
  }

  // Take Screenshot ("take a screenshot", "screenshot lo")
  if (
    /(?:screenshot|screen\s*shot|اسکرین\s*شاٹ|स्क्रीनशॉट)/i.test(lower) &&
    /(?:take|le|lo|capture|khinch|banao|لو|लो)/i.test(lower)
  ) {
    const reply =
      language === 'english'
        ? `Checking screen capture permission${suffix}.`
        : `Screenshot permission check kar raha hoon${suffix}.`;
    return {
      reply,
      actions: [
        {
          type: 'device_system_control',
          params: {operation: 'take_screenshot'},
        },
      ],
      skipNetwork: true,
    };
  }

  // 0A. SAVED ROUTINES (100% offline — e.g. "Emergency mode", "Focus mode")
  if (routines.length > 0) {
    const normalizedForRoutine = lower.replace(/[?.!,]/g, '').trim();
    const matchedRoutine = routines.find((r) => {
      const rName = r.name.trim().toLowerCase();
      const rTrig = r.triggerPhrase.trim().toLowerCase();
      return (
        (rTrig.length >= 3 &&
          (normalizedForRoutine === rTrig ||
            normalizedForRoutine.includes(rTrig))) ||
        (rName.length >= 3 &&
          (normalizedForRoutine === rName ||
            normalizedForRoutine.includes(`${rName} routine`) ||
            normalizedForRoutine.includes(`run ${rName}`) ||
            normalizedForRoutine.includes(`${rName} chala`)))
      );
    });
    if (matchedRoutine) {
      const reply =
        language === 'english'
          ? `Running your "${matchedRoutine.name}" routine now${suffix}.`
          : language === 'urdu'
            ? `جی بالکل${suffix}، آپ کی "${matchedRoutine.name}" روٹین چلا رہا ہوں۔`
            : `Ji bilkul${suffix}, aapki "${matchedRoutine.name}" routine abhi chala raha hoon.`;
      return {
        reply,
        actions: [
          {
            type: 'run_routine',
            params: {
              routineId: matchedRoutine.id,
              routineName: matchedRoutine.name,
            },
          },
        ],
        skipNetwork: true,
      };
    }
  }

  // 0. THEME SWITCH FIRST (so "light mode on karo" never triggers flashlight!)
  if (/(?:dark\s*mode|light\s*mode|dark\s*theme|light\s*theme)/i.test(lower)) {
    const mode = /light\s*(?:mode|theme)/i.test(lower) ? 'light' : 'dark';
    const reply =
      language === 'english'
        ? `Switched to ${mode} mode${suffix}.`
        : language === 'urdu'
          ? `جی بالکل${suffix}، ${mode === 'light' ? 'لائٹ' : 'ڈارک'} موڈ آن کر دیا ہے۔`
          : `Ji bilkul${suffix}, ${mode === 'light' ? 'Light' : 'Dark'} mode activate kar diya hai.`;
    return {
      reply,
      actions: [{type: 'set_theme', params: {mode}}],
      skipNetwork: true,
    };
  }

  // 0B. VOICE DISPLAY CONTROLS (brightness, eye comfort/night light, full screen, keep awake, text size/zoom, scroll, display off/on, reset)
  const displayMatch = parseDisplayVoiceCommand(text, language, cleanUser);
  if (displayMatch) {
    return {
      reply: displayMatch.reply,
      actions: displayMatch.actions,
      skipNetwork: true,
    };
  }

  // 0C. GMAIL & GOOGLE DRIVE CLOUD BACKUP ("gmail check karo", "gmail attach karo", "drive mein backup save karo", "google drive backup")
  if (
    (/(?:google\s*drive|drive\s+(?:mein|me|par|backup|sync|save|restore)|memory\s+backup|backup\s+(?:save|restore|karo|banao|drive)|ڈرائیو|بیک\s*اپ)/i.test(
      lower
    ) &&
      /(?:backup|sync|save|store|restore|upload|open|khol|check|karo|kar\s*do|banao|لگا|محفوظ|کھول)/i.test(
        lower
      )) ||
    (/(?:gmail|email|inbox|جی\s*میل|ای\s*میل|जीमेल)/i.test(lower) &&
      /(?:attach|connect|link|check|read|parh|padh|dikha|show|open|khol|send|bhej|compose|لکھ|کھول|دکھا|چیک|پڑھ)/i.test(
        lower
      ))
  ) {
    const isDrive = /(?:drive|backup|sync|restore|ڈرائیو|بیک\s*اپ)/i.test(lower);
    const section = isDrive ? 'drive' : 'gmail';
    const reply =
      language === 'english'
        ? isDrive
          ? `Opening Google Drive Memory Backup panel now${suffix}.`
          : `Opening your Gmail & Cloud panel now${suffix}.`
        : language === 'urdu'
          ? isDrive
            ? `جی بالکل${suffix}، گوگل ڈرائیو میموری بیک اپ پینل کھول دیا ہے۔`
            : `جی بالکل${suffix}، آپ کا جی میل اور کلاؤڈ پینل کھول دیا ہے۔`
          : isDrive
            ? `Ji bilkul${suffix}, Google Drive Memory Backup panel abhi open kar diya hai.`
            : `Ji bilkul${suffix}, Gmail aur Google Drive Cloud panel abhi open kar diya hai.`;
    return {
      reply,
      actions: [{type: 'open_workspace_cloud', params: {section}}],
      skipNetwork: true,
    };
  }

  // 1. LIVE PHONE CAMERA & VISION SCANNER (Open, Close, Flip Lens, Capture, Live AR Object Labels)
  if (
    /(?:camera|کیمرہ|कैमरा)/i.test(lower) &&
    /(?:band|close|off|stop|exit|بند|बंद)/i.test(lower)
  ) {
    const reply =
      language === 'english'
        ? `Closed the camera${suffix}.`
        : language === 'urdu'
          ? `جی بالکل${suffix}، کیمرہ بند کر دیا ہے۔`
          : `Ji bilkul${suffix}, camera band kar diya hai.`;
    return {
      reply,
      actions: [{type: 'open_camera', params: {facing: 'environment', action: 'close'}}],
      skipNetwork: true,
    };
  }

  if (
    /(?:camera|کیمرہ|कैमरा)/i.test(lower) &&
    /(?:flip|switch|badal|badlo|ghuma|palat|change)/i.test(lower)
  ) {
    const explicitFront = /(?:front|selfie|aage)/i.test(lower);
    const explicitBack = /(?:back|rear|peeche|piche)/i.test(lower);
    const reply =
      language === 'english'
        ? `Switched the camera lens${suffix}.`
        : `Ji bilkul${suffix}, camera lens switch kar diya hai.`;
    return {
      reply,
      actions: [
        {
          type: 'open_camera',
          params: {
            facing: explicitFront ? 'user' : 'environment',
            action: explicitFront || explicitBack ? 'open' : 'flip',
          },
        },
      ],
      skipNetwork: true,
    };
  }

  const isVisionAsk =
    /(?:mere\s+samne\s+kya|saamne\s+kya|what\s+is\s+(?:this|in\s+front)|yeh\s+kya\s+cheez\s+hai|ye\s+kya\s+cheez|is\s+cheez\s+ko\s+(?:dekho|scan|pehchano)|scan\s+(?:this|kero|karo)|camera\s+se\s+(?:dekho|batao|pucho|scan)|object\s+(?:name|detect|scan))/i.test(
      lower
    );
  const isCapturePhoto =
    /(?:photo\s+(?:khinch|le|lo|click|capture)|take\s+(?:a\s+)?(?:photo|picture)|capture\s+(?:photo|frame)|freeze\s+frame)/i.test(
      lower
    );
  const isOpenCamera =
    /(?:camera|کیمرہ|कैमरा|selfie|سیلفی|photo\s+(?:khinch|le|lo|click|capture)|take\s+(?:a\s+)?(?:photo|picture|selfie))/i.test(
      lower
    ) &&
    /(?:open|khol|start|chala|chalu|on|lo|le|khinch|take|click|capture|dikha|bata|puch|dekho|scan|لگا|کھول)/i.test(
      lower
    );

  if (isVisionAsk || isOpenCamera) {
    const isFront = /(?:front|selfie|aage|سیلفی)/i.test(lower);
    const visionQuestion = isVisionAsk
      ? text
      : /(?:batao|bata|puch|kya\s+hai|identify|explain|read|parh)/i.test(lower)
        ? text
        : '';
    const reply =
      language === 'english'
        ? isVisionAsk
          ? `Opening Jarvis Vision HUD now${suffix} — live object names will appear directly above everything in view.`
          : `Opening the ${isFront ? 'front' : 'live'} camera with automatic object labeling${suffix}.`
        : language === 'urdu'
          ? `جی بالکل${suffix}، جاروس لائیو ویژن کیمرہ کھول دیا ہے — ہر چیز کا نام اوپر نظر آئے گا۔`
          : isVisionAsk
            ? `Ji bilkul${suffix}, Jarvis Live Vision Camera khol diya hai — samne har cheez ka naam uper show hoga.`
            : `Ji bilkul${suffix}, ${isFront ? 'front selfie' : 'Jarvis Live Vision'} camera khol diya hai — samne har cheez ka naam uper show hoga.`;
    return {
      reply,
      actions: [
        {
          type: 'open_camera',
          params: {
            facing: isFront ? 'user' : 'environment',
            action: isCapturePhoto ? 'capture' : 'open',
            question: visionQuestion,
          },
        },
      ],
      skipNetwork: true,
    };
  }

  // 2. FLASHLIGHT ON / OFF / TOGGLE (100% offline! Supports Urdu, Roman Urdu, Hindi, Punjabi, English)
  if (
    /(?:flashlight|flash\s*light|torch|\bflash\b|فلیش\s*لائٹ|ٹارچ|फ्लैश\s*लाइट|टॉर्च|बत्ती|batti|بتی|\blight\b)/i.test(
      lower
    ) &&
    !/\blight\s*(?:mode|theme)\b/i.test(lower)
  ) {
    const wantOff = /(?:off|band|bujha|bujhaa|stop|close|بند|بجھا|ऑफ|बंद|बुझा)/i.test(lower);
    const wantOn = /(?:on|jala|baal|bal\s*de|chalu|chala|open|start|kar\s*do|kar\s*de|karo|آن|جلا|بال|ऑन|चालू|जला|करो)/i.test(
      lower
    );
    const wantToggle =
      /(?:toggle|badal|switch)/i.test(lower) ||
      /^(?:flashlight|flash\s*light|torch|batti|فلیش\s*لائٹ|ٹارچ|بتی|फ्लैश\s*लाइट|टॉर्च|बत्ती)[\s!?.]*$/i.test(lower);
    if (wantOff || wantOn || wantToggle) {
      const state: 'on' | 'off' | 'toggle' = wantOff
        ? 'off'
        : wantOn
          ? 'on'
          : 'toggle';
      const reply =
        language === 'english'
          ? state === 'off'
            ? `Flashlight turned off${suffix}.`
            : state === 'on'
              ? `Flashlight turned on${suffix}.`
              : `Toggled the flashlight${suffix}.`
          : language === 'urdu'
            ? state === 'off'
              ? 'فلیش لائٹ بند کر دی ہے۔'
              : 'فلیش لائٹ آن کر دی ہے۔'
            : language === 'hindi'
              ? state === 'off'
                ? `जी बिल्कुल${suffix}, फ्लैशलाइट बंद कर दी है।`
                : state === 'on'
                  ? `जी बिल्कुल${suffix}, फ्लैशलाइट ऑन कर दी है।`
                  : `जी बिल्कुल${suffix}, फ्लैशलाइट टॉगल कर दी है।`
              : language === 'punjabi'
                ? state === 'off'
                  ? `Ji bilkul${suffix}, batti bujha ditti ae.`
                  : state === 'on'
                    ? `Ji bilkul${suffix}, batti baal ditti ae.`
                    : `Ji bilkul${suffix}, flashlight badal ditti ae.`
                : state === 'off'
                  ? `Ji bilkul${suffix}, flashlight band kar di hai.`
                  : state === 'on'
                    ? `Ji bilkul${suffix}, flashlight on kar di hai.`
                    : `Ji bilkul${suffix}, flashlight toggle kar di hai.`;
      return {
        reply,
        actions: [{type: 'toggle_flashlight', params: {state}}],
        skipNetwork: true,
      };
    }
  }

  // 3. POCKET / SCREEN-OFF MODE (note: "sleep mode" is handled above by sleep_assistant)
  if (
    /(?:pocket\s*mode|screen\s*off|off\s*screen|black\s*screen|اسکرین\s*آف|پاکٹ\s*موڈ)/i.test(
      lower
    )
  ) {
    const explicitDisable =
      /(?:band|exit|wake|close|wapas|disable|hat[ao]|khatam)/i.test(lower) ||
      /(?:pocket\s*mode\s*off|off\s+pocket)/i.test(lower);
    const enabled = !explicitDisable;
    const reply =
      language === 'english'
        ? enabled
          ? `Screen-Off Pocket Mode is active${suffix}. Simply say Jarvis anytime.`
          : `Welcome back${suffix}. Screen is active now.`
        : language === 'urdu'
          ? enabled
            ? 'اسکرین آف پاکٹ موڈ آن کر دیا ہے، جب چاہیں جاروس کہہ کر بلا لیں۔'
            : 'اسکرین دوبارہ فعال کر دی ہے، جی فرمائیے۔'
          : enabled
            ? `Ji bilkul${suffix}, Off-Screen Pocket Mode activate kar diya hai. Jab bhi zaroorat ho bas "Jarvis" bol dijiye.`
            : `Ji bilkul${suffix}, screen wapas active kar di hai.`;
    return {
      reply,
      actions: [{type: 'toggle_pocket_mode', params: {enabled}}],
      skipNetwork: true,
    };
  }

  // 3B. FULL VOICE MUSIC & VIDEO CONTROLS (stop, pause, resume, replay, next, previous, volume, mute)
  const hasMediaWord =
    /(?:song|gana|gaana|music|track|naat|qawali|qawwali|tilawat|video|movie|film|player|mp3|youtube|گانا|نعت|میوزک|ویڈیو|مووی)/i.test(
      lower
    );

  // REPLAY ("yahi song dubara say play kar do", "song replay kar do", "replay", "restart karo", "gana dobara shuru karo", "phir se chalao", "shuru se play karo", "ek baar aur chalao")
  if (
    /(?:\breplay\b|\brepeat\b|\brestart\b(?:\s+(?:song|music|video|movie|track|this|karo|kardo|kar\s*do|kar\s*de))?|(?:dobara|dubara|doobara|phir|fir|wapas)\s+(?:se|say|sy)?\s*(?:shuru|start|play|chala|laga|suna)|(?:shuru|start|starting)\s+(?:se|say|sy)\s*(?:chala|play|laga|kar)|(?:yahi|yehi|yeh|yah|ye|same|this|is)\s+(?:song|gana|gaana|music|track|video|movie)\s+(?:ko\s+)?(?:dobara|dubara|doobara|phir|fir|again|replay|repeat|restart|shuru)|(?:play|chala(?:o|\s*do|\s*de)?|laga(?:o|\s*do)?|suna(?:o|\s*do)?)\s+(?:this|same|it|yahi|yehi)?\s*(?:song|gana|track)?\s*(?:again|dobara|dubara|doobara|once\s+more|ek\s+baar\s+aur|aik\s+dafa\s+aur)|(?:ek\s+baar|aik\s+dafa|ek\s+dafa)\s+aur\s*(?:chala|play|laga|suna)?|ری\s*پلے|شروع\s+سے|دوبارہ\s+(?:چلا|پلے|لگا))/i.test(
      lower
    ) &&
    !/restart\s+(?:phone|device|app|system|computer|pc|laptop)/i.test(lower)
  ) {
    const reply =
      language === 'english'
        ? `Replaying this track from the start${suffix}.`
        : language === 'urdu'
          ? `جی بالکل${suffix}، یہی گانا شروع سے دوبارہ چلا رہا ہوں۔`
          : `Ji bilkul${suffix}, yahi song shuru se dubara play kar raha hoon.`;
    return {
      reply,
      actions: [{type: 'media_control', params: {operation: 'replay'}}],
      skipNetwork: true,
    };
  }

  // NEXT SONG / TRACK / MOVIE ("next song play kar do", "agla gana chalao", "change song", "dusra song", "gana badal do")
  if (
    /(?:next\s+(?:song|gana|gaana|track|music|video|movie)|agla\s+(?:song|gana|gaana|track|video|movie)|(?:change|badal|badlo|skip|dusra|doosra|koi\s+aur)\s+(?:the\s+)?(?:song|gana|gaana|track|music|video|movie)|(?:song|gana|gaana|music|track|video)\s+(?:next|change|badal|badlo|skip)|skip\s+(?:song|track|this|kar|karo|kar\s*do)|اگلا\s+گانا|گانا\s+بدل)/i.test(
      lower
    ) ||
    /^(?:next|agla|skip)\s*(?:karo|kardo|kar\s*do|kar\s*de|la\s*de|la|play|chalao|chala\s*do|chala\s*de)?[\s!?.]*$/i.test(
      lower
    )
  ) {
    const reply =
      language === 'english'
        ? `Playing the next track now${suffix}.`
        : language === 'urdu'
          ? `جی بالکل${suffix}، اگلا گانا چلا رہا ہوں۔`
          : language === 'punjabi'
            ? `Ji bilkul${suffix}, agla gaana hunne la reha haan.`
            : `Ji bilkul${suffix}, agla song abhi play kar raha hoon.`;
    return {
      reply,
      actions: [{type: 'media_control', params: {operation: 'next'}}],
      skipNetwork: true,
    };
  }

  // PREVIOUS SONG / TRACK ("previous song", "prev song", "back song", "pichla gana chalao", "pichla gaana la")
  if (
    /(?:(?:previous|prev|back|pichla|pechla)\s+(?:the\s+)?(?:song|gana|gaana|track|music|video|movie)|(?:song|gana|gaana|track|video)\s+(?:previous|prev|pichla|pechla|back)|پچھلا\s+گانا)/i.test(
      lower
    ) ||
    /^(?:previous|prev|pichla|pechla)\s*(?:karo|kardo|kar\s*do|kar\s*de|la\s*de|la|play|chalao|chala\s*do|chala\s*de)?[\s!?.]*$/i.test(
      lower
    )
  ) {
    const reply =
      language === 'english'
        ? `Playing the previous track${suffix}.`
        : language === 'urdu'
          ? `جی بالکل${suffix}، پچھلا گانا چلا رہا ہوں۔`
          : language === 'punjabi'
            ? `Ji bilkul${suffix}, pichla gaana wapas la ditta ae.`
            : `Ji bilkul${suffix}, pichla song wapas chala diya hai.`;
    return {
      reply,
      actions: [{type: 'media_control', params: {operation: 'previous'}}],
      skipNetwork: true,
    };
  }

  // PAUSE ("song pause kar do", "song puse kar do", "gana rok do", "rok de", "music pause", "roko")
  if (
    /(?:\b(?:pause|puse|paus|paush|pos)\b|rok\s*(?:do|de|lo)?|roko|ruk\s*(?:do|jao)|thora\s+roko|thodi\s+der\s+roko|روکو|روک\s+دو|روک\s+دے|پاز)/i.test(
      lower
    ) &&
    (hasMediaWord ||
      /^(?:pause|puse|paus|paush|rok\s*(?:do|de)?|roko|ruk\s*do|پاز|روکو)(?:\s+karo|\s+kardo|\s+kar\s*do|\s+kar\s*de)?[\s!?.]*$/i.test(
        lower
      ))
  ) {
    const reply =
      language === 'english'
        ? `Paused playback${suffix}.`
        : language === 'urdu'
          ? `جی بالکل${suffix}، گانا پاز کر دیا ہے۔`
          : language === 'punjabi'
            ? `Ji bilkul${suffix}, gaana rok ditta ae.`
            : `Ji bilkul${suffix}, song pause kar diya hai.`;
    return {
      reply,
      actions: [{type: 'media_control', params: {operation: 'pause'}}],
      skipNetwork: true,
    };
  }

  // RESUME / PLAY CURRENT SONG ("song resume karo", "wapas chalao", OR bare "song play kar do" / "play" when media is already open!)
  const isExplicitResume =
    /(?:\bresume\b|unpause|wapas\s+(?:chala|play)|continue\s*(?:song|music|movie|karo|kar\s*do)?|پلے\s+کریں|دوبارہ\s+شروع)/i.test(
      lower
    ) &&
    (hasMediaWord ||
      /^(?:resume|unpause|continue|wapas\s+(?:chalao|chala\s*do|chala\s*de|play))(?:\s+karo|\s+kardo|\s+kar\s*do|\s+kar\s*de)?[\s!?.]*$/i.test(
        lower
      ));

  const isBarePlayResume =
    hasActiveMedia &&
    /^(?:(?:yahi|yehi|yeh|ye|is|the|this)\s+)?(?:(?:song|gana|gaana|music|track|video|movie|player)\s+)?(?:play|chalao|chala\s*do|chala\s*de|chalu\s*karo|chalu\s*kar\s*do|start|on)(?:\s+(?:karo|kardo|kar\s*do|kar\s*de|song|gana|gaana|music))?[\s!?.]*$/i.test(
      lower
    );

  if (isExplicitResume || isBarePlayResume) {
    const reply =
      language === 'english'
        ? `Resumed playback${suffix}.`
        : language === 'urdu'
          ? `جی بالکل${suffix}، گانا دوبارہ پلے کر دیا ہے۔`
          : language === 'punjabi'
            ? `Ji bilkul${suffix}, gaana dobara chala ditta ae.`
            : `Ji bilkul${suffix}, song play kar diya hai.`;
    return {
      reply,
      actions: [{type: 'media_control', params: {operation: 'resume'}}],
      skipNetwork: true,
    };
  }

  // VOLUME / MUTE CONTROLS ("awaz barhao", "awaaz wadha de", "volume kam karo", "awaaz ghatt kar", "mute kar do")
  if (/(?:\bunmute\b|awaa?z\s+khol|sound\s+on)/i.test(lower)) {
    return {
      reply:
        language === 'english'
          ? `Unmuted audio${suffix}.`
          : language === 'punjabi'
            ? `Ji bilkul${suffix}, awaaz khol ditti ae.`
            : `Ji bilkul${suffix}, awaz unmute kar di hai.`,
      actions: [{type: 'media_control', params: {operation: 'unmute'}}],
      skipNetwork: true,
    };
  }
  if (/(?:\bmute\b|awaa?z\s+band|sound\s+off)/i.test(lower)) {
    return {
      reply:
        language === 'english'
          ? `Muted audio${suffix}.`
          : language === 'punjabi'
            ? `Ji bilkul${suffix}, awaaz band kar ditti ae.`
            : `Ji bilkul${suffix}, awaz mute kar di hai.`,
      actions: [{type: 'media_control', params: {operation: 'mute'}}],
      skipNetwork: true,
    };
  }
  if (
    /(?:volume|awaz|awaaz|sound|آواز)/i.test(lower) &&
    /(?:up|barha|wadha|wadh|vadh|zyada|tez|high|increase|zyada\s+kar|بڑھا|تیز|ودھا)/i.test(lower)
  ) {
    return {
      reply:
        language === 'english'
          ? `Increased the volume${suffix}.`
          : language === 'punjabi'
            ? `Ji bilkul${suffix}, awaaz wadha ditti ae.`
            : `Ji bilkul${suffix}, volume barha diya hai.`,
      actions: [{type: 'media_control', params: {operation: 'volume_up'}}],
      skipNetwork: true,
    };
  }
  if (
    /(?:volume|awaz|awaaz|sound|آواز)/i.test(lower) &&
    /(?:down|kam|ghatt|ghat|ghata|slow|low|decrease|ahista|کم|آہستہ|گھٹ)/i.test(lower)
  ) {
    return {
      reply:
        language === 'english'
          ? `Lowered the volume${suffix}.`
          : language === 'punjabi'
            ? `Ji bilkul${suffix}, awaaz ghatt kar ditti ae.`
            : `Ji bilkul${suffix}, volume kam kar diya hai.`,
      actions: [{type: 'media_control', params: {operation: 'volume_down'}}],
      skipNetwork: true,
    };
  }

  // STOP ("song band karo", "stop kar do", "music stop karo", "movie band karo")
  if (
    (hasMediaWord && /(?:stop|band|close|khatam|off|بند)/i.test(lower)) ||
    /^(?:stop|band)\s*(?:karo|kardo|kar\s*do|kar\s*de)?[\s!?.]*$/i.test(lower)
  ) {
    const reply =
      language === 'english'
        ? `Stopped playback${suffix}.`
        : language === 'urdu'
          ? `جی بالکل${suffix}، بند کر دیا ہے۔`
          : `Ji bilkul${suffix}, music band kar diya hai.`;
    return {
      reply,
      actions: [{type: 'media_control', params: {operation: 'stop'}}],
      skipNetwork: true,
    };
  }

  // 3C. PHONE GALLERY, MP3 SONGS & MOVIES LIBRARY ACCESS ("gallery kholo", "phone ke mp3 dikhao", "meri movies dikhao")
  if (
    /(?:gallery|gallrey|photos|pictures|tasweer|mp3\s+(?:list|songs|folder)|phone\s+(?:songs|music|movies|media|gallery)|گیلری)/i.test(
      lower
    ) &&
    /(?:open|khol|dikha|show|access|dekh|کھول|دکھا)/i.test(lower)
  ) {
    const filter = /movie|film|video/i.test(lower)
      ? 'video'
      : /mp3|song|music|audio/i.test(lower)
        ? 'audio'
        : /gallery|gallrey|photo|picture|tasweer|گیلری/i.test(lower)
          ? 'image'
          : 'all';
    const reply =
      language === 'english'
        ? `Opening your Phone Gallery and Media library${suffix}.`
        : language === 'urdu'
          ? `جی بالکل${suffix}، آپ کی فون گیلری اور میڈیا لائبریری کھول دی ہے۔`
          : `Ji bilkul${suffix}, Phone Gallery aur MP3/Movies library abhi open kar di hai.`;
    return {
      reply,
      actions: [{type: 'open_media_library', params: {filter}}],
      skipNetwork: true,
    };
  }

  // 3D. LOCAL PHONE MP3 / MOVIE PLAYBACK ("phone ka mp3 chalao", "meri movie play karo", "offline song chalao")
  if (
    /(?:(?:phone|local|offline|mera|meri)\s+(?:ka\s+|ki\s+)?(?:mp3|song|gana|music|movie|film|video)|(?:movie|film|mp3)\s+(?:play|chalao|chala\s*do|lagao)|(?:play|chalao|chala\s*do|lagao)\s+(?:my\s+|meri\s+|mera\s+)?(?:movie|film|mp3))/i.test(
      lower
    )
  ) {
    const kind = /movie|film|video/i.test(lower) ? 'video' : 'audio';
    const cleanedQuery = text
      .replace(
        /\b(jarvis|hey|please|phone|local|offline|mera|meri|mere|ka|ki|ke|play|karo|kardo|kar\s*do|kar\s*de|chalao|chala\s*do|sunao|lagao|mp3|song|gana|music|movie|film|video)\b/gi,
        ' '
      )
      .replace(/\s+/g, ' ')
      .trim();
    const reply =
      language === 'english'
        ? `Playing from your phone ${kind === 'video' ? 'movies' : 'MP3 library'}${suffix}.`
        : language === 'urdu'
          ? `جی بالکل${suffix}، آپ کے فون سے ${kind === 'video' ? 'مووی' : 'ایم پی تھری گانا'} چلا رہا ہوں۔`
          : `Ji bilkul${suffix}, aapke phone ki ${kind === 'video' ? 'movies' : 'MP3'} library check kar ke play kar raha hoon.`;
    return {
      reply,
      actions: [
        {
          type: 'play_local_media',
          params: {kind, query: cleanedQuery},
        },
      ],
      skipNetwork: true,
    };
  }

  // 3E. DIRECT IN-APP SONG PLAYBACK ("Pasoori song play karo", "Pasoori gaana chala de", "Atif Aslam ka gana chalao")
  const hasSongKeyword =
    /(?:song|gana|gaana|songs|music|naat|qawali|qawwali|tilawat|ghazal|track|گانا|نعت|قوالی|غزل)/i.test(
      lower
    );
  const hasPlayVerb =
    /(?:play|chalao|chala\s*do|chala\s*de|sunao|suna\s*do|suna\s*de|lagao|laga\s*do|laga\s*de|la\s*de|baja\s*do|bajao|listen|چلاؤ|سناؤ|لگاؤ|چلا\s+دے)/i.test(
      lower
    );
  const startsWithPlay = /^(?:jarvis\s+)?(?:play|chalao|sunao|lagao)\s+(.+)/i.test(lower);
  const isNotOtherApp = !/(?:whatsapp|instagram|facebook|tiktok|maps|gmail|email|camera|flashlight|torch|alarm|timer|pocket|mode)/i.test(
    lower
  );

  if (
    isNotOtherApp &&
    ((hasSongKeyword && hasPlayVerb) ||
      (startsWithPlay && !/\b(?:youtube|google|chrome)\s*$/i.test(lower)))
  ) {
    const extractedSongQuery = text
      .replace(
        /\b(jarvis|hey|please|youtube|you\s+tube|par|pe|te|mein|main|direct|abhi|hun|koi|ek|ka|ki|ke|da|di|play|karo|kardo|kar\s+do|kar\s+de|chalao|chala\s*do|chala\s*de|sunao|suna\s*do|suna\s*de|lagao|laga\s*do|laga\s*de|la\s*de|bajao|baja\s*do|listen\s+to|mujhe|menu|mere\s+liye)\b/gi,
        ' '
      )
      .replace(/\s+/g, ' ')
      .trim();

    const cleanQuery = extractedSongQuery || text.trim();
    const isGenericOnly = /^(?:song|gana|gaana|music|naat|qawali|qawwali|ghazal)$/i.test(
      cleanQuery
    );
    const finalQuery = isGenericOnly
      ? /naat/i.test(lower)
        ? 'Atif Aslam Tajdar e Haram naat'
        : /qaw/i.test(lower)
          ? 'Nusrat Fateh Ali Khan qawwali'
          : 'Pasoori Coke Studio official song'
      : cleanQuery;

    const reply =
      language === 'english'
        ? `Playing "${finalQuery}" right here${suffix}.`
        : language === 'urdu'
          ? `جی بالکل${suffix}، "${finalQuery}" ابھی یہیں چلا رہا ہوں۔`
          : language === 'punjabi'
            ? `Ji bilkul${suffix}, "${finalQuery}" hunne ethe hi chala reha haan.`
            : `Ji bilkul${suffix}, "${finalQuery}" abhi direct yahin play kar raha hoon.`;

    return {
      reply,
      actions: [
        {
          type: 'play_song',
          params: {query: finalQuery},
        },
      ],
      skipNetwork: true,
    };
  }

  // 4. WHATSAPP MESSAGE ("whatsapp pay Ammi ko yah message kar de ke main ghar aa raha hoon", "Ali ko WhatsApp par salam bhej do")
  if (
    /(?:whatsapp|whastapp|watsapp|واٹس\s*ایپ)/i.test(lower) &&
    (/(?:message|msg|bhej|send|likh|karo|kar\s*de|kar\s*do|bol\s+do|بھیجو)/i.test(lower) ||
      Boolean(findContactMatch(text, contacts)) ||
      Boolean(extractPhoneNumber(text)))
  ) {
    const matchedContact = findContactMatch(text, contacts);
    const spokenPhone = extractPhoneNumber(text);
    const messageBody = extractWhatsAppMessage(
      text,
      matchedContact?.name || spokenPhone
    );
    const contactName = matchedContact?.name || spokenPhone || 'WhatsApp';
    const phoneNumber = matchedContact?.phone || spokenPhone;

    if (matchedContact || spokenPhone || messageBody) {
      const reply =
        language === 'english'
          ? messageBody
            ? `Sending WhatsApp to ${contactName}: "${messageBody}"${suffix}.`
            : `Opening WhatsApp for ${contactName} now${suffix}.`
          : language === 'urdu'
            ? `${contactName} کو واٹس ایپ میسج بھیج رہا ہوں۔`
            : messageBody
              ? `Ji bilkul${suffix}, ${contactName} ko WhatsApp par "${messageBody}" abhi bhej raha hoon.`
              : `Ji bilkul${suffix}, ${contactName} ka WhatsApp abhi direct open kar raha hoon.`;
      return {
        reply,
        actions: [
          {
            type: 'send_whatsapp_message',
            params: {contactName, phoneNumber, message: messageBody},
          },
        ],
        skipNetwork: true,
      };
    }
  }

  // 4B. CELLULAR DIRECT SMS MESSAGE (100% offline — works over SIM without internet!)
  if (
    !/(?:whatsapp|whastapp|watsapp|واٹس\s*ایپ)/i.test(lower) &&
    (/(?:\bsms\b|text\s+message|direct\s+sms|ایس\s*ایم\s*ایس|एसएमएस)/i.test(lower) ||
      (/(?:message|msg|text|میسج|मैसेज)/i.test(lower) &&
        /(?:bhej|send|likh|kar\s*de|kar\s*do|karo|بھیجو|भेजो)/i.test(lower) &&
        (Boolean(findContactMatch(text, contacts)) ||
          Boolean(extractPhoneNumber(text)))))
  ) {
    const matchedContact = findContactMatch(text, contacts);
    const spokenPhone = extractPhoneNumber(text);
    const smsBody = extractWhatsAppMessage(
      text,
      matchedContact?.name || spokenPhone
    );
    if (matchedContact || spokenPhone) {
      const contactName = matchedContact?.name || spokenPhone;
      const phoneNumber = matchedContact?.phone || spokenPhone;
      const reply =
        language === 'english'
          ? smsBody
            ? `Sending SMS to ${contactName}: "${smsBody}"${suffix}.`
            : `Opening SMS for ${contactName} now${suffix}.`
          : language === 'urdu'
            ? `جی بالکل${suffix}، ${contactName} کو ایس ایم ایس کھول رہا ہوں۔`
            : language === 'hindi'
              ? smsBody
                ? `जी बिल्कुल${suffix}, ${contactName} को SMS "${smsBody}" अभी तैयार कर रहा हूँ।`
                : `जी बिल्कुल${suffix}, ${contactName} के लिए SMS अभी खोल रहा हूँ।`
              : language === 'punjabi'
                ? smsBody
                  ? `Ji bilkul${suffix}, ${contactName} nu SMS "${smsBody}" hunne bhej reha haan.`
                  : `Ji bilkul${suffix}, ${contactName} layi SMS hunne khol reha haan.`
                : smsBody
                  ? `Ji bilkul${suffix}, ${contactName} ko direct SMS "${smsBody}" abhi ready kar raha hoon.`
                  : `Ji bilkul${suffix}, ${contactName} ke liye direct SMS abhi open kar raha hoon.`;
      return {
        reply,
        actions: [
          {
            type: 'send_sms',
            params: {contactName, phoneNumber, message: smsBody},
          },
        ],
        skipNetwork: true,
      };
    }
    // Explicit SMS request without a saved contact: open editable Direct SMS card so user can type number in 1 tap
    if (/(?:\bsms\b|text\s+message|ایس\s*ایم\s*ایس|एसएमएस)/i.test(lower)) {
      const reply =
        language === 'english'
          ? `Direct SMS card is ready${suffix}. Please enter the phone number or pick a contact to send.`
          : language === 'urdu'
            ? `ڈائریکٹ ایس ایم ایس کارڈ تیار ہے${suffix}۔ براہِ کرم نمبر درج کریں یا کانٹیکٹس میں شامل کریں۔`
            : `Direct SMS card tayyar hai${suffix}. Neeche number likhein ya Contacts se add karein.`;
      return {
        reply,
        actions: [
          {
            type: 'send_sms',
            params: {contactName: 'Direct SMS', phoneNumber: '', message: smsBody},
          },
        ],
        skipNetwork: true,
      };
    }
  }

  // 5. DIRECT PHONE CALL (100% offline over cellular — saved contacts, raw numbers, and emergency shortcodes 15/1122/911)
  if (
    /(?:(?:direct\s+)?call\s+|(?:ko|nu|noon|par|pe|pay|को)\s+(?:direct\s+)?(?:call|phone|कॉल|फोन)|phone\s+(?:mila|la|kar|laga)|call\s+(?:laga|la|kar|mila|karni)|dial\s+|کال\s+(?:کرو|لا|ملا)|فون\s+(?:ملا|لا)|कॉल\s+(?:करो|लगाओ|करनी))/i.test(
      lower
    ) &&
    !/(?:what\s+do\s+you\s+call|kya\s+kehte)/i.test(lower)
  ) {
    const matchedContact = findContactMatch(text, contacts);
    const spokenPhone = extractPhoneNumber(text, true);
    if (matchedContact || spokenPhone) {
      const contactName = matchedContact?.name || spokenPhone;
      const phoneNumber = matchedContact?.phone || spokenPhone;
      const reply =
        language === 'english'
          ? `Calling ${contactName} now${suffix}.`
          : language === 'urdu'
            ? `جی بالکل${suffix}، ${contactName} کو ڈائریکٹ کال ملا رہا ہوں۔`
            : language === 'hindi'
              ? `जी बिल्कुल${suffix}, ${contactName} को डायरेक्ट कॉल लगा रहा हूँ।`
              : language === 'punjabi'
                ? `Ji bilkul${suffix}, ${contactName} nu hunne direct call la reha haan.`
                : `Ji bilkul${suffix}, ${contactName} ko abhi direct call mila raha hoon.`;
      return {
        reply,
        actions: [
          {
            type: 'make_phone_call',
            params: {contactName, phoneNumber},
          },
        ],
        skipNetwork: true,
      };
    }
    if (isOffline) {
      const reply =
        language === 'english'
          ? `I could not find that name in your saved Contacts${suffix}. Please say the phone number or add them in Contacts.`
          : language === 'urdu'
            ? `یہ نام آپ کے محفوظ کانٹیکٹس میں نہیں ملا${suffix}۔ براہِ کرم نمبر بولیں یا کانٹیکٹس میں شامل کریں۔`
            : language === 'punjabi'
              ? `Eh naa tuhade saved Contacts vich nahi milya${suffix}. Meharbani karke seedha number dasso ya Contacts vich add kar lo.`
              : `Yeh naam aapke saved Contacts mein nahi mila${suffix}. Please direct phone number bolein ya Contacts tab mein save kar lein.`;
      return {reply, actions: [], skipNetwork: true};
    }
  }

  // 5B. OFFLINE CONTACT NUMBER LOOKUP ("Ammi ka number kya hai", "Ammi da number ki ae")
  if (
    /(?:number|phone\s+number|contact|نمبر)/i.test(lower) &&
    /(?:kya\s+hai|ki\s+ae|batao|bata\s*do|dasso|dass|dikhao|show|what\s+is|tell|بتاؤ|دسو|کیا\s+ہے)/i.test(
      lower
    )
  ) {
    const matchedContact = findContactMatch(text, contacts);
    if (matchedContact) {
      const reply =
        language === 'english'
          ? `${matchedContact.name}'s saved number is ${matchedContact.phone}${suffix}.`
          : language === 'urdu'
            ? `${matchedContact.name} کا محفوظ نمبر ${matchedContact.phone} ہے۔`
            : language === 'punjabi'
              ? `${matchedContact.name} da saved number ${matchedContact.phone} ae${suffix}.`
              : `${matchedContact.name} ka saved number ${matchedContact.phone} hai${suffix}.`;
      return {reply, actions: [], skipNetwork: true};
    }
  }

  // 5C. BATTERY LEVEL & CHARGING STATUS (100% offline!)
  if (
    /(?:battery|bettery|battry|charge\s+(?:kitna|kinna)|charging|بیٹری|बैटरी)/i.test(lower) &&
    /(?:kitni|kitna|kinni|kinna|kya|ki|status|level|percent|%|check|batao|bata|dass|dasso|hai|ae|how\s+much|کتنی|کنی|بتاؤ|कितनी|बताओ)/i.test(
      lower
    )
  ) {
    if (batteryLevel !== null) {
      const batteryPct =
        batteryLevel <= 1 ? Math.round(batteryLevel * 100) : Math.round(batteryLevel);
      const chargingLabel =
        batteryCharging === true
          ? language === 'english'
            ? ' and currently charging'
            : language === 'urdu'
              ? ' اور فون چارج ہو رہا ہے'
              : language === 'hindi'
                ? ' और फ़ोन चार्ज हो रहा है'
                : language === 'punjabi'
                  ? ' te phone hun charge ho reha ae'
                  : ' aur phone abhi charge ho raha hai'
          : '';
      const reply =
        language === 'english'
          ? `Your phone battery is at ${batteryPct}%${chargingLabel}${suffix}.`
          : language === 'urdu'
            ? `آپ کے فون کی بیٹری اس وقت ${batteryPct} فیصد ہے${chargingLabel}۔`
            : language === 'hindi'
              ? `आपके फ़ोन की बैटरी अभी ${batteryPct}% है${chargingLabel}${suffix}।`
              : language === 'punjabi'
                ? `Tuhade phone di battery is wele ${batteryPct}% ae${chargingLabel}${suffix}.`
                : `Aapke phone ki battery is waqt ${batteryPct}% hai${chargingLabel}${suffix}.`;
      return {reply, actions: [], skipNetwork: true};
    }
    const reply =
      language === 'english'
        ? `Battery percentage is restricted by this browser${suffix}. Please check the top status bar of your phone.`
        : language === 'urdu'
          ? `اس براؤزر میں بیٹری کی معلومات دستیاب نہیں ہیں${suffix}۔`
          : language === 'hindi'
            ? `इस ब्राउज़र में बैटरी प्रतिशत की जानकारी उपलब्ध नहीं है${suffix}।`
            : language === 'punjabi'
              ? `Is browser vich battery di maloomat dastiyab nahi ne${suffix}.`
              : `Is browser mein battery percentage read karne ki permission restricted hai${suffix}.`;
    return {reply, actions: [], skipNetwork: true};
  }

  // 5D. PHONE VIBRATE / SOS (100% offline!)
  if (/(?:vibrate|vibration|وائبریٹ)/i.test(lower)) {
    const pattern = /\bsos\b/i.test(lower)
      ? 'sos'
      : /(?:double|do\s+baar|twice)/i.test(lower)
        ? 'double'
        : 'short';
    const reply =
      language === 'english'
        ? `Vibrating phone now${suffix}.`
        : language === 'urdu'
          ? `جی بالکل${suffix}، فون وائبریٹ کر دیا ہے۔`
          : `Ji bilkul${suffix}, phone vibrate kar diya hai.`;
    return {
      reply,
      actions: [{type: 'vibrate_phone', params: {pattern}}],
      skipNetwork: true,
    };
  }

  // 5E. OFFLINE NOTES (Save, List/Read, Delete Last, Clear All)
  if (
    /(?:mere\s+notes|saved\s+notes|my\s+notes|notes\s+(?:parho|padho|batao|dikhao|list|show|read)|list\s+(?:my\s+)?notes|read\s+(?:my\s+)?notes|نوٹس\s+پڑھو)/i.test(
      lower
    )
  ) {
    return {
      reply:
        language === 'english'
          ? `Reading your saved notes${suffix}.`
          : `Aapke saved notes check kar raha hoon${suffix}.`,
      actions: [{type: 'save_note', params: {operation: 'list'}}],
      skipNetwork: true,
    };
  }
  if (
    /(?:(?:sab|all|saare|sare)\s+notes\s+(?:delete|clear|hatao|saaf)|clear\s+(?:all\s+)?notes|delete\s+all\s+notes)/i.test(
      lower
    )
  ) {
    return {
      reply:
        language === 'english'
          ? `Cleared all saved notes${suffix}.`
          : `Ji bilkul${suffix}, sab notes delete kar diye hain.`,
      actions: [{type: 'save_note', params: {operation: 'clear'}}],
      skipNetwork: true,
    };
  }
  if (
    /(?:(?:aakhri|last|latest)\s+note\s+(?:delete|remove|hatao)|delete\s+(?:my\s+)?(?:last|latest)\s+note)/i.test(
      lower
    )
  ) {
    return {
      reply:
        language === 'english'
          ? `Deleted your latest note${suffix}.`
          : `Ji bilkul${suffix}, aakhri note delete kar diya hai.`,
      actions: [{type: 'save_note', params: {operation: 'delete_last'}}],
      skipNetwork: true,
    };
  }

  const noteMatch = text.match(
    /^(?:note\s+(?:save\s+karo|save\s+kar\s*do|likho|likh\s*do|karo|kar\s*lo|bana\s*do|add\s+karo)|save\s+(?:a\s+)?note|take\s+(?:a\s+)?note|yeh\s+note\s+(?:kar\s*lo|likho|save\s+karo)|نوٹ\s+لکھو)\s*(?:ke|kay|ki|:|-|,)?\s*(.+)/i
  );
  if (noteMatch && noteMatch[1] && noteMatch[1].trim().length >= 2) {
    const content = noteMatch[1].trim();
    const reply =
      language === 'english'
        ? `Saved your note offline: "${content}"${suffix}.`
        : language === 'urdu'
          ? `جی بالکل${suffix}، آپ کا نوٹ محفوظ کر لیا ہے: "${content}"۔`
          : `Ji bilkul${suffix}, aapka note offline save kar liya hai: "${content}".`;
    return {
      reply,
      actions: [{type: 'save_note', params: {operation: 'save', content}}],
      skipNetwork: true,
    };
  }

  // 5F. OFFLINE TASKS / TO-DO (Add, Complete, List, Delete, Clear)
  if (
    /(?:mere\s+(?:tasks|kaam|todos?)|my\s+(?:tasks|todos?)|pending\s+tasks|tasks?\s+(?:batao|dikhao|parho|list|show|check)|list\s+(?:my\s+)?(?:tasks|todos?)|show\s+(?:my\s+)?(?:tasks|todos?)|ٹاسک\s+دکھاؤ)/i.test(
      lower
    ) &&
    !/(?:add|shamil|complete|done|delete|clear)/i.test(lower)
  ) {
    return {
      reply:
        language === 'english'
          ? `Checking your task list${suffix}.`
          : `Aapki task list check kar raha hoon${suffix}.`,
      actions: [{type: 'manage_task', params: {operation: 'list'}}],
      skipNetwork: true,
    };
  }
  if (
    /(?:(?:sab|all|saare|sare)\s+(?:tasks|todos?)\s+(?:delete|clear|hatao|saaf)|clear\s+(?:all\s+)?(?:tasks|todos?)|delete\s+all\s+(?:tasks|todos?))/i.test(
      lower
    )
  ) {
    return {
      reply:
        language === 'english'
          ? `Cleared your task list${suffix}.`
          : `Ji bilkul${suffix}, sab tasks delete kar diye hain.`,
      actions: [{type: 'manage_task', params: {operation: 'clear'}}],
      skipNetwork: true,
    };
  }
  const taskDeleteMatch = text.match(
    /^(?:(?:task|todo)\s+(?:delete|remove|hatao|cancel)\s*(?:karo|kar\s*do)?|delete\s+(?:task|todo)|remove\s+(?:task|todo))\s*(?:ke|kay|:|-|,)?\s*(.+)/i
  );
  if (taskDeleteMatch && taskDeleteMatch[1] && taskDeleteMatch[1].trim().length >= 2) {
    const title = taskDeleteMatch[1].trim();
    return {
      reply:
        language === 'english'
          ? `Removed task "${title}"${suffix}.`
          : `Ji bilkul${suffix}, "${title}" task delete kar raha hoon.`,
      actions: [{type: 'manage_task', params: {operation: 'delete', title}}],
      skipNetwork: true,
    };
  }

  const taskAddMatch = text.match(
    /^(?:(?:task|kaam|todo|to-do)\s+(?:add\s+karo|add\s+kar\s*do|likho|likh\s*do|save\s+karo)|add\s+(?:a\s+)?(?:task|todo|to-do)|ٹاسک\s+شامل\s+کرو)\s*(?:ke|kay|ki|:|-|,)?\s*(.+)/i
  );
  if (taskAddMatch && taskAddMatch[1] && taskAddMatch[1].trim().length >= 2) {
    const title = taskAddMatch[1].trim();
    const reply =
      language === 'english'
        ? `Added task "${title}" to your list${suffix}.`
        : language === 'urdu'
          ? `جی بالکل${suffix}، "${title}" آپ کی ٹاسک لسٹ میں شامل کر دیا ہے۔`
          : `Ji bilkul${suffix}, "${title}" aapki task list mein offline add kar diya hai.`;
    return {
      reply,
      actions: [{type: 'manage_task', params: {operation: 'add', title}}],
      skipNetwork: true,
    };
  }

  const taskDoneMatch = text.match(
    /^(?:(?:task|kaam)\s+(?:complete|done|mukammal)\s+(?:karo|kar\s*do|ho\s+gaya)|complete\s+(?:task\s+)?|mark\s+(?:task\s+)?done)\s*(?:ke|kay|:|-|,)?\s*(.+)/i
  );
  if (taskDoneMatch && taskDoneMatch[1] && taskDoneMatch[1].trim().length >= 2) {
    const title = taskDoneMatch[1].trim();
    const reply =
      language === 'english'
        ? `Marked task "${title}" complete${suffix}.`
        : language === 'urdu'
          ? `جی بالکل${suffix}، "${title}" مکمل نشان زد کر دیا ہے۔`
          : `Ji bilkul${suffix}, "${title}" task complete mark kar diya hai.`;
    return {
      reply,
      actions: [{type: 'manage_task', params: {operation: 'complete', title}}],
      skipNetwork: true,
    };
  }

  // 6. OPEN APPS & WEBSITES (YouTube, WhatsApp, Instagram, Facebook, TikTok, Maps, Spotify, Gmail, Google, Calculator, Chrome)
  const hasOpenIntent =
    /(?:open|launch|start|khol|chala|chalu|play|search|dikha|lagao|laga\s*do|on\s+kar|کھول|چلا|खोलो|खोल|चलाओ)/i.test(
      lower
    );
  if (hasOpenIntent) {
    for (const app of APP_PATTERNS) {
      if (app.re.test(lower)) {
        const query = extractSearchQueryForApp(text, app.label);
        // If user says "YouTube par <something> chalao/play karo", play it directly in-app!
        if (
          app.target === 'youtube' &&
          query.length >= 2 &&
          /(?:play|chalao|chala\s*do|sunao|lagao|video|song|gana|naat)/i.test(lower)
        ) {
          const reply =
            language === 'english'
              ? `Playing "${query}" directly here${suffix}.`
              : language === 'urdu'
                ? `جی بالکل${suffix}، "${query}" ابھی یہیں چلا رہا ہوں۔`
                : language === 'hindi'
                  ? `जी बिल्कुल${suffix}, "${query}" अभी यहीं चला रहा हूँ।`
                  : `Ji bilkul${suffix}, "${query}" abhi direct yahin play kar raha hoon.`;
          return {
            reply,
            actions: [{type: 'play_song', params: {query}}],
            skipNetwork: true,
          };
        }

        const reply =
          language === 'english'
            ? query
              ? `Opening ${app.label} for "${query}" now${suffix}.`
              : `Opening ${app.label} now${suffix}.`
            : language === 'urdu'
              ? query
                ? `${app.label} پر "${query}" کھول رہا ہوں۔`
                : `جی بالکل${suffix}، ابھی ${app.label} کھول رہا ہوں۔`
              : language === 'hindi'
                ? query
                  ? `${app.label} पर "${query}" खोल रहा हूँ।`
                  : `जी बिल्कुल${suffix}, अभी ${app.label} खोल रहा हूँ।`
                : query
                  ? `Ji bilkul${suffix}, ${app.label} par "${query}" abhi open kar raha hoon.`
                  : `Ji bilkul${suffix}, abhi ${app.label} direct open kar raha hoon.`;
        return {
          reply,
          actions: [
            {
              type: 'open_app_or_search',
              params: {target: app.target, query},
            },
          ],
          skipNetwork: true,
        };
      }
    }
  }

  // 7. EXPLICIT REMEMBER COMMAND ("yaad rakhna ...", "remember that ...")
  const rememberMatch = text.match(
    /^(?:jarvis\s+)?(?:yaad\s+rakh(?:na|o|lo|le|iye)|remember(?:\s+that)?|save\s+(?:in\s+)?memory|یاد\s+رکھنا)\s*(?:ke|kay|ki|:|-|,)?\s*(.+)/i
  );
  if (rememberMatch && rememberMatch[1] && rememberMatch[1].trim().length >= 3) {
    const fact = rememberMatch[1].trim();
    const reply =
      language === 'english'
        ? `Noted${suffix}. I have saved this to permanent memory: "${fact}".`
        : language === 'urdu'
          ? `جی بالکل${suffix}، میں نے ہمیشہ کے لیے محفوظ کر لیا ہے: "${fact}"۔`
          : `Ji bilkul${suffix}, maine aapki yeh baat permanent memory mein save kar li hai: "${fact}".`;
    return {
      reply,
      actions: [{type: 'remember_fact', params: {fact}}],
      skipNetwork: true,
    };
  }

  // 8. TIMER START & FULL VOICE TIMER CONTROL (Stop, Pause, Resume, Status)
  if (/(?:timer|ٹائمر|टाइमर)/i.test(lower)) {
    const timerNumCheck = /(\d+)\s*(?:minute|minutes|min|mint|second|seconds|sec|ghanta|ghante|hour|hours|منٹ|سیکنڈ)/i.test(
      lower
    );
    if (!timerNumCheck) {
      if (/(?:band|stop|cancel|delete|clear|khatam|off|بند)/i.test(lower)) {
        return {
          reply:
            language === 'english'
              ? `Stopped and cleared your timer${suffix}.`
              : `Ji bilkul${suffix}, timer stop kar diya hai.`,
          actions: [{type: 'manage_timer', params: {operation: 'stop'}}],
          skipNetwork: true,
        };
      }
      if (/(?:pause|roko|rok\s*do)/i.test(lower)) {
        return {
          reply:
            language === 'english'
              ? `Paused your timer${suffix}.`
              : `Ji bilkul${suffix}, timer pause kar diya hai.`,
          actions: [{type: 'manage_timer', params: {operation: 'pause'}}],
          skipNetwork: true,
        };
      }
      if (/(?:resume|continue|dobara|dubara|chala)/i.test(lower)) {
        return {
          reply:
            language === 'english'
              ? `Resumed your timer${suffix}.`
              : `Ji bilkul${suffix}, timer dobara start kar diya hai.`,
          actions: [{type: 'manage_timer', params: {operation: 'resume'}}],
          skipNetwork: true,
        };
      }
      if (/(?:kitna|kya|status|check|batao|left|remaining|bacha)/i.test(lower)) {
        return {
          reply:
            language === 'english'
              ? `Checking your timer status${suffix}.`
              : `Timer ka baqi waqt check kar raha hoon${suffix}.`,
          actions: [{type: 'manage_timer', params: {operation: 'status'}}],
          skipNetwork: true,
        };
      }
    }
  }

  const timerMatch = lower.match(
    /(\d+)\s*(minute|minutes|min|mint|second|seconds|sec|ghanta|ghante|hour|hours|منٹ|سیکنڈ).*?(?:timer|ٹائمر)|(?:timer|ٹائمر).*?(\d+)\s*(minute|minutes|min|mint|second|seconds|sec|hour|hours|منٹ|سیکنڈ)/i
  );
  if (timerMatch) {
    const amount = Number(timerMatch[1] || timerMatch[3] || 0);
    const unit = (timerMatch[2] || timerMatch[4] || 'min').toLowerCase();
    if (amount > 0) {
      const multiplier =
        unit.startsWith('sec') || unit === 'سیکنڈ'
          ? 1
          : unit.startsWith('hour') || unit.startsWith('ghant')
            ? 3600
            : 60;
      const durationSeconds = amount * multiplier;
      const label = `${amount} ${multiplier === 1 ? 'sec' : multiplier === 3600 ? 'hr' : 'min'} Timer`;
      const reply =
        language === 'english'
          ? `Started your ${label}${suffix}.`
          : language === 'urdu'
            ? `${label} شروع کر دیا ہے۔`
            : `Ji bilkul${suffix}, ${label} start kar diya hai.`;
      return {
        reply,
        actions: [{type: 'set_timer', params: {durationSeconds, label}}],
        skipNetwork: true,
      };
    }
  }

  // 9A. ALARM CONTROL (Stop, Snooze, Turn OFF/ON, Delete/Cancel, List — supports "alarm" & Roman Urdu typo "aram")
  const alarmMgmt = parseAlarmManagementCommand(text);
  if (alarmMgmt) {
    const timePretty = alarmMgmt.time24
      ? formatTime12h(alarmMgmt.time24)
      : '';
    const reply =
      alarmMgmt.operation === 'stop'
        ? language === 'english'
          ? `Alarm stopped${suffix}.`
          : language === 'urdu'
            ? `الارم بند کر دیا ہے${suffix}۔`
            : `Ji bilkul${suffix}, bajta hua alarm stop kar diya hai.`
        : alarmMgmt.operation === 'snooze'
          ? language === 'english'
            ? `Alarm snoozed for ${alarmMgmt.snoozeMinutes || 5} minutes${suffix}.`
            : `Ji bilkul${suffix}, alarm ${alarmMgmt.snoozeMinutes || 5} minute ke liye snooze kar diya hai.`
          : alarmMgmt.operation === 'disable'
            ? language === 'english'
              ? timePretty
                ? `Turned off the ${timePretty} alarm${suffix}.`
                : `Turned off your alarms${suffix}.`
              : timePretty
                ? `Ji bilkul${suffix}, ${timePretty} wala alarm band kar diya hai.`
                : `Ji bilkul${suffix}, aapke alarms off kar diye hain.`
            : alarmMgmt.operation === 'enable'
              ? language === 'english'
                ? timePretty
                  ? `Turned on the ${timePretty} alarm${suffix}.`
                  : `Turned on your alarms${suffix}.`
                : timePretty
                  ? `Ji bilkul${suffix}, ${timePretty} wala alarm on kar diya hai.`
                  : `Ji bilkul${suffix}, aapke alarms chalu kar diye hain.`
              : alarmMgmt.operation === 'delete'
                ? language === 'english'
                  ? timePretty
                    ? `Deleted the ${timePretty} alarm${suffix}.`
                    : `Deleted your alarms${suffix}.`
                  : timePretty
                    ? `Ji bilkul${suffix}, ${timePretty} wala alarm delete kar diya hai.`
                    : `Ji bilkul${suffix}, aapke alarms delete kar diye hain.`
                : language === 'english'
                  ? `Checking your scheduled alarms${suffix}.`
                  : `Ji bilkul${suffix}, aapke scheduled alarms dikha raha hoon.`;

    return {
      reply,
      actions: [
        {
          type: 'manage_alarm',
          params: {
            operation: alarmMgmt.operation,
            ...(alarmMgmt.time24 ? {time24: alarmMgmt.time24} : {}),
            ...(alarmMgmt.all ? {all: true} : {}),
            ...(alarmMgmt.snoozeMinutes
              ? {snoozeMinutes: alarmMgmt.snoozeMinutes}
              : {}),
          },
        },
      ],
      skipNetwork: true,
    };
  }

  // 9B. ALARM & WAKE-UP REMINDER ("subah 7 baje ka alarm/aram lagao", "saarhe 7 baje jagana", "20 minute baad alarm lagao", "wake me up at 8 am")
  if (
    /(?:\b(?:alarm|aram|alaram)\b|الارم|अलार्म|reminder|रिमाइंडर)/i.test(lower) ||
    /(?:jagana|jaga\s*(?:dena|do|de)|utha\s*(?:dena|do|de)|wake\s+me(?:\s+up)?|जगाना|जगा\s*देना|उठा\s*देना|جگانا)/i.test(
      lower
    )
  ) {
    const parsed = parseAlarmTime24(text);
    if (parsed) {
      const pretty12 = formatTime12h(parsed.time24);
      const customLabel =
        parsed.label && parsed.label.toLowerCase() !== 'alarm'
          ? parsed.label
          : '';
      const reply =
        language === 'english'
          ? customLabel
            ? `Alarm set for ${pretty12} (${customLabel})${suffix}.`
            : `Alarm set for ${pretty12}${suffix}.`
          : language === 'urdu'
            ? customLabel
              ? `${pretty12} کا ${customLabel} الارم لگا دیا ہے۔`
              : `${pretty12} کا الارم لگا دیا ہے۔`
            : language === 'hindi'
              ? customLabel
                ? `जी बिल्कुल${suffix}, ${pretty12} का ${customLabel} अलार्म सेट कर दिया है।`
                : `जी बिल्कुल${suffix}, ${pretty12} का अलार्म सेट कर दिया है।`
              : language === 'punjabi'
                ? customLabel
                  ? `Ji bilkul${suffix}, ${pretty12} da ${customLabel} alarm set kar ditta ae.`
                  : `Ji bilkul${suffix}, ${pretty12} da alarm set kar ditta ae.`
                : customLabel
                  ? `Ji bilkul${suffix}, ${pretty12} (${parsed.time24}) ka ${customLabel} alarm set kar diya hai.`
                  : `Ji bilkul${suffix}, ${pretty12} (${parsed.time24}) ka alarm set kar diya hai.`;
      return {
        reply,
        actions: [
          {
            type: 'set_alarm',
            params: {
              time24: parsed.time24,
              label: parsed.label,
              ...(parsed.relativeMinutes
                ? {relativeMinutes: parsed.relativeMinutes}
                : {}),
            },
          },
        ],
        skipNetwork: true,
      };
    }
  }

  // 10. COMPLETE TIME, GREGORIAN + ISLAMIC HIJRI DATE & WORLD CLOCK (0ms — works 100% OFFLINE + Online Time Zone API)
  const parsedTime = parseTimeQuery(text);
  if (parsedTime) {
    const snap = buildTimeSnapshot(
      new Date(),
      parsedTime.city,
      parsedTime.timeZone
    );
    const reply = formatTimeSpokenReply(
      snap,
      parsedTime,
      language,
      options.userName
    );
    return {
      reply,
      actions: [
        {
          type: 'get_time_info',
          params: {
            focus: parsedTime.focus,
            ...(parsedTime.city ? {city: parsedTime.city} : {}),
            ...(parsedTime.timeZone ? {timeZone: parsedTime.timeZone} : {}),
            ...(typeof parsedTime.dayOffset === 'number'
              ? {dayOffset: parsedTime.dayOffset}
              : {}),
            needsTimezoneLookup: Boolean(parsedTime.city && !parsedTime.timeZone),
            timeData: snap,
          },
        },
      ],
      skipNetwork: true,
    };
  }

  // 10B. COMPLETE LIVE WEATHER, AQI, RAIN, SUNRISE/SUNSET & MULTI-DAY FORECAST (Urdu, Roman Urdu, Hindi, Punjabi, English)
  const parsedWeather = parseWeatherQuery(text);
  if (parsedWeather) {
    if (options.isOffline) {
      const offlineWeatherReply =
        language === 'english'
          ? `Live weather requires an internet connection${suffix}. Reconnect to Wi-Fi or mobile data and ask again.`
          : language === 'urdu'
            ? `تازہ موسم کی معلومات کے لیے انٹرنیٹ کنکشن ضروری ہے${suffix}۔ براہِ کرم انٹرنیٹ آن کر کے دوبارہ پوچھیں۔`
            : language === 'hindi'
              ? `ताज़ा मौसम की जानकारी के लिए इंटरनेट कनेक्शन ज़रूरी है${suffix}। कृपया इंटरनेट ऑन करके दोबारा पूछें।`
              : language === 'punjabi'
                ? `Taaza mausam vekhan layi internet zaroori ae${suffix}. Please internet on karke dubara pucho.`
                : `Live mausam ki malumat ke liye internet connection zaroori hai${suffix}. Internet on kar ke dobara poochein.`;
      return {
        reply: offlineWeatherReply,
        actions: [],
        skipNetwork: true,
      };
    }
    const cityLabel = parsedWeather.city || 'aapke shehar';
    const initialReply =
      language === 'english'
        ? `Checking live weather for ${parsedWeather.city || 'your location'}${suffix}.`
        : `${cityLabel} ka live mausam check kar raha hoon${suffix}.`;
    return {
      reply: initialReply,
      actions: [
        {
          type: 'get_weather_info',
          params: {
            ...(parsedWeather.city ? {city: parsedWeather.city} : {}),
            focus: parsedWeather.focus,
            days: parsedWeather.days,
          },
        },
      ],
      skipNetwork: true,
    };
  }

  // 10C. PERSONAL DAILY BRIEFING (0ms local — time, Hijri/Gregorian date, battery, alarms, tasks & notes)
  if (
    /(?:daily\s+briefing|morning\s+briefing|my\s+briefing|aaj\s+ka\s+(?:briefing|schedule|plan|hisab)|mera\s+(?:briefing|schedule|plan)|good\s+morning(?:\s+jarvis)?|subah\s+bakhair|آج\s+کا\s+بریفنگ|صبح\s+بخیر)/i.test(
      lower
    )
  ) {
    return {
      reply:
        language === 'english'
          ? `Preparing your daily briefing${suffix}.`
          : `Aapki daily briefing tayyar kar raha hoon${suffix}.`,
      actions: [
        {
          type: 'device_system_control',
          params: {operation: 'daily_briefing'},
        },
      ],
      skipNetwork: true,
    };
  }

  // 10C-1. AI PERSONALITY & RESPONSE STYLE VOICE SWITCH
  const personalityCmd = parsePersonalityVoiceCommand(text);
  if (personalityCmd) {
    const reply =
      language === 'english'
        ? `Switched to ${personalityCmd.label}${suffix}.`
        : `Ji bilkul${suffix}, ${personalityCmd.label} activate kar diya hai.`;
    return {
      reply,
      actions: [
        {
          type: 'device_system_control',
          params: {
            operation: 'set_personality',
            ...(personalityCmd.personality
              ? {personality: personalityCmd.personality}
              : {}),
            ...(personalityCmd.responseStyle
              ? {responseStyle: personalityCmd.responseStyle}
              : {}),
            label: personalityCmd.label,
          },
        },
      ],
      skipNetwork: true,
    };
  }

  // 10C-2. SMART AUTOMATION / MORNING ROUTINE MULTI-ACTION WORKFLOW
  if (
    /(?:start\s+(?:my\s+)?morning\s+routine|morning\s+routine\s+(?:chala|start|on|shuru)|subah\s+ka\s+routine|run\s+morning\s+routine|صبح\s+کا\s+روٹین)/i.test(
      lower
    )
  ) {
    return {
      reply:
        language === 'english'
          ? `Starting your Morning Routine now${suffix}.`
          : `Aapka Morning Routine abhi start kar raha hoon${suffix}.`,
      actions: [
        {
          type: 'device_system_control',
          params: {operation: 'run_smart_automation', trigger: 'morning routine'},
        },
      ],
      skipNetwork: true,
    };
  }

  // 10C-3. SHOPPING LIST VOICE MANAGER ("shopping list mein doodh add karo", "add bread to shopping list", "shopping list batao")
  if (
    /(?:shopping\s+list|grocery\s+list|kharidari\s+list|شاپنگ\s+لسٹ)/i.test(lower)
  ) {
    const isList =
      /(?:batao|bata|dikhao|show|read|parh|kya\s+hai|list\s+kya|بتاؤ|دکھاؤ)/i.test(
        lower
      ) && !/(?:add|shamil|likh|daal|save)/i.test(lower);
    const isClear = /(?:clear|saaf|delete\s+all|khali)/i.test(lower);
    if (isClear) {
      return {
        reply:
          language === 'english'
            ? `Clearing your shopping list${suffix}.`
            : `Shopping list clear kar raha hoon${suffix}.`,
        actions: [
          {
            type: 'device_system_control',
            params: {operation: 'shopping_list', subOp: 'clear'},
          },
        ],
        skipNetwork: true,
      };
    }
    if (isList) {
      return {
        reply:
          language === 'english'
            ? `Checking your shopping list${suffix}.`
            : `Aapki shopping list check kar raha hoon${suffix}.`,
        actions: [
          {
            type: 'device_system_control',
            params: {operation: 'shopping_list', subOp: 'list'},
          },
        ],
        skipNetwork: true,
      };
    }
    const itemName = text
      .replace(
        /\b(?:jarvis|please|add|put|save|shamil|likh|likho|daal|karo|kar\s*do|to|in|into|my|meri|mera|the|shopping\s+list|grocery\s+list|kharidari\s+list|mein|main|me|par)\b/gi,
        ' '
      )
      .replace(/\s+/g, ' ')
      .trim();
    if (itemName.length >= 2) {
      return {
        reply:
          language === 'english'
            ? `Added "${itemName}" to your shopping list${suffix}.`
            : `Ji bilkul${suffix}, "${itemName}" aapki shopping list mein add kar diya hai.`,
        actions: [
          {
            type: 'device_system_control',
            params: {operation: 'shopping_list', subOp: 'add', item: itemName},
          },
        ],
        skipNetwork: true,
      };
    }
  }

  // 10C-4. DAILY WELLNESS TRACKER (Water Intake, Steps, Wellness Status)
  if (
    /(?:(?:glass|gilaas|gilaas|cup)\s+(?:pani|paani|water)|(?:pani|paani|water)\s+(?:add|log|piya|pi\s+liya|intake|kitna|status)|log\s+water|add\s+water|drank\s+water|پانی)/i.test(
      lower
    ) &&
    /(?:add|log|piya|pi\s+liya|drank|glass|gilaas|intake|kitna|kitne|status|batao|how\s+much)/i.test(
      lower
    )
  ) {
    const isStatus = /(?:kitna|kitne|status|batao|how\s+much|check)/i.test(lower) &&
      !/(?:add|log|piya|drank)/i.test(lower);
    const numMatch = lower.match(/(\d{1,2})\s*(?:glass|gilaas|cups?|glasses)/i);
    const glasses = numMatch ? Math.max(1, Math.min(8, Number(numMatch[1]))) : 1;
    return {
      reply:
        language === 'english'
          ? isStatus
            ? `Checking today's water intake${suffix}.`
            : `Logged ${glasses} glass${glasses > 1 ? 'es' : ''} of water${suffix}.`
          : isStatus
            ? `Aaj ka water intake check kar raha hoon${suffix}.`
            : `Ji bilkul${suffix}, ${glasses} glass pani aaj ke wellness tracker mein log kar diya hai.`,
      actions: [
        {
          type: 'device_system_control',
          params: {
            operation: 'wellness_log',
            kind: isStatus ? 'status' : 'water',
            amount: glasses,
          },
        },
      ],
      skipNetwork: true,
    };
  }

  if (
    /(?:steps?|qadam|kadam|walk(?:ing)?\s+(?:goal|steps?)|wellness\s+(?:status|summary|report)|health\s+summary)/i.test(
      lower
    ) &&
    /(?:add|log|chala|walked|status|batao|check|summary|report|\d{2,5})/i.test(lower)
  ) {
    const stepsMatch = lower.match(/(\d{2,5})\s*(?:steps?|qadam|kadam)/i);
    const amount = stepsMatch ? Number(stepsMatch[1]) : 0;
    return {
      reply:
        language === 'english'
          ? amount > 0
            ? `Logged ${amount} walking steps${suffix}.`
            : `Checking your daily wellness summary${suffix}.`
          : amount > 0
            ? `Ji bilkul${suffix}, ${amount} steps aaj ke wellness tracker mein add kar diye hain.`
            : `Aapka daily wellness summary check kar raha hoon${suffix}.`,
      actions: [
        {
          type: 'device_system_control',
          params: {
            operation: 'wellness_log',
            kind: amount > 0 ? 'steps' : 'status',
            amount,
          },
        },
      ],
      skipNetwork: true,
    };
  }

  // 10C-5. PERSONAL CALENDAR, APPOINTMENTS & BIRTHDAYS
  if (
    /(?:calendar|appointment|birthday|salgirah|saalgirah|meeting|upcoming\s+events?|aaj\s+ke\s+events?|سالگرہ)/i.test(
      lower
    ) &&
    /(?:add|save|schedule|set|likh|yaad|batao|dikhao|show|check|upcoming|list|kya\s+hai|open|khol)/i.test(
      lower
    )
  ) {
    const isList =
      /(?:batao|dikhao|show|check|upcoming|list|kya\s+hai|open|khol)/i.test(lower) &&
      !/(?:add|save|schedule|set|likh)/i.test(lower);
    if (isList) {
      return {
        reply:
          language === 'english'
            ? `Checking your upcoming calendar events and birthdays${suffix}.`
            : `Aapke upcoming events aur birthdays check kar raha hoon${suffix}.`,
        actions: [
          {
            type: 'device_system_control',
            params: {operation: 'calendar_event', subOp: 'list'},
          },
        ],
        skipNetwork: true,
      };
    }
    const category = /birthday|salgirah|saalgirah|سالگرہ/i.test(lower)
      ? 'birthday'
      : /meeting/i.test(lower)
        ? 'meeting'
        : /appointment/i.test(lower)
          ? 'appointment'
          : 'important';
    const dateMatch = text.match(/\b(\d{4}-\d{2}-\d{2})\b/);
    const title = text
      .replace(/\b(?:jarvis|add|save|schedule|set|karo|kar\s*do|calendar|mein|to|my|on|for)\b/gi, ' ')
      .replace(/\b\d{4}-\d{2}-\d{2}\b/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (title.length >= 2) {
      return {
        reply:
          language === 'english'
            ? `Saved "${title}" to your personal calendar${suffix}.`
            : `Ji bilkul${suffix}, "${title}" aapke calendar mein save kar diya hai.`,
        actions: [
          {
            type: 'device_system_control',
            params: {
              operation: 'calendar_event',
              subOp: 'add',
              title,
              category,
              ...(dateMatch ? {dateIso: dateMatch[1]} : {}),
            },
          },
        ],
        skipNetwork: true,
      };
    }
  }

  // 10C-6. REAL-TIME CURRENCY CONVERTER ("100 dollar in pkr", "500 aed to pkr", "1000 riyal kitne rupay")
  const currencyMatch = lower.match(
    /(\d+(?:\.\d+)?)\s*(usd|dollars?|dollar|\$|eur|euros?|gbp|pounds?|pkr|rupees?|rupay|inr|aed|dirhams?|sar|riyals?|cad|aud|cny|jpy|try|lira|qar|kwd)\s*(?:to|in|into|kitne|kitna|mein|=|ka|ke)\s*(usd|dollars?|dollar|eur|euros?|gbp|pounds?|pkr|rupees?|rupay|inr|aed|dirhams?|sar|riyals?|cad|aud|cny|jpy|try|lira|qar|kwd)/i
  );
  if (currencyMatch) {
    const mapCur = (raw: string): string => {
      const c = raw.toLowerCase();
      if (c.startsWith('dollar') || c === '$' || c === 'usd') return 'USD';
      if (c.startsWith('euro') || c === 'eur') return 'EUR';
      if (c.startsWith('pound') || c === 'gbp') return 'GBP';
      if (c.startsWith('rupee') || c === 'rupay' || c === 'pkr') return 'PKR';
      if (c === 'inr') return 'INR';
      if (c.startsWith('dirham') || c === 'aed') return 'AED';
      if (c.startsWith('riyal') || c === 'sar') return 'SAR';
      if (c === 'lira' || c === 'try') return 'TRY';
      return c.toUpperCase();
    };
    const amount = Number(currencyMatch[1]);
    const from = mapCur(currencyMatch[2]);
    const to = mapCur(currencyMatch[3]);
    if (Number.isFinite(amount) && amount > 0 && from !== to) {
      return {
        reply:
          language === 'english'
            ? `Converting ${amount} ${from} to ${to} using live exchange rates${suffix}.`
            : `${amount} ${from} ko live rate se ${to} mein convert kar raha hoon${suffix}.`,
        actions: [
          {
            type: 'device_system_control',
            params: {operation: 'currency_convert', amount, from, to},
          },
        ],
        skipNetwork: true,
      };
    }
  }

  // 10C-7. INSTANT WIKIPEDIA RESEARCH + SOURCE CITATION ("wikipedia search Albert Einstein", "wiki par quantum computing")
  const wikiMatch = text.match(
    /(?:wikipedia|wiki)\s+(?:search|par|pe|mein|about|for|batao|summary)?\s*[:,-]?\s*(.+)/i
  );
  if (wikiMatch && wikiMatch[1] && wikiMatch[1].trim().length >= 2) {
    const query = wikiMatch[1]
      .replace(/\b(?:batao|bata\s*do|search\s+karo|karo|please)\b/gi, '')
      .trim();
    if (query.length >= 2) {
      return {
        reply:
          language === 'english'
            ? `Searching Wikipedia for "${query}"${suffix}.`
            : `"${query}" ke liye Wikipedia research kar raha hoon${suffix}.`,
        actions: [
          {
            type: 'device_system_control',
            params: {operation: 'wiki_lookup', query},
          },
        ],
        skipNetwork: true,
      };
    }
  }

  // 10C-8. DEVICE UTILITIES (Storage/Device Info, Clipboard, Share, Location, Chat Summary, Diagnostics, Quiet Hours, App Lock)
  if (
    /(?:storage|device\s+info|phone\s+info|system\s+info|ram\s+info|memory\s+kitni|اسٹوریج)/i.test(
      lower
    ) &&
    /(?:check|batao|dikhao|show|kitni|kitna|status|info)/i.test(lower)
  ) {
    return {
      reply:
        language === 'english'
          ? `Checking device and storage information${suffix}.`
          : `Device aur storage info check kar raha hoon${suffix}.`,
      actions: [
        {type: 'device_system_control', params: {operation: 'device_info'}},
      ],
      skipNetwork: true,
    };
  }

  if (
    /(?:clipboard|last\s+reply\s+copy|jawab\s+copy|copy\s+last\s+reply)/i.test(lower)
  ) {
    const mode = /(?:read|parh|batao|kya\s+hai|paste)/i.test(lower)
      ? 'read'
      : 'copy_last';
    return {
      reply:
        language === 'english'
          ? mode === 'read'
            ? `Reading your clipboard${suffix}.`
            : `Copying my last reply to your clipboard${suffix}.`
          : mode === 'read'
            ? `Clipboard check kar raha hoon${suffix}.`
            : `Aakhri jawab clipboard par copy kar raha hoon${suffix}.`,
      actions: [
        {type: 'device_system_control', params: {operation: 'clipboard', mode}},
      ],
      skipNetwork: true,
    };
  }

  if (
    /(?:share\s+(?:this|last\s+reply|reply|answer)|(?:jawab|reply)\s+share\s+karo)/i.test(
      lower
    )
  ) {
    return {
      reply:
        language === 'english'
          ? `Opening the share sheet${suffix}.`
          : `Share options open kar raha hoon${suffix}.`,
      actions: [
        {type: 'device_system_control', params: {operation: 'share_content'}},
      ],
      skipNetwork: true,
    };
  }

  if (
    /(?:(?:meri|my|current)\s+location|where\s+am\s+i|main\s+kahan\s+hoon|میری\s+لوکیشن)/i.test(
      lower
    )
  ) {
    return {
      reply:
        language === 'english'
          ? `Checking your current location with permission${suffix}.`
          : `Aapki current location permission ke sath check kar raha hoon${suffix}.`,
      actions: [
        {type: 'device_system_control', params: {operation: 'get_location'}},
      ],
      skipNetwork: true,
    };
  }

  if (
    /(?:summarize\s+(?:this\s+)?(?:chat|conversation)|(?:chat|baat|conversation)\s+(?:ka\s+)?summary|summary\s+banao)/i.test(
      lower
    )
  ) {
    return {
      reply:
        language === 'english'
          ? `Summarizing our conversation${suffix}.`
          : `Hamari guftagu ka mukhtasar summary bana raha hoon${suffix}.`,
      actions: [
        {type: 'device_system_control', params: {operation: 'summarize_chat'}},
      ],
      skipNetwork: true,
    };
  }

  if (
    /(?:system\s+(?:check|diagnostic|diagnostics|health|test)|diagnostics?\s+(?:chala|run|open|khol)|self\s*check)/i.test(
      lower
    )
  ) {
    return {
      reply:
        language === 'english'
          ? `Opening Jarvis System Diagnostics and Security Hub${suffix}.`
          : `Jarvis System Diagnostics aur Security panel khol diya hai${suffix}.`,
      actions: [
        {type: 'device_system_control', params: {operation: 'open_diagnostics'}},
      ],
      skipNetwork: true,
    };
  }

  if (/(?:quiet\s+hours?|do\s+not\s+disturb|dnd\s+mode|خاموش\s+وقت)/i.test(lower)) {
    const enabled = !/(?:off|disable|band|khatam)/i.test(lower);
    return {
      reply:
        language === 'english'
          ? `${enabled ? 'Enabled' : 'Disabled'} Quiet Hours${suffix}.`
          : `Quiet Hours ${enabled ? 'ON' : 'OFF'} kar diya hai${suffix}.`,
      actions: [
        {
          type: 'device_system_control',
          params: {operation: 'quiet_hours', enabled},
        },
      ],
      skipNetwork: true,
    };
  }

  if (
    /(?:lock\s+(?:app|jarvis|screen)|(?:app|jarvis)\s+lock\s+karo|ایپ\s+لاک)/i.test(
      lower
    ) &&
    !/(?:voice\s*lock|wake\s*lock)/i.test(lower)
  ) {
    return {
      reply:
        language === 'english'
          ? `Checking App PIN Lock${suffix}.`
          : `App PIN Lock activate kar raha hoon${suffix}.`,
      actions: [{type: 'device_system_control', params: {operation: 'lock_app'}}],
      skipNetwork: true,
    };
  }

  // 10D. VOICE-CONTROLLED OWNER VOICE SECURITY ("voice lock on/off/strict/balanced")
  if (
    /(?:voice\s*lock|owner\s*(?:voice\s*)?lock|voice\s*security|awaz\s*lock|sirf\s+meri\s+awaz\s+lock)/i.test(
      lower
    ) &&
    /(?:on|off|enable|disable|band|chalu|strict|high|max|balanced|relaxed|karo|kar\s*do|set)/i.test(
      lower
    )
  ) {
    const mode = /strict|high|max|zyada\s+strict|sakht/i.test(lower)
      ? 'strict'
      : /balanced|normal|medium/i.test(lower)
        ? 'balanced'
        : /off|disable|band|hata/i.test(lower)
          ? 'disable'
          : 'enable';
    return {
      reply:
        language === 'english'
          ? `Updating Owner Voice Lock settings${suffix}.`
          : `Owner Voice Lock update kar raha hoon${suffix}.`,
      actions: [
        {
          type: 'device_system_control',
          params: {operation: 'owner_voice_lock', mode},
        },
      ],
      skipNetwork: true,
    };
  }

  // 10E. QUICK PERSONAL UTILITIES (0ms offline — Coin Flip, Dice Roll, Random Number)
  if (
    /(?:flip\s+(?:a\s+)?coin|coin\s+(?:flip|toss)|toss\s+(?:karo|kar\s*do|a\s+coin)|sikka\s+uchal)/i.test(
      lower
    )
  ) {
    const heads = Math.random() < 0.5;
    const outcome = heads ? 'Heads' : 'Tails';
    const reply =
      language === 'english'
        ? `It landed on ${outcome}${suffix}.`
        : language === 'urdu'
          ? `سکہ اچھالا گیا — نتیجہ ${heads ? 'ہیڈز (Heads)' : 'ٹیلز (Tails)'} آیا ہے۔`
          : `Sikka uchhala — ${outcome} aaya hai${suffix}.`;
    return {
      reply,
      actions: [
        {
          type: 'show_calculation',
          params: {expression: 'Coin Flip', result: outcome},
        },
      ],
      skipNetwork: true,
    };
  }

  if (
    /(?:roll\s+(?:a\s+)?dice|dice\s+roll|ludo\s+dice|pasa\s+(?:phenko|chalao|roll))/i.test(
      lower
    )
  ) {
    const rolled = Math.floor(Math.random() * 6) + 1;
    const reply =
      language === 'english'
        ? `You rolled a ${rolled}${suffix}.`
        : language === 'urdu'
          ? `ڈائس کا نمبر ${rolled} آیا ہے۔`
          : `Dice par ${rolled} aaya hai${suffix}.`;
    return {
      reply,
      actions: [
        {
          type: 'show_calculation',
          params: {expression: 'Dice Roll (1–6)', result: String(rolled)},
        },
      ],
      skipNetwork: true,
    };
  }

  const randMatch = lower.match(
    /(?:random\s+number|koi\s+(?:bhi\s+)?number\s+(?:batao|chuno)|pick\s+a\s+number)(?:\s+(?:between|from))?\s*(\d{1,6})?\s*(?:to|se|and|aur|-)\s*(\d{1,6})?/i
  );
  if (randMatch) {
    const a = randMatch[1] ? Number(randMatch[1]) : 1;
    const b = randMatch[2] ? Number(randMatch[2]) : 100;
    const min = Math.min(a, b);
    const max = Math.max(a, b);
    const picked = Math.floor(Math.random() * (max - min + 1)) + min;
    const reply =
      language === 'english'
        ? `Your random number between ${min} and ${max} is ${picked}${suffix}.`
        : `${min} se ${max} ke beech random number ${picked} aaya hai${suffix}.`;
    return {
      reply,
      actions: [
        {
          type: 'show_calculation',
          params: {expression: `Random (${min}–${max})`, result: String(picked)},
        },
      ],
      skipNetwork: true,
    };
  }

  // 11. UNIT CONVERTER & SPOKEN MATH / PERCENTAGES (0ms offline — "2500 ka 15 percent", "10 km in miles", "37 c to f")
  if (!/\b(?:call|phone|sms|alarm|aram|alaram|timer|class|whatsapp)\b/i.test(lower)) {
    const unitConv = evaluateUnitConversion(text);
    if (unitConv) {
      const reply =
        language === 'english'
          ? `${unitConv.expression} equals ${unitConv.result}${suffix}.`
          : language === 'urdu'
            ? `${unitConv.expression} تقریباً ${unitConv.result} کے برابر ہے${suffix}۔`
            : `${unitConv.expression} barabar hai ${unitConv.result} ke${suffix}.`;
      return {
        reply,
        actions: [
          {
            type: 'show_calculation',
            params: {expression: unitConv.expression, result: unitConv.result},
          },
        ],
        skipNetwork: true,
      };
    }

    const math = evaluateSpokenMath(text) || parseSimpleMath(text);
    if (math && text.length < 110) {
      const reply =
        language === 'english'
          ? `${math.expression} equals ${math.result}${suffix}.`
          : language === 'urdu'
            ? `${math.expression} کا جواب ${math.result} ہے۔`
            : language === 'hindi'
              ? `${math.expression} का जवाब ${math.result} है${suffix}।`
              : language === 'punjabi'
                ? `${math.expression} da jawab ${math.result} banda ae${suffix}.`
                : `${math.expression} ka result ${math.result} hai${suffix}.`;
      return {
        reply,
        actions: [
          {
            type: 'show_calculation',
            params: {expression: math.expression, result: math.result},
          },
        ],
        skipNetwork: true,
      };
    }
  }

  // 11B. ZERO-TAP HANDS-FREE VOICE UI NAVIGATION (0ms — never need to tap tabs or close buttons!)
  if (
    /^(?:(?:go\s+back|back|back\s+jao|wapas\s+jao|home(?:\s+screen)?(?:\s+(?:par|pe))?\s*(?:jao|kholo|chalo|dikhao)?|go\s+home|main\s+screen(?:\s+(?:par|pe)\s+jao)?|drawer\s+band\s+karo|panel\s+band\s+karo|close(?:\s+(?:panel|drawer|menu|tab))?(?:\s+(?:karo|kar\s+do))?|band\s+kar\s+do|band\s+karo)[\s!?.]*)$/i.test(
      lower
    )
  ) {
    const reply =
      language === 'english'
        ? `Back on the home screen${suffix}.`
        : language === 'urdu'
          ? `ہوم اسکرین پر واپس آ گیا ہوں${suffix}۔`
          : language === 'punjabi'
            ? `Home screen te wapas aa gaya haan${suffix}.`
            : `Home screen par wapas aa gaya hoon${suffix}.`;
    return {
      reply,
      actions: [{type: 'navigate_app_section', params: {section: 'home'}}],
      skipNetwork: true,
    };
  }

  if (
    /^(?:(?:please|plz|jarvis)\s+)?(?:(?:app|jarvis|is\s+app|yeh\s+app|ye\s+app|phone\s+mein)\s+(?:download|install)(?:\s+karo|\s+kar\s+do|\s+karna\s+hai|\s+karna)?|(?:download|install)\s+(?:the\s+)?(?:jarvis\s+)?app|(?:download|install)\s+jarvis)[\s!?.]*$/i.test(
      lower
    )
  ) {
    const reply =
      language === 'english'
        ? `Opening the one-tap J.A.R.V.I.S. app download option${suffix}.`
        : language === 'urdu'
          ? `جی بالکل${suffix}، جاروس ایپ ڈاؤن لوڈ اور انسٹال کرنے کا آپشن کھول رہا ہوں۔`
          : language === 'punjabi'
            ? `Ji bilkul${suffix}, Jarvis app download te install karan da option khol reha haan.`
            : `Ji bilkul${suffix}, Jarvis app download aur install karne ka option khol raha hoon.`;
    return {
      reply,
      actions: [{type: 'navigate_app_section', params: {section: 'install'}}],
      skipNetwork: true,
    };
  }

  const navSectionMatch = lower.match(
    /^(?:(?:open|show|kholo|khol\s+do|dikhao|chalo|jao)\s+)?(?:my\s+|meri\s+|mera\s+|jarvis\s+)?(memory(?:\s+vault)?|memories|yaadein|tools?|settings\s+panel|menu|alarms?\s+panel|tasks?\s+panel|notes?\s+panel|contacts?|phonebook|cloud(?:\s+backup)?|backup|media(?:\s+library)?|android\s+bridge|homescreen\s+wake|apk\s+bridge|life(?:\s+planner)?|wellness|automations?|studio|productivity|writer|system|diagnostics?|security|plugins?)(?:\s+(?:kholo|khol\s+do|open(?:\s+karo)?|dikhao|show(?:\s+karo)?|mein\s+jao|par\s+jao))?[\s!?.]*$/i
  );
  if (navSectionMatch && !/\b(?:yaad\s+rakh|remember\s+that|save\s+note|note\s+likho)\b/i.test(lower)) {
    const rawTarget = navSectionMatch[1].toLowerCase();
    let section:
      | 'memory'
      | 'tools'
      | 'contacts'
      | 'cloud'
      | 'media'
      | 'bridge'
      | 'life'
      | 'studio'
      | 'system' = 'tools';
    let label = 'Settings';
    if (/memory|memories|yaadein/.test(rawTarget)) {
      section = 'memory';
      label = 'Memory Vault';
    } else if (/contact|phonebook/.test(rawTarget)) {
      section = 'contacts';
      label = 'Contacts';
    } else if (/cloud|backup/.test(rawTarget)) {
      section = 'cloud';
      label = 'Cloud & Backup';
    } else if (/media/.test(rawTarget)) {
      section = 'media';
      label = 'Media Library';
    } else if (/bridge|homescreen|apk/.test(rawTarget)) {
      section = 'bridge';
      label = 'Android Bridge';
    } else if (/life|wellness|automation/.test(rawTarget)) {
      section = 'life';
      label = 'Life & Wellness';
    } else if (/studio|productivity|writer/.test(rawTarget)) {
      section = 'studio';
      label = 'AI Productivity Studio';
    } else if (/system|diagnostic|security|plugin/.test(rawTarget)) {
      section = 'system';
      label = 'System & Security';
    } else {
      section = 'tools';
      label = 'Settings';
    }
    const reply =
      language === 'english'
        ? `Opening ${label}${suffix}.`
        : language === 'urdu'
          ? `${label} کھول دیا ہے${suffix}۔`
          : language === 'punjabi'
            ? `${label} khol ditta ae${suffix}.`
            : `${label} khol diya hai${suffix}.`;
    return {
      reply,
      actions: [{type: 'navigate_app_section', params: {section}}],
      skipNetwork: true,
    };
  }

  // 12. INSTANT PROFESSIONAL GREETINGS (0ms — Urdu, Roman Urdu, Punjabi, English)
  if (
    /^(?:assalam\s*o\s*alaikum|salam|salaam|aoa|sat\s*sri\s*akal|namaste|namaskar|hello|hi|hey|kaise\s+ho|kaise\s+hain(?:\s+aap)?|kya\s+haal\s+(?:hai|hain)|ki\s+haal(?:\s+chaal)?(?:\s+(?:ae|hai|ne))?|kiddan|how\s+are\s+you|السلام\s+علیکم|کی\s+حال\s+اے)(?:[\s,]+(?:jarvis|veere|paaji|kaise\s+ho|kaise\s+hain(?:\s+aap)?|kya\s+haal\s+(?:hai|hain)|ki\s+haal(?:\s+ae)?|how\s+are\s+you))*[\s!?.]*$/i.test(
      lower
    )
  ) {
    const isSalam = /salam|salaam|aoa|السلام/i.test(lower);
    const isNamaste = /namaste|namaskar/i.test(lower);
    const isSatSriAkal = /sat\s*sri\s*akal/i.test(lower);
    const reply = isSalam
      ? language === 'urdu'
        ? `وعلیکم السلام${suffix}، میں بالکل ٹھیک ہوں۔ فرمائیے، آج آپ کی کیا مدد کر سکتا ہوں؟`
        : language === 'punjabi'
          ? `Walaikum Assalam${suffix}, main bilkul theek haan. Dasso ji, ajj tuhadi ki khidmat karaan?`
          : `Walaikum Assalam${suffix}, main bilkul theek hoon. Farmaiye, aaj main aapki kya madad kar sakta hoon?`
      : isSatSriAkal
        ? `Sat Sri Akal${suffix}, main bilkul theek haan. Dasso ji, ajj ki seva karaan?`
        : isNamaste
          ? `Namaste${suffix}, main bilkul theek hoon. Batayein, aaj main aapke liye kya assist kar sakta hoon?`
          : language === 'english'
            ? `Hello${suffix}, I'm ready to assist. How can I help you today?`
            : language === 'urdu'
              ? `سلام${suffix}، میں حاضر ہوں۔ بتائیے آج آپ کی کیا مدد کروں؟`
              : language === 'punjabi'
                ? `Ji hazir haan${suffix}! Bilkul theek thak haan — dasso ajj ki kamm karna ae?`
                : `Hello${suffix}, main bilkul ready hoon. Farmaiye, aaj aapke liye kya kaam karna hai?`;
    return {reply, actions: [], skipNetwork: true};
  }

  return null;
}

/**
 * Clean, helpful offline response when the user has no internet connection and asks
 * something that requires cloud AI/web search, clearly reminding them what works offline right now.
 */
export function buildOfflineFallbackReply(
  language: LanguageMode,
  userName = ''
): string {
  const cleanUser =
    userName && userName.trim().toLowerCase() !== 'dost'
      ? ` ${userName.trim()}`
      : '';
  if (language === 'english') {
    return `You are currently offline${cleanUser}. Online search needs internet, but I can still make calls, send SMS, toggle flashlight, control display, open camera, set alarms or timers, check battery, save notes and tasks, play phone MP3s, and answer saved memories offline.`;
  }
  if (language === 'urdu') {
    return `اس وقت انٹرنیٹ بند ہے${cleanUser}۔ آن لائن سرچ کے لیے نیٹ ضروری ہے، لیکن میں آف لائن بھی کال ملانے، ایس ایم ایس، فلیش لائٹ، ڈسپلے کنٹرول، کیمرہ، الارم، ٹائمر، بیٹری، نوٹس، ٹاسک اور فون کے گانے چلانے کے لیے حاضر ہوں۔`;
  }
  if (language === 'hindi') {
    return `अभी इंटरनेट बंद है${cleanUser}। ऑनलाइन सर्च के लिए इंटरनेट ज़रूरी है, लेकिन मैं ऑफलाइन भी कॉल, एसएमएस, फ्लैशलाइट, डिस्प्ले कंट्रोल, कैमरा, अलार्म, टाइमर, बैटरी, नोट्स, कैलकुलेटर और आपके फोन के गाने चला सकता हूँ।`;
  }
  if (language === 'punjabi') {
    return `Is wele internet band ae${cleanUser}. Online search layi net zaroori ae, par main offline vi call launa, SMS, batti baalna/bujhana, display control, camera, alarm, timer, battery check, notes, tasks te phone de MP3 gaane chala sakda haan.`;
  }
  return `Is waqt internet offline hai${cleanUser}. Online search ke liye net zaroori hai, lekin main abhi offline bhi call milana, SMS, flashlight on/off, display control, camera, alarm, timer, battery check, notes, tasks, calculator aur aapke phone ke MP3 ya gallery chala sakta hoon.`;
}

