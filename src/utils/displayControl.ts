import {AssistantAction, LanguageMode} from '../types';

export type DisplayFontScale = 'small' | 'normal' | 'large' | 'xlarge';

export interface DisplaySettings {
  brightness: number; // 20..100
  eyeComfort: boolean; // warm blue-light filter
  fontScale: DisplayFontScale;
  keepAwake: boolean; // Screen Wake Lock
}

export const DEFAULT_DISPLAY_SETTINGS: DisplaySettings = {
  brightness: 100,
  eyeComfort: false,
  fontScale: 'normal',
  keepAwake: false,
};

export type DisplayOperation =
  | 'brightness_set'
  | 'brightness_up'
  | 'brightness_down'
  | 'eye_comfort_on'
  | 'eye_comfort_off'
  | 'fullscreen_on'
  | 'fullscreen_off'
  | 'keep_awake_on'
  | 'keep_awake_off'
  | 'font_up'
  | 'font_down'
  | 'font_reset'
  | 'scroll_down'
  | 'scroll_up'
  | 'scroll_top'
  | 'reset_all';

const FONT_SCALE_ORDER: DisplayFontScale[] = [
  'small',
  'normal',
  'large',
  'xlarge',
];

export function fontScaleToPercent(scale: DisplayFontScale): number {
  switch (scale) {
    case 'small':
      return 90;
    case 'large':
      return 112;
    case 'xlarge':
      return 124;
    default:
      return 100;
  }
}

export function clampBrightness(value: number): number {
  if (!Number.isFinite(value)) return 100;
  return Math.max(20, Math.min(100, Math.round(value)));
}

/**
 * Pure reducer that applies a voice or UI display control command to DisplaySettings.
 */
export function applyDisplayOperation(
  current: DisplaySettings,
  operation: DisplayOperation,
  value?: number
): DisplaySettings {
  switch (operation) {
    case 'brightness_set':
      return {
        ...current,
        brightness: clampBrightness(typeof value === 'number' ? value : 70),
      };
    case 'brightness_up':
      return {
        ...current,
        brightness: clampBrightness(current.brightness + 20),
      };
    case 'brightness_down':
      return {
        ...current,
        brightness: clampBrightness(current.brightness - 20),
      };
    case 'eye_comfort_on':
      return {...current, eyeComfort: true};
    case 'eye_comfort_off':
      return {...current, eyeComfort: false};
    case 'keep_awake_on':
      return {...current, keepAwake: true};
    case 'keep_awake_off':
      return {...current, keepAwake: false};
    case 'font_up': {
      const idx = FONT_SCALE_ORDER.indexOf(current.fontScale);
      const next = FONT_SCALE_ORDER[Math.min(FONT_SCALE_ORDER.length - 1, idx + 1)];
      return {...current, fontScale: next};
    }
    case 'font_down': {
      const idx = FONT_SCALE_ORDER.indexOf(current.fontScale);
      const next = FONT_SCALE_ORDER[Math.max(0, idx - 1)];
      return {...current, fontScale: next};
    }
    case 'font_reset':
      return {...current, fontScale: 'normal'};
    case 'reset_all':
      return {...DEFAULT_DISPLAY_SETTINGS};
    default:
      return current;
  }
}

export interface ParsedDisplayCommand {
  reply: string;
  actions: AssistantAction[];
}

/**
 * Parses natural Pakistani Roman Urdu, Urdu script, and English voice commands
 * for display control (brightness, eye comfort/night light, full screen, keep awake,
 * font zoom, screen sleep/wake, dark/light display, scroll, reset).
 */
