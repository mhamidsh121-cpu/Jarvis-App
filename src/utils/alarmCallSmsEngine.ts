/**
 * Pure, unit-testable parsing & control helpers for Direct Call, Direct SMS,
 * and Full Alarm Set / Control (English, Roman Urdu, Urdu, Hindi, Punjabi).
 */

export interface ParsedAlarmSpec {
  time24: string; // HH:MM
  label: string;
  relativeMinutes?: number;
}

export type AlarmManageOperation =
  | 'stop'
  | 'snooze'
  | 'disable'
  | 'enable'
  | 'delete'
  | 'list';

export interface ParsedAlarmManagement {
  operation: AlarmManageOperation;
  time24?: string;
  all?: boolean;
  snoozeMinutes?: number;
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Formats 24-hour "HH:MM" into human-friendly 12-hour "h:MM AM/PM".
 */
export function formatTime12h(time24: string): string {
  const m = String(time24 || '').match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return time24 || '7:00 AM';
  const rawH = Number(m[1]);
  const min = m[2];
  if (!Number.isFinite(rawH) || rawH < 0 || rawH > 23) return time24;
  const period = rawH >= 12 ? 'PM' : 'AM';
  const h12 = rawH % 12 === 0 ? 12 : rawH % 12;
  return `${h12}:${min} ${period}`;
}

/**
 * Computes a target HH:MM string `minutes` from `nowDate`.
 */
export function computeSnoozeTime24(
  nowDate: Date = new Date(),
  minutes = 5
): string {
  const safeMins = Math.max(1, Math.min(180, Math.round(minutes)));
  const target = new Date(nowDate.getTime() + safeMins * 60_000);
  return `${String(target.getHours()).padStart(2, '0')}:${String(
    target.getMinutes()
  ).padStart(2, '0')}`;
}

/**
 * Extracts a clean alarm label from natural multilingual phrasing.
 */
function extractAlarmLabel(lower: string): string {
  if (/(?:fajr|fajar|فجر|फजर)/i.test(lower)) return 'Fajr Namaz';
  if (/(?:namaz|namaaz|prayer|نماز|नमाज)/i.test(lower)) return 'Namaz';
  if (/(?:school|स्कूल|سکول)/i.test(lower)) return 'School';
  if (/(?:office|kaam|work|دفتر|ऑफिस)/i.test(lower)) return 'Office';
  if (/(?:meeting|call|میٹنگ|मीटिंग)/i.test(lower)) return 'Meeting';
  if (/(?:medicine|dawai|dawa|دوائی|दवाई)/i.test(lower)) return 'Medicine';
  if (/(?:study|parhai|homework|पढ़ाई|پڑھائی)/i.test(lower)) return 'Study';
  if (/(?:gym|walk|workout|exercise|ورزش)/i.test(lower)) return 'Workout';
  if (/(?:nap|neend|qailulah)/i.test(lower)) return 'Nap';
  if (/(?:jagana|jaga|utha|wake|जगाना|उठा|جگانا)/i.test(lower)) return 'Wake Up';
  return 'Alarm';
}

/**
 * Parses natural English / Roman Urdu / Urdu / Hindi / Punjabi alarm times:
 * - Standard: "7:30 am", "8 pm", "06:15", "7.30 baje"
 * - Subah / Shaam / Raat / Dopehar: "subah 6 baje", "shaam 5 baje", "raat 12 baje" (-> 00:00!)
 * - Fractional Urdu/Hindi: "saarhe 7 baje" (07:30), "sawa 8 baje" (08:15),
 *   "paune 9 baje" (08:45), "dedh baje" (01:30 / 13:30), "dhai baje" (02:30 / 14:30)
 * - Relative: "20 minute baad alarm lagao", "1 ghante baad jagana", "in 15 minutes set alarm"
 */
export function parseAlarmTime24(
  text: string,
  nowDate: Date = new Date()
): ParsedAlarmSpec | null {
  const lower = text.toLowerCase().trim();
  if (!lower) return null;

  const label = extractAlarmLabel(lower);

  // 1. Relative alarm ("20 minute baad alarm lagao", "1 ghante baad jagana", "in 30 minutes wake me up")
  const relMatch =
    lower.match(
      /\b(\d{1,3})\s*(min(?:ute)?s?|mint|mints|hour|hours|hr|hrs|ghant[ae]y?|منٹ|گھنٹے|मिनट|घंटे)\s*(?:baad|bad|mein|main|ke\s+baad|pachhi|after|later|بعد|बाद)/i
    ) ||
    lower.match(
      /\b(?:in|after)\s+(\d{1,3})\s*(min(?:ute)?s?|hour|hours|hr|hrs)\b/i
    );
  if (relMatch) {
    const qty = Number(relMatch[1]);
    const unit = (relMatch[2] || '').toLowerCase();
    if (Number.isFinite(qty) && qty > 0) {
      const isHours = /^(?:hour|hr|ghant|گھنٹ|घंट)/i.test(unit);
      const totalMinutes = isHours ? qty * 60 : qty;
      if (totalMinutes >= 1 && totalMinutes <= 24 * 60) {
        const target = new Date(nowDate.getTime() + totalMinutes * 60_000);
        const time24 = `${String(target.getHours()).padStart(2, '0')}:${String(
          target.getMinutes()
        ).padStart(2, '0')}`;
        return {time24, label, relativeMinutes: totalMinutes};
      }
    }
  }

  const isMorning =
    /(?:\b(?:subah|subha|savere|sawere|morning|fajr|fajar|am|a\.m\.)\b|सुबह|صبح|فجر)/i.test(
      lower
    );
  const isNight = /(?:\b(?:raat|rat|night|midnight|isha)\b|रात|رات)/i.test(lower);
  const isAfternoonOrEvening =
    /(?:\b(?:shaam|sham|evening|afternoon|dopehar|duphar|zuhr|asr|maghrib|pm|p\.m\.)\b|शाम|شام|دوپہر)/i.test(
      lower
    );

  let hour: number | null = null;
  let minute = 0;

  // 2. Fractional Urdu / Hindi / Punjabi times ("saarhe 7", "sawa 8", "paune 9", "dedh", "dhai")
  const saarheMatch = lower.match(
    /(?:\b(?:saarhe|sarhe|saade|sade|sadhe|saadhe)\b|साढ़े|ساڑھے)\s*(\d{1,2})\b/i
  );
  const sawaMatch = lower.match(/(?:\b(?:sawa|sava)\b|सवा|سوا)\s*(\d{1,2})\b/i);
  const pauneMatch = lower.match(
    /(?:\b(?:paune|pone|paunay)\b|पौने|پونے)\s*(\d{1,2})\b/i
  );

  if (saarheMatch) {
    hour = Number(saarheMatch[1]);
    minute = 30;
  } else if (sawaMatch) {
    hour = Number(sawaMatch[1]);
    minute = 15;
  } else if (pauneMatch) {
    const targetH = Number(pauneMatch[1]);
    hour = targetH === 1 ? 12 : targetH === 0 ? 23 : targetH - 1;
    minute = 45;
  } else if (/(?:\b(?:dedh|derh)\b|डेढ़|ڈیڑھ)/i.test(lower)) {
    hour = 1;
    minute = 30;
  } else if (/(?:\b(?:dhai|dhaai)\b|ढाई|ڈھائی)/i.test(lower)) {
    hour = 2;
    minute = 30;
  } else {
    // 3. Explicit numeric time: "7:30 am", "7.30 baje", "07:00", "8 pm", "8 baje"
    const timeMatch = lower.match(
      /\b(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm|a\.m\.|p\.m\.|baje|bje|waje|wajay|o'clock|बजे|بجے)?\b/i
    );
    if (!timeMatch) return null;
    // Ignore isolated numbers that have neither :MM nor am/pm/baje when there's a better time later,
    // or ensure hour is valid.
    hour = Number(timeMatch[1]);
    minute = timeMatch[2] ? Number(timeMatch[2]) : 0;
  }

  if (hour === null || !Number.isFinite(hour) || hour < 0 || hour > 23 || minute < 0 || minute > 59) {
    return null;
  }

  // Handle AM/PM & Urdu day-period conversions accurately (including midnight "raat 12 baje" -> 00:00!)
  const hasExplicitAm = /\b(?:am|a\.m\.)\b/i.test(lower);
  const hasExplicitPm = /\b(?:pm|p\.m\.)\b/i.test(lower);

  if (hasExplicitPm) {
    if (hour >= 1 && hour <= 11) hour += 12;
  } else if (hasExplicitAm) {
    if (hour === 12) hour = 0;
  } else if (isNight) {
    if (hour === 12) {
      hour = 0; // "raat 12 baje" = midnight 00:00
    } else if (hour >= 6 && hour <= 11) {
      hour += 12; // "raat 9 baje" = 21:00
    }
    // "raat 2 baje" stays 02:00 (after midnight)
  } else if (isAfternoonOrEvening) {
    if (hour >= 1 && hour <= 11) {
      hour += 12; // "shaam 5 baje" = 17:00, "dopehar 2 baje" = 14:00
    }
  } else if (isMorning) {
    if (hour === 12) hour = 0;
  }

  const time24 = `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
  return {time24, label};
}

/**
 * Recognizes alarm control commands (stop ringing, snooze, disable/off, enable/on, delete/cancel, list).
 * Also recognizes common Roman Urdu typo "aram" alongside "alarm".
 */
export function parseAlarmManagementCommand(
  text: string,
  nowDate: Date = new Date()
): ParsedAlarmManagement | null {
  const lower = text.toLowerCase().trim();
  if (!lower) return null;

  const mentionsAlarm = /(?:\b(?:alarm|alarms|aram|arams|alaram)\b|الارم|अलार्म)/i.test(
    lower
  );
  const isPureSnooze = /\b(?:snooze|snuz)\b/i.test(lower);
  if (!mentionsAlarm && !isPureSnooze) return null;

  const isAll =
    /(?:\b(?:all|sab|sabhi|saare|sare|saaray|saray|tamam|every)\b|تمام|سارے|सभी|सारे)/i.test(
      lower
    );

  // 1. Snooze ringing alarm ("alarm snooze karo", "5 minute snooze", "snooze for 10 minutes")
  if (isPureSnooze || /(?:thori\s+der\s+baad\s+bajana|baad\s+mein\s+jagana)/i.test(lower)) {
    const minsMatch = lower.match(/\b(\d{1,2})\s*(?:min(?:ute)?s?|mint|منٹ|मिनट)\b/i);
    const snoozeMinutes = minsMatch ? Math.max(1, Math.min(60, Number(minsMatch[1]))) : 5;
    return {operation: 'snooze', snoozeMinutes};
  }

  // 2. Delete / Cancel / Remove alarm ("alarm delete karo", "7 baje wala alarm hata do", "saare alarm cancel karo")
  if (
    /(?:\b(?:delete|remove|cancel|clear|hata|hatao|hatado|khatam|mitao|mita\s*do|udao)\b|حذف|ختم|हटाओ|हटा|डिलीट|कैंसल)/i.test(
      lower
    )
  ) {
    const parsedTime = parseAlarmTime24(text, nowDate);
    return {
      operation: 'delete',
      time24: parsedTime?.time24,
      all: isAll || !parsedTime,
    };
  }

  // 3. Stop / Silence ringing alarm vs Disable/Turn OFF alarm
  const hasExplicitStop =
    /(?:\b(?:stop|dismiss|silence|mute|chup|rok|roko)\b|روکو|بند\s*کر\s*دو\s*بجنا|रोको)/i.test(
      lower
    );
  const hasExplicitOff =
    /(?:\b(?:off|band|bnd|disable|deactivate|turn\s+off|switch\s+off)\b|بند|बंद)/i.test(
      lower
    );

  if (hasExplicitStop && !hasExplicitOff && !isAll) {
    return {operation: 'stop'};
  }

  if (hasExplicitOff || (hasExplicitStop && isAll)) {
    const parsedTime = parseAlarmTime24(text, nowDate);
    return {
      operation: 'disable',
      time24: parsedTime?.time24,
      all: isAll || !parsedTime,
    };
  }

  // 4. Enable / Turn ON existing alarm ("7 baje ka alarm on karo", "saare alarm chalu karo")
  // Make sure we do NOT hijack "7 baje ka alarm laga do" (which is set_alarm, not enable).
  if (
    /(?:\b(?:enable|activate|turn\s+on|switch\s+on|on\s+karo|on\s+kar\s*do|on\s+kar\s*de|chalu\s+karo|chalu\s+kar\s*do)\b|آن\s+کرو|चालू\s+करो)/i.test(
      lower
    ) &&
    !/(?:\b(?:laga|set|add|rakh|naya|new)\b|لگا|लगा)/i.test(lower)
  ) {
    const parsedTime = parseAlarmTime24(text, nowDate);
    return {
      operation: 'enable',
      time24: parsedTime?.time24,
      all: isAll || !parsedTime,
    };
  }

  // 5. List / Check alarms ("mere alarms dikhao", "kaun sa alarm laga hai", "show my alarms")
  if (
    /(?:\b(?:list|show|check|dikhao|dikha|batao|bata|kaunsa|kaun\s*sa|konsa|kitne|kinne|status|view|check\s+karo)\b|دکھاؤ|بتاؤ|दिखाओ|बताओ)/i.test(
      lower
    ) &&
    !/(?:\b(?:laga\s*do|lagao|set\s+karo|add\s+karo|rakh\s*do)\b|لگاؤ|لگا\s*دو)/i.test(lower)
  ) {
    return {operation: 'list'};
  }

  return null;
}

const EMERGENCY_SHORT_CODES = new Set([
  '15',
  '16',
  '112',
  '115',
  '100',
  '101',
  '102',
  '108',
  '911',
  '999',
  '1122',
  '1099',
  '1717',
]);

/**
 * Extracts a direct phone number from voice/text input.
 * Supports international (+92 300 1234567), local Pakistani (0300-123-4567),
 * spaced digits, and emergency helplines (15, 1122, 911, 115, etc.) when `allowShortCodes` is true.
 */
export function extractDirectPhoneNumber(
  text: string,
  allowShortCodes = false
): string {
  const fullMatch = text.match(/(?:\+?\d[\d\s-]{6,16}\d)/);
  if (fullMatch) {
    return fullMatch[0].replace(/[\s-]/g, '');
  }
  if (allowShortCodes) {
    const tokens = text.match(/\b\d{2,4}\b/g) || [];
    for (const tok of tokens) {
      if (EMERGENCY_SHORT_CODES.has(tok)) {
        return tok;
      }
    }
  }
  return '';
}

/**
 * Cleanly extracts message body for both SMS and WhatsApp, whether the recipient
 * is a saved contact name ("Ammi") OR a raw phone number ("03001234567").
 */
export function extractMessageBody(
  text: string,
  recipientToken?: string
): string {
  const clean = text.trim();
  if (!clean) return '';

  // Priority 1: Explicit delimiter ("ke", "kay", "that", "saying", "likho", ":")
  const explicitMatch = clean.match(
    /(?:\b(?:ke|kay|that|saying|likho|likh\s+do|bol\s+do)\b|:)\s+(.+)$/i
  );
  if (explicitMatch && explicitMatch[1]) {
    return explicitMatch[1]
      .replace(
        /\s+(?:bhej\s*do|bhejo|send\s*karo|send\s*kar\s*de|kar\s*de|kar\s*do|karo)\s*$/i,
        ''
      )
      .trim();
  }

  // Priority 2: Inline text before "bhej do / send karo / message bhejo"
  const inlineMatch = clean.match(
    /(?:ko|par|pe|pay)\s+(.+?)\s+(?:(?:sms|text|message|msg)\s+)?(?:bhej\s*do|bhejo|send\s*karo|send\s*kar\s*de|send\s*kar\s*do|likh\s*do)\b/i
  );
  if (inlineMatch && inlineMatch[1]) {
    let candidate = inlineMatch[1].trim();
    if (recipientToken) {
      const escaped = escapeRegex(recipientToken);
      candidate = candidate
        .replace(new RegExp(escaped, 'gi'), ' ')
        .replace(/\+?\d[\d\s-]{6,16}\d/g, ' ')
        .trim();
    }
    candidate = candidate
      .replace(
        /\b(?:whatsapp|whastapp|watsapp|sms|text|direct|par|pe|pay|ko|yeh|yah|ye|ek|message|msg|kar\s*de|kar\s*do|karo|naam\s*walay|wala|walay)\b/gi,
        ' '
      )
      .replace(/\s+/g, ' ')
      .trim();
    if (candidate.length >= 2) {
      return candidate;
    }
  }

  // Priority 3: "SMS Ali hello how are you" or "03001234567 par sms karo main aa raha hoon"
  if (recipientToken) {
    // Allow optional spaces/dashes between digits if recipientToken is a phone number
    const tokenPattern = /^\+?\d+$/.test(recipientToken)
      ? recipientToken
          .split('')
          .map((ch) => escapeRegex(ch))
          .join('[\\s-]*')
      : escapeRegex(recipientToken);

    const afterNameMatch = clean.match(
      new RegExp(
        `${tokenPattern}\\s+(?:ko\\s+|par\\s+|pe\\s+|pay\\s+)?(?:(?:direct\\s+)?(?:whatsapp|sms|text)\\s+(?:karo|kar\\s*do|kar\\s*de|bhejo|bhej\\s*do|par|pe|pay)?\\s*)?(?:message\\s+|msg\\s+)?(.+)$`,
        'i'
      )
    );
    if (afterNameMatch && afterNameMatch[1]) {
      const trimmed = afterNameMatch[1]
        .replace(
          /^(?:ke|kay|that|ko|par|pe|pay|yeh|yah|ye|direct|message|msg|whatsapp|sms|text|bhej\s*do|bhejo|send\s*karo|send|kar\s*do|kar\s*de|karo)\b[\s,:-]*/i,
          ''
        )
        .replace(
          /\s+(?:bhej\s*do|bhejo|send\s*karo|send\s*kar\s*de|kar\s*de|kar\s*do|karo)\s*$/i,
          ''
        )
        .trim();
      if (
        trimmed.length >= 2 &&
        !/^(?:whatsapp|sms|text|message|msg|karo|bhejo|send)$/i.test(trimmed)
      ) {
        return trimmed;
      }
    }
  }

  return '';
}