export function parseDisplayVoiceCommand(
  text: string,
  language: LanguageMode,
  userName = ''
): ParsedDisplayCommand | null {
  const lower = text.trim().toLowerCase();
  if (!lower) return null;

  const cleanUser =
    userName && userName.trim().toLowerCase() !== 'dost'
      ? userName.trim()
      : '';
  const suffix = cleanUser ? ` ${cleanUser}` : '';

  // 1. DISPLAY RESET ("display reset karo", "screen normal kar do")
  if (
    /(?:display|screen|brightness|font|text|zoom|ڈسپلے|اسکرین)/i.test(lower) &&
    /(?:reset|default|normal\s+kar|pehle\s+jaisa|pehle\s+warga|restore|ری\s*سیٹ)/i.test(lower)
  ) {
    return {
      reply:
        language === 'english'
          ? `Reset display brightness, filter, and text size to normal${suffix}.`
          : language === 'urdu'
            ? `جی بالکل${suffix}، ڈسپلے کی تمام سیٹنگز نارمل کر دی ہیں۔`
            : language === 'punjabi'
              ? `Ji bilkul${suffix}, display di brightness, filter te text size wapas normal kar ditta ae.`
              : `Ji bilkul${suffix}, display ki brightness, filter aur text size wapas normal kar diya hai.`,
      actions: [{type: 'control_display', params: {operation: 'reset_all'}}],
    };
  }

  // 2. BRIGHTNESS CONTROL ("brightness 50% kar do", "roshni ghatt kar", "roshni wadha de", "screen dim karo")
  const hasBrightnessWord =
    /(?:brightness|bright|dim|roshni|chanan|chamak|برائٹنس|روشنی)/i.test(lower);
  const hasDisplayLightWord =
    /(?:display|screen|ڈسپلے|اسکرین)/i.test(lower) &&
    /(?:light|roshni|tez|kam|ghatt|ghat|zyada|wadda|wadha|barha|ghata|full|low|medium|half|dim|bright)/i.test(
      lower
    ) &&
    !/(?:full\s*screen|fullscreen|poori\s*screen|puri\s*screen)/i.test(lower);

  if (
    (hasBrightnessWord || hasDisplayLightWord) &&
    !/(?:flashlight|torch|flash\s*light|فلیش\s*لائٹ)/i.test(lower) &&
    !/(?:light\s*mode|dark\s*mode|light\s*theme|dark\s*theme)/i.test(lower)
  ) {
    const pctMatch = lower.match(/\b(\d{1,3})\s*(?:%|percent|fisad|فیصد)?\b/);
    if (pctMatch) {
      const pct = clampBrightness(Number(pctMatch[1]));
      return {
        reply:
          language === 'english'
            ? `Set display brightness to ${pct}%${suffix}.`
            : language === 'urdu'
              ? `جی بالکل${suffix}، ڈسپلے برائٹنس ${pct} فیصد کر دی ہے۔`
              : language === 'punjabi'
                ? `Ji bilkul${suffix}, display di brightness ${pct}% kar ditti ae.`
                : `Ji bilkul${suffix}, display brightness ${pct}% kar di hai.`,
        actions: [
          {
            type: 'control_display',
            params: {operation: 'brightness_set', value: pct},
          },
        ],
      };
    }

    if (/(?:full|max|maximum|100|poori|puri|sab\s+(?:se|ton)\s+(?:zyada|wadh))/i.test(lower)) {
      return {
        reply:
          language === 'english'
            ? `Display brightness set to 100%${suffix}.`
            : language === 'urdu'
              ? `جی بالکل${suffix}، ڈسپلے برائٹنس فل کر دی ہے۔`
              : language === 'punjabi'
                ? `Ji bilkul${suffix}, display di roshni full 100% kar ditti ae.`
                : `Ji bilkul${suffix}, display brightness full 100% kar di hai.`,
        actions: [
          {
            type: 'control_display',
            params: {operation: 'brightness_set', value: 100},
          },
        ],
      };
    }

    if (/(?:half|aadhi|adhi|medium|darmiyani|vichkar)/i.test(lower)) {
      return {
        reply:
          language === 'english'
            ? `Display brightness set to 55%${suffix}.`
            : language === 'urdu'
              ? `جی بالکل${suffix}، ڈسپلے برائٹنس درمیانی کر دی ہے۔`
              : language === 'punjabi'
                ? `Ji bilkul${suffix}, display di roshni medium 55% kar ditti ae.`
                : `Ji bilkul${suffix}, display brightness medium 55% kar di hai.`,
        actions: [
          {
            type: 'control_display',
            params: {operation: 'brightness_set', value: 55},
          },
        ],
      };
    }

    if (/(?:min|minimum|sab\s+(?:se|ton)\s+(?:kam|ghatt?)|bohat\s+(?:kam|ghatt?)|very\s+low)/i.test(lower)) {
      return {
        reply:
          language === 'english'
            ? `Lowered display brightness to minimum${suffix}.`
            : language === 'urdu'
              ? `جی بالکل${suffix}، ڈسپلے برائٹنس کم ترین کر دی ہے۔`
              : language === 'punjabi'
                ? `Ji bilkul${suffix}, display di roshni sab ton ghatt 25% kar ditti ae.`
                : `Ji bilkul${suffix}, display brightness sab se kam 25% kar di hai.`,
        actions: [
          {
            type: 'control_display',
            params: {operation: 'brightness_set', value: 25},
          },
        ],
      };
    }

    if (/(?:kam|ghatt|ghat|thodi|down|low|dim|halki|ghata|decrease|less|کم|گھٹ)/i.test(lower)) {
      return {
        reply:
          language === 'english'
            ? `Lowered display brightness${suffix}.`
            : language === 'urdu'
              ? `جی بالکل${suffix}، ڈسپلے برائٹنس کم کر دی ہے۔`
              : language === 'punjabi'
                ? `Ji bilkul${suffix}, display di roshni ghatt kar ditti ae.`
                : `Ji bilkul${suffix}, display ki brightness kam kar di hai.`,
        actions: [
          {type: 'control_display', params: {operation: 'brightness_down'}},
        ],
      };
    }

    if (/(?:barha|wadha|wadh|vadh|zyada|up|high|tez|increase|bright|more|بڑھا|تیز|ودھا)/i.test(lower)) {
      return {
        reply:
          language === 'english'
            ? `Increased display brightness${suffix}.`
            : language === 'urdu'
              ? `جی بالکل${suffix}، ڈسپلے برائٹنس بڑھا دی ہے۔`
              : language === 'punjabi'
                ? `Ji bilkul${suffix}, display di roshni wadha ditti ae.`
                : `Ji bilkul${suffix}, display ki brightness barha di hai.`,
        actions: [
          {type: 'control_display', params: {operation: 'brightness_up'}},
        ],
      };
    }
  }

  // 3. EYE COMFORT / BLUE LIGHT / NIGHT LIGHT / READING MODE
  if (
    /(?:eye\s*comfort|eye\s*care|blue\s*light|night\s*light|night\s*shield|warm\s*(?:display|screen|mode|filter)|reading\s*mode|aankhon\s*ka\s*filter|نائٹ\s*لائٹ)/i.test(
      lower
    )
  ) {
    const turnOff = /(?:off|band|close|disable|hata|khatam|بند)/i.test(lower);
    return {
      reply:
        language === 'english'
          ? turnOff
            ? `Eye Comfort filter turned off${suffix}.`
            : `Eye Comfort warm filter turned on${suffix}.`
          : language === 'urdu'
            ? turnOff
              ? `جی بالکل${suffix}، آئی کمفرٹ فلٹر بند کر دیا ہے۔`
              : `جی بالکل${suffix}، آئی کمفرٹ فلٹر آن کر دیا ہے۔`
            : turnOff
              ? `Ji bilkul${suffix}, Eye Comfort warm filter band kar diya hai.`
              : `Ji bilkul${suffix}, Eye Comfort warm filter on kar diya hai.`,
      actions: [
        {
          type: 'control_display',
          params: {operation: turnOff ? 'eye_comfort_off' : 'eye_comfort_on'},
        },
      ],
    };
  }

  // 4. FULL SCREEN ON / OFF
  if (
    /(?:full\s*screen|fullscreen|poori\s*screen|puri\s*screen|فل\s*اسکرین)/i.test(
      lower
    )
  ) {
    const exitFs = /(?:off|band|exit|close|bahar|normal|chota|choti|بند)/i.test(
      lower
    );
    return {
      reply:
        language === 'english'
          ? exitFs
            ? `Exited full screen mode${suffix}.`
            : `Switched display to full screen${suffix}.`
          : language === 'urdu'
            ? exitFs
              ? `جی بالکل${suffix}، فل اسکرین بند کر دی ہے۔`
              : `جی بالکل${suffix}، ڈسپلے فل اسکرین کر دیا ہے۔`
            : exitFs
              ? `Ji bilkul${suffix}, full screen band kar diya hai.`
              : `Ji bilkul${suffix}, display ko full screen kar diya hai.`,
      actions: [
        {
          type: 'control_display',
          params: {operation: exitFs ? 'fullscreen_off' : 'fullscreen_on'},
        },
      ],
    };
  }

  // 5. KEEP SCREEN AWAKE / PREVENT DISPLAY SLEEP
  if (
    /(?:keep\s*(?:screen|display)\s*(?:on|awake)|screen\s*awake|display\s*awake|screen\s*on\s*rakho|display\s*on\s*rakho|display\s*band\s*na\s*ho|screen\s*band\s*na\s*ho|auto\s*sleep)/i.test(
      lower
    )
  ) {
    const disableAwake =
      /(?:off|band|disable|auto\s*sleep\s*on)/i.test(lower) &&
      !/(?:band\s*na\s*ho|on\s*rakho)/i.test(lower);
    return {
      reply:
        language === 'english'
          ? disableAwake
            ? `Screen auto-sleep restored${suffix}.`
            : `Keeping your display awake${suffix}.`
          : language === 'urdu'
            ? disableAwake
              ? `جی بالکل${suffix}، اسکرین آٹو سلیپ دوبارہ آن کر دیا ہے۔`
              : `جی بالکل${suffix}، اب ڈسپلے آن رہے گا۔`
            : disableAwake
              ? `Ji bilkul${suffix}, screen auto-sleep wapas normal kar diya hai.`
              : `Ji bilkul${suffix}, ab aapka display on rahega aur khud band nahi hoga.`,
      actions: [
        {
          type: 'control_display',
          params: {
            operation: disableAwake ? 'keep_awake_off' : 'keep_awake_on',
          },
        },
      ],
    };
  }

  // 6. DISPLAY TEXT SIZE / ZOOM IN & OUT
  if (
    /(?:font|text|likhai|akshar|zoom|display\s*size|screen\s*size|فونٹ|زوم)/i.test(
      lower
    )
  ) {
    if (/(?:zoom\s*in|bara|bada|bari|badi|wadda|waddi|vadda|large|big|increase|up|barha|wadha|بڑا|وڈا)/i.test(lower)) {
      return {
        reply:
          language === 'english'
            ? `Increased display text size${suffix}.`
            : language === 'urdu'
              ? `جی بالکل${suffix}، ڈسپلے کا ٹیکسٹ بڑا کر دیا ہے۔`
              : language === 'punjabi'
                ? `Ji bilkul${suffix}, display da text wadda kar ditta ae.`
                : `Ji bilkul${suffix}, display ka text size bara kar diya hai.`,
        actions: [{type: 'control_display', params: {operation: 'font_up'}}],
      };
    }
    if (/(?:zoom\s*out|chota|choti|nikka|small|decrease|down|kam|ghatt|چھوٹا|نکا)/i.test(lower)) {
      return {
        reply:
          language === 'english'
            ? `Reduced display text size${suffix}.`
            : language === 'urdu'
              ? `جی بالکل${suffix}، ڈسپلے کا ٹیکسٹ چھوٹا کر دیا ہے۔`
              : language === 'punjabi'
                ? `Ji bilkul${suffix}, display da text chota kar ditta ae.`
                : `Ji bilkul${suffix}, display ka text size chota kar diya hai.`,
        actions: [{type: 'control_display', params: {operation: 'font_down'}}],
      };
    }
  }

  // 7. VOICE SCROLLING ("neeche scroll karo", "thalle scroll kar", "utte scroll kar", "top par jao")
  if (
    /(?:scroll|اسکرول)/i.test(lower) ||
    /^(?:neeche|niche|thalle|upar|ooper|utte)\s+(?:jao|ja|karo|kar\s*do|kar\s*de)/i.test(lower)
  ) {
    if (/(?:top|sab\s+(?:se|ton)\s+(?:upar|utte)|shuru)/i.test(lower)) {
      return {
        reply:
          language === 'english'
            ? `Scrolled to the top${suffix}.`
            : language === 'punjabi'
              ? `Ji bilkul${suffix}, bilkul utte scroll kar ditta ae.`
              : `Ji bilkul${suffix}, bilkul upar scroll kar diya hai.`,
        actions: [{type: 'control_display', params: {operation: 'scroll_top'}}],
      };
    }
    if (/(?:up|upar|ooper|utte|اوپر|اتّے)/i.test(lower)) {
      return {
        reply:
          language === 'english'
            ? `Scrolled up${suffix}.`
            : language === 'punjabi'
              ? `Ji bilkul${suffix}, utte scroll kar ditta ae.`
              : `Ji bilkul${suffix}, upar scroll kar diya hai.`,
        actions: [{type: 'control_display', params: {operation: 'scroll_up'}}],
      };
    }
    if (/(?:down|neeche|niche|thalle|نیچے|تھلے)/i.test(lower)) {
      return {
        reply:
          language === 'english'
            ? `Scrolled down${suffix}.`
            : language === 'punjabi'
              ? `Ji bilkul${suffix}, thalle scroll kar ditta ae.`
              : `Ji bilkul${suffix}, neeche scroll kar diya hai.`,
        actions: [{type: 'control_display', params: {operation: 'scroll_down'}}],
      };
    }
  }

  // 8. DISPLAY DARK / LIGHT ("display dark kar do", "display light kar do", "screen black kar do")
  if (
    /(?:display|screen|ڈسپلے|اسکرین)/i.test(lower) &&
    /(?:dark|black\s+theme|kala|light|white|safed)/i.test(lower) &&
    !/(?:off|band|sleep|pocket)/i.test(lower)
  ) {
    const mode = /(?:light|white|safed)/i.test(lower) ? 'light' : 'dark';
    return {
      reply:
        language === 'english'
          ? `Switched display to ${mode} theme${suffix}.`
          : `Ji bilkul${suffix}, display ko ${mode === 'light' ? 'Light' : 'Dark'} mode par kar diya hai.`,
      actions: [{type: 'set_theme', params: {mode}}],
    };
  }

  // 9. DISPLAY OFF / ON (Sleep / Wake display blackout)
  // First check disabling off-screen/pocket mode ("screen off band karo", "display off band kar do")
  if (
    /(?:screen\s*off|display\s*off|off\s*screen|pocket\s*mode)/i.test(lower) &&
    /(?:band|close|exit|hata|khatam|disable|بند)/i.test(lower)
  ) {
    return {
      reply:
        language === 'english'
          ? `Display is awake and active${suffix}.`
          : `Ji bilkul${suffix}, off-screen mode band kar diya hai.`,
      actions: [{type: 'toggle_pocket_mode', params: {enabled: false}}],
    };
  }

  if (
    /(?:display|screen|ڈسپلے|اسکرین)/i.test(lower) &&
    /(?:off|band|sleep|lock|بند)/i.test(lower) &&
    !/(?:band\s*na\s*ho|full\s*screen|awake|filter)/i.test(lower)
  ) {
    return {
      reply:
        language === 'english'
          ? `Turning display off into pocket listening mode${suffix}. Say Jarvis anytime to wake.`
          : language === 'urdu'
            ? `جی بالکل${suffix}، ڈسپلے بند کر دیا ہے۔ جب چاہیں جاروس کہہ کر جگا لیں۔`
            : `Ji bilkul${suffix}, display off kar diya hai. Jab chahein "Jarvis" bol kar wapas on kar lein.`,
      actions: [{type: 'toggle_pocket_mode', params: {enabled: true}}],
    };
  }

  if (
    /(?:display|screen|ڈسپلے|اسکرین)/i.test(lower) &&
    /(?:on\s*kar|jaga|wake|wapas\s*on|کھول|آن)/i.test(lower) &&
    !/(?:rakho|awake)/i.test(lower)
  ) {
    return {
      reply:
        language === 'english'
          ? `Display is awake and active${suffix}.`
          : `Ji bilkul${suffix}, display wapas on kar diya hai.`,
      actions: [{type: 'toggle_pocket_mode', params: {enabled: false}}],
    };
  }

  return null;
}
