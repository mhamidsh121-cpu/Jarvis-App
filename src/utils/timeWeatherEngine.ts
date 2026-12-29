import type {
  LanguageMode,
  TimeSnapshot,
  WeatherFocus,
  WeatherPayload,
  WorldClockEntry,
} from '../types.ts';

export interface KnownCityInfo {
  name: string;
  country: string;
  timeZone: string;
  lat: number;
  lon: number;
  aliases: string[];
}

export const WORLD_CITY_TIMEZONES: KnownCityInfo[] = [
  {
    name: 'Lahore',
    country: 'Pakistan',
    timeZone: 'Asia/Karachi',
    lat: 31.5204,
    lon: 74.3587,
    aliases: ['lahore', 'lhr', 'لاہور', 'लाहौर'],
  },
  {
    name: 'Karachi',
    country: 'Pakistan',
    timeZone: 'Asia/Karachi',
    lat: 24.8607,
    lon: 67.0011,
    aliases: ['karachi', 'khi', 'کراچی', 'कराची'],
  },
  {
    name: 'Islamabad',
    country: 'Pakistan',
    timeZone: 'Asia/Karachi',
    lat: 33.6844,
    lon: 73.0479,
    aliases: ['islamabad', 'isb', 'اسلام آباد', 'اسلام اباد', 'इस्लामाबाद'],
  },
  {
    name: 'Rawalpindi',
    country: 'Pakistan',
    timeZone: 'Asia/Karachi',
    lat: 33.5651,
    lon: 73.0169,
    aliases: ['rawalpindi', 'pindi', 'راولپنڈی'],
  },
  {
    name: 'Faisalabad',
    country: 'Pakistan',
    timeZone: 'Asia/Karachi',
    lat: 31.4504,
    lon: 73.135,
    aliases: ['faisalabad', 'فیصل آباد'],
  },
  {
    name: 'Multan',
    country: 'Pakistan',
    timeZone: 'Asia/Karachi',
    lat: 30.1575,
    lon: 71.5249,
    aliases: ['multan', 'ملتان'],
  },
  {
    name: 'Peshawar',
    country: 'Pakistan',
    timeZone: 'Asia/Karachi',
    lat: 34.0151,
    lon: 71.5249,
    aliases: ['peshawar', 'پشاور'],
  },
  {
    name: 'Quetta',
    country: 'Pakistan',
    timeZone: 'Asia/Karachi',
    lat: 30.1798,
    lon: 66.975,
    aliases: ['quetta', 'کوئٹہ'],
  },
  {
    name: 'Sialkot',
    country: 'Pakistan',
    timeZone: 'Asia/Karachi',
    lat: 32.4945,
    lon: 74.5229,
    aliases: ['sialkot', 'سیالکوٹ'],
  },
  {
    name: 'Gujranwala',
    country: 'Pakistan',
    timeZone: 'Asia/Karachi',
    lat: 32.1877,
    lon: 74.1945,
    aliases: ['gujranwala', 'گوجرانوالہ'],
  },
  {
    name: 'Bahawalpur',
    country: 'Pakistan',
    timeZone: 'Asia/Karachi',
    lat: 29.3956,
    lon: 71.6836,
    aliases: ['bahawalpur', 'بہاولپور'],
  },
  {
    name: 'Pakistan',
    country: 'Pakistan',
    timeZone: 'Asia/Karachi',
    lat: 33.6844,
    lon: 73.0479,
    aliases: ['pakistan', 'پاکستان', 'पाकिस्तान'],
  },
  {
    name: 'Makkah',
    country: 'Saudi Arabia',
    timeZone: 'Asia/Riyadh',
    lat: 21.4225,
    lon: 39.8262,
    aliases: ['makkah', 'mecca', 'makka', 'مکہ', 'مکۃ', 'मक्का'],
  },
  {
    name: 'Madinah',
    country: 'Saudi Arabia',
    timeZone: 'Asia/Riyadh',
    lat: 24.4672,
    lon: 39.6111,
    aliases: ['madinah', 'medina', 'madina', 'مدینہ', 'मदीना'],
  },
  {
    name: 'Riyadh',
    country: 'Saudi Arabia',
    timeZone: 'Asia/Riyadh',
    lat: 24.7136,
    lon: 46.6753,
    aliases: ['riyadh', 'saudi', 'saudi arabia', 'ریاض', 'سعودی عرب', 'सऊदी'],
  },
  {
    name: 'Jeddah',
    country: 'Saudi Arabia',
    timeZone: 'Asia/Riyadh',
    lat: 21.5433,
    lon: 39.1728,
    aliases: ['jeddah', 'jiddah', 'جدہ'],
  },
  {
    name: 'Dubai',
    country: 'UAE',
    timeZone: 'Asia/Dubai',
    lat: 25.2048,
    lon: 55.2708,
    aliases: ['dubai', 'uae', 'دبئی', 'दुबई'],
  },
  {
    name: 'Abu Dhabi',
    country: 'UAE',
    timeZone: 'Asia/Dubai',
    lat: 24.4539,
    lon: 54.3773,
    aliases: ['abu dhabi', 'abudhabi', 'ابوظہبی'],
  },
  {
    name: 'Sharjah',
    country: 'UAE',
    timeZone: 'Asia/Dubai',
    lat: 25.3463,
    lon: 55.4209,
    aliases: ['sharjah', 'شارجہ'],
  },
  {
    name: 'Doha',
    country: 'Qatar',
    timeZone: 'Asia/Qatar',
    lat: 25.2854,
    lon: 51.531,
    aliases: ['doha', 'qatar', 'دوحہ', 'قطر'],
  },
  {
    name: 'Kuwait City',
    country: 'Kuwait',
    timeZone: 'Asia/Kuwait',
    lat: 29.3759,
    lon: 47.9774,
    aliases: ['kuwait', 'kuwait city', 'کویت'],
  },
  {
    name: 'Muscat',
    country: 'Oman',
    timeZone: 'Asia/Muscat',
    lat: 23.588,
    lon: 58.3829,
    aliases: ['muscat', 'oman', 'مسقط', 'عمان'],
  },
  {
    name: 'Istanbul',
    country: 'Turkey',
    timeZone: 'Europe/Istanbul',
    lat: 41.0082,
    lon: 28.9784,
    aliases: ['istanbul', 'turkey', 'turkiye', 'استنبول', 'ترکی'],
  },
  {
    name: 'Cairo',
    country: 'Egypt',
    timeZone: 'Africa/Cairo',
    lat: 30.0444,
    lon: 31.2357,
    aliases: ['cairo', 'egypt', 'قاہرہ', 'مصر'],
  },
  {
    name: 'New Delhi',
    country: 'India',
    timeZone: 'Asia/Kolkata',
    lat: 28.6139,
    lon: 77.209,
    aliases: ['delhi', 'new delhi', 'india', 'دہلی', 'انڈیا', 'दिल्ली', 'भारत'],
  },
  {
    name: 'Mumbai',
    country: 'India',
    timeZone: 'Asia/Kolkata',
    lat: 19.076,
    lon: 72.8777,
    aliases: ['mumbai', 'bombay', 'ممبئی', 'मुंबई'],
  },
  {
    name: 'Amritsar',
    country: 'India',
    timeZone: 'Asia/Kolkata',
    lat: 31.634,
    lon: 74.8723,
    aliases: ['amritsar', 'امرتسر', 'अमृतसर'],
  },
  {
    name: 'Dhaka',
    country: 'Bangladesh',
    timeZone: 'Asia/Dhaka',
    lat: 23.8103,
    lon: 90.4125,
    aliases: ['dhaka', 'bangladesh', 'ڈھاکہ'],
  },
  {
    name: 'Kabul',
    country: 'Afghanistan',
    timeZone: 'Asia/Kabul',
    lat: 34.5553,
    lon: 69.2075,
    aliases: ['kabul', 'afghanistan', 'کابل'],
  },
  {
    name: 'London',
    country: 'United Kingdom',
    timeZone: 'Europe/London',
    lat: 51.5072,
    lon: -0.1276,
    aliases: ['london', 'uk', 'britain', 'england', 'لندن', 'लंदन'],
  },
  {
    name: 'Manchester',
    country: 'United Kingdom',
    timeZone: 'Europe/London',
    lat: 53.4808,
    lon: -2.2426,
    aliases: ['manchester', 'مانچسٹر'],
  },
  {
    name: 'Paris',
    country: 'France',
    timeZone: 'Europe/Paris',
    lat: 48.8566,
    lon: 2.3522,
    aliases: ['paris', 'france', 'پیرس', 'पेरिस'],
  },
  {
    name: 'Berlin',
    country: 'Germany',
    timeZone: 'Europe/Berlin',
    lat: 52.52,
    lon: 13.405,
    aliases: ['berlin', 'germany', 'برلن', 'جرمنی'],
  },
  {
    name: 'Rome',
    country: 'Italy',
    timeZone: 'Europe/Rome',
    lat: 41.9028,
    lon: 12.4964,
    aliases: ['rome', 'italy', 'روم', 'اٹلی'],
  },
  {
    name: 'New York',
    country: 'United States',
    timeZone: 'America/New_York',
    lat: 40.7128,
    lon: -74.006,
    aliases: ['new york', 'nyc', 'america', 'usa', 'us', 'نیویارک', 'امریکہ', 'न्यूयॉर्क'],
  },
  {
    name: 'Washington',
    country: 'United States',
    timeZone: 'America/New_York',
    lat: 38.9072,
    lon: -77.0369,
    aliases: ['washington', 'washington dc'],
  },
  {
    name: 'Chicago',
    country: 'United States',
    timeZone: 'America/Chicago',
    lat: 41.8781,
    lon: -87.6298,
    aliases: ['chicago', 'شکاگو'],
  },
  {
    name: 'Los Angeles',
    country: 'United States',
    timeZone: 'America/Los_Angeles',
    lat: 34.0522,
    lon: -118.2437,
    aliases: ['los angeles', 'california', 'san francisco', 'لاس اینجلس'],
  },
  {
    name: 'Toronto',
    country: 'Canada',
    timeZone: 'America/Toronto',
    lat: 43.6532,
    lon: -79.3832,
    aliases: ['toronto', 'canada', 'ٹورنٹو', 'کینیڈا'],
  },
  {
    name: 'Tokyo',
    country: 'Japan',
    timeZone: 'Asia/Tokyo',
    lat: 35.6762,
    lon: 139.6503,
    aliases: ['tokyo', 'japan', 'ٹوکیو', 'جاپان', 'टोक्यो'],
  },
  {
    name: 'Beijing',
    country: 'China',
    timeZone: 'Asia/Shanghai',
    lat: 39.9042,
    lon: 116.4074,
    aliases: ['beijing', 'shanghai', 'china', 'بیجنگ', 'چین'],
  },
  {
    name: 'Singapore',
    country: 'Singapore',
    timeZone: 'Asia/Singapore',
    lat: 1.3521,
    lon: 103.8198,
    aliases: ['singapore', 'سنگاپور'],
  },
  {
    name: 'Kuala Lumpur',
    country: 'Malaysia',
    timeZone: 'Asia/Kuala_Lumpur',
    lat: 3.139,
    lon: 101.6869,
    aliases: ['kuala lumpur', 'malaysia', 'ملائیشیا'],
  },
  {
    name: 'Sydney',
    country: 'Australia',
    timeZone: 'Australia/Sydney',
    lat: -33.8688,
    lon: 151.2093,
    aliases: ['sydney', 'australia', 'سڈنی', 'آسٹریلیا'],
  },
];

export const DEFAULT_WORLD_CLOCK_CITIES = [
  {city: 'Pakistan', country: 'PK', timeZone: 'Asia/Karachi'},
  {city: 'Makkah', country: 'SA', timeZone: 'Asia/Riyadh'},
  {city: 'Dubai', country: 'AE', timeZone: 'Asia/Dubai'},
  {city: 'London', country: 'UK', timeZone: 'Europe/London'},
  {city: 'New York', country: 'US', timeZone: 'America/New_York'},
  {city: 'Tokyo', country: 'JP', timeZone: 'Asia/Tokyo'},
];

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function findKnownCity(text: string): KnownCityInfo | null {
  const lower = text.toLowerCase();
  // Prefer longer aliases first (e.g., "new york" before "us")
  const candidates: Array<{city: KnownCityInfo; alias: string}> = [];
  for (const city of WORLD_CITY_TIMEZONES) {
    for (const alias of city.aliases) {
      candidates.push({city, alias});
    }
  }
  candidates.sort((a, b) => b.alias.length - a.alias.length);

  for (const {city, alias} of candidates) {
    const isAscii = /^[a-z0-9\s-]+$/i.test(alias);
    if (isAscii) {
      const re = new RegExp(`(?:^|\\b|\\s)${escapeRegex(alias)}(?:$|\\b|\\s|[?!.,])`, 'i');
      if (re.test(lower)) return city;
    } else if (text.includes(alias)) {
      return city;
    }
  }
  return null;
}

export type TimeQueryFocus =
  | 'time'
  | 'date'
  | 'hijri'
  | 'day'
  | 'world_time'
  | 'timezone'
  | 'full';

export interface ParsedTimeQuery {
  focus: TimeQueryFocus;
  city?: string;
  timeZone?: string;
  dayOffset?: number; // 0 = today, 1 = tomorrow, -1 = yesterday, 2 = day after
}

export function parseTimeQuery(rawText: string): ParsedTimeQuery | null {
  const text = rawText.trim();
  if (!text) return null;
  const lower = text
    .toLowerCase()
    .replace(/^(?:hey\s+|ok\s+|okay\s+)?jarvis[\s,:-]*/i, '')
    .trim();

  // Never intercept alarm, timer, call, SMS, or weather commands as a pure time query
  if (
    /(?:\b(?:alarm|aram|alaram|timer|countdown|stopwatch|remind|reminder|wake\s+me|jagana|jaga\s+do|utha\s+do)\b|الارم|अलार्म|ٹائمر|टाइमर)/i.test(
      lower
    )
  ) {
    return null;
  }

  // If the user explicitly asks about weather/sunrise/sunset (e.g. "suraj kab niklega"), let weather engine handle it!
  if (
    /(?:\b(?:weather|mausam|mosam|mousam|barish|baarish|rain|temperature|temp|aqi|sunrise|sunset|forecast|humidity|smog)\b|موسم|بارش|سورج|मौसम|बारिश|सूरज)/i.test(
      lower
    )
  ) {
    return null;
  }

  const hasHijri =
    /(?:\b(?:islami|islamic|hijri|hijra|chand\s+ki\s+(?:date|tarikh|tareekh))\b|اسلامی\s*تاریخ|ہجری\s*تاریخ|چاند\s*کی\s*تاریخ|इस्लामी\s*तारीख|हिजरी)/i.test(
      text
    );
  const hasTimeWord =
    /(?:\b(?:time|waqt|wakt|samay|clock|world\s*clock|timezone|time\s*zone|kitne\s+baje|kinne\s+waje|baje\s+hain|waje\s+ne)\b|ٹائم|وقت|کتنے\s*بجے|کتنے\s*وجے|समय|कितने\s*बजे|टाइम)/i.test(
      text
    );
  const hasDateWord =
    /(?:\b(?:date|tarikh|tareekh|calendar)\b|تاریخ|तारीख|दिनांक)/i.test(text);
  const hasDayWord =
    /(?:\b(?:kya\s+din|konsa\s+din|kaun\s*sa\s+din|kehra\s+din|what\s+day|which\s+day|day\s+of\s+(?:the\s+)?week)\b|کون\s*سا\s*دن|کیا\s*دن|कौन\s*सा\s*दिन|क्या\s*दिन)/i.test(
      text
    );

  if (!hasHijri && !hasTimeWord && !hasDateWord && !hasDayWord) {
    return null;
  }

  // Ignore unrelated sentences that happen to contain "time" like "first time", "next time", "spend time", "take time"
  if (
    hasTimeWord &&
    !hasHijri &&
    !hasDateWord &&
    !hasDayWord &&
    /\b(?:first|second|last|next|every|all\s+the|waste|spend|free|hard|good|bad|long|short|part|full|real)\s+time\b/i.test(
      lower
    ) &&
    !/\b(?:what|kya|ki|tell|batao|bata|dass|show|dikhao|check|current|abhi|now|kitne|kinne|world\s*clock|timezone|time\s*zone)\b/i.test(
      lower
    )
  ) {
    return null;
  }

  // Check day offset for day-of-week questions ("kal kya din hoga", "kal kya din tha")
  let dayOffset = 0;
  if (/\b(?:parson|day\s+after\s+tomorrow)\b|پرسوں|परसों/i.test(text)) {
    dayOffset = 2;
  } else if (
    /\b(?:tomorrow|agla\s+din)\b|کل\s+(?:کیا|کون\s*سا)\s+دن\s+ہوگا|कल\s+(?:क्या|कौन\s*सा)\s+दिन\s+होगा/i.test(
      text
    ) ||
    (/\bkal\b/i.test(lower) && /\b(?:hoga|hai|hona|hoye|aayega)\b/i.test(lower))
  ) {
    dayOffset = 1;
  } else if (
    /\b(?:yesterday|pichla\s+din)\b|کل\s+(?:کیا|کون\s*سا)\s+دن\s+تھا|कल\s+(?:क्या|कौन\s*सा)\s+दिन\s+था/i.test(
      text
    ) ||
    (/\bkal\b/i.test(lower) && /\b(?:tha|si|the)\b/i.test(lower))
  ) {
    dayOffset = -1;
  }

  // Check if a known city is mentioned for world time
  const knownCity = findKnownCity(text);
  if (knownCity && (hasTimeWord || hasDateWord)) {
    return {
      focus: 'world_time',
      city: knownCity.name,
      timeZone: knownCity.timeZone,
    };
  }

  // Extract unknown world city if pattern like "time in Madrid" / "Bangkok mein kya time hai" / "Seoul ka time batao"
  if (hasTimeWord) {
    const cityPatterns = [
      /(?:time|waqt|wakt|clock|samay)\s+(?:in|at|of)\s+([a-z][a-z\s-]{1,28})/i,
      /^([a-z][a-z\s-]{1,24}?)\s+(?:mein|me|main|vich|ka|ki|ke|da|di)\s+(?:abhi\s+)?(?:kya\s+|ki\s+|kitna\s+)?(?:time|waqt|wakt|kitne\s+baje|samay)/i,
      /^([a-z][a-z\s-]{1,24}?)\s+(?:local\s+)?time(?:\s+(?:now|batao|bata|please|kya))?/i,
    ];
    const stopWords = new Set([
      'aaj',
      'ajj',
      'abhi',
      'kal',
      'now',
      'current',
      'local',
      'today',
      'tomorrow',
      'yesterday',
      'what',
      'which',
      'how',
      'kya',
      'ki',
      'ka',
      'ke',
      'da',
      'di',
      'de',
      'ko',
      'se',
      'mein',
      'me',
      'main',
      'vich',
      'tell',
      'show',
      'check',
      'give',
      'mujhe',
      'mera',
      'mere',
      'hamara',
      'hamare',
      'is',
      'are',
      'the',
      'a',
      'an',
      'of',
      'in',
      'at',
      'for',
      'world',
      'my',
      'our',
      'here',
      'yahan',
      'idhar',
      'complete',
      'full',
      'sari',
      'puri',
      'exact',
      'islami',
      'islamic',
      'hijri',
      'date',
      'tareekh',
      'tarikh',
      'shehar',
      'city',
      'location',
    ]);
    for (const pat of cityPatterns) {
      const m = lower.match(pat);
      if (m && m[1]) {
        const candidate = m[1]
          .replace(/\b(?:now|abhi|right\s+now|please|batao|bata|do|hai|hua|hain|kya)\b/gi, '')
          .trim();
        const words = candidate.toLowerCase().split(/\s+/).filter(Boolean);
        const hasStopWord = words.some((w) => stopWords.has(w));
        if (
          candidate.length >= 3 &&
          words.length >= 1 &&
          words.length <= 3 &&
          !hasStopWord
        ) {
          const pretty = candidate
            .split(/\s+/)
            .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
            .join(' ');
          return {
            focus: 'world_time',
            city: pretty,
          };
        }
      }
    }
  }

  if (/\b(?:timezone|time\s*zone|utc|gmt|world\s*clock)\b/i.test(lower)) {
    return {focus: 'timezone'};
  }
  if ((hasTimeWord && hasDateWord) || (hasTimeWord && hasHijri)) {
    return {focus: 'full'};
  }
  if (hasHijri) {
    return {focus: 'hijri'};
  }
  if (hasDayWord) {
    return {focus: 'day', dayOffset};
  }
  if (hasDateWord) {
    return {focus: 'date', dayOffset};
  }
  return {focus: 'time'};
}

function getUtcOffsetString(date: Date, timeZone: string): string {
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone,
      timeZoneName: 'shortOffset',
    }).formatToParts(date);
    const tzPart = parts.find((p) => p.type === 'timeZoneName')?.value || '';
    if (tzPart.startsWith('GMT')) {
      return tzPart.replace(/^GMT/, 'UTC') || 'UTC+0';
    }
    if (tzPart) return tzPart;
  } catch {
    // Fallback below
  }
  const offsetMin = -date.getTimezoneOffset();
  const sign = offsetMin >= 0 ? '+' : '-';
  const absMin = Math.abs(offsetMin);
  const hh = String(Math.floor(absMin / 60)).padStart(2, '0');
  const mm = String(absMin % 60).padStart(2, '0');
  return `UTC${sign}${hh}:${mm}`;
}

function getTimeZoneLongName(date: Date, timeZone: string): string {
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone,
      timeZoneName: 'long',
    }).formatToParts(date);
    const val = parts.find((p) => p.type === 'timeZoneName')?.value;
    if (val) return val;
  } catch {
    // Ignore
  }
  return timeZone;
}

export function formatHijriDate(date: Date, timeZone?: string): string {
  const calendars = ['en-u-ca-islamic-umalqura', 'en-u-ca-islamic-civil', 'en-u-ca-islamic'];
  for (const locale of calendars) {
    try {
      const formatted = new Intl.DateTimeFormat(locale, {
        ...(timeZone ? {timeZone} : {}),
        day: 'numeric',
        month: 'long',
        year: 'numeric',
      }).format(date);
      if (formatted && !/invalid/i.test(formatted)) {
        return formatted.replace(/\bAH\b/i, 'AH').trim();
      }
    } catch {
      // Try next calendar identifier
    }
  }
  return 'Hijri calendar unavailable';
}

function computeDayAndWeekOfYear(date: Date): {
  dayOfYear: number;
  weekOfYear: number;
  daysRemainingInYear: number;
} {
  const startOfYear = new Date(date.getFullYear(), 0, 1);
  const diffMs = date.getTime() - startOfYear.getTime();
  const dayOfYear = Math.floor(diffMs / 86400000) + 1;
  const isLeap =
    (date.getFullYear() % 4 === 0 && date.getFullYear() % 100 !== 0) ||
    date.getFullYear() % 400 === 0;
  const totalDays = isLeap ? 366 : 365;
  const weekOfYear = Math.ceil((dayOfYear + startOfYear.getDay()) / 7);
  return {
    dayOfYear,
    weekOfYear,
    daysRemainingInYear: Math.max(0, totalDays - dayOfYear),
  };
}

export function buildWorldClocks(now: Date = new Date()): WorldClockEntry[] {
  return DEFAULT_WORLD_CLOCK_CITIES.map((entry) => {
    try {
      const time12 = new Intl.DateTimeFormat('en-US', {
        timeZone: entry.timeZone,
        hour: '2-digit',
        minute: '2-digit',
        hour12: true,
      }).format(now);
      const time24 = new Intl.DateTimeFormat('en-GB', {
        timeZone: entry.timeZone,
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      }).format(now);
      const dayShort = new Intl.DateTimeFormat('en-US', {
        timeZone: entry.timeZone,
        weekday: 'short',
      }).format(now);
      return {
        city: entry.city,
        country: entry.country,
        timeZone: entry.timeZone,
        time12,
        time24,
        dayShort,
        utcOffset: getUtcOffsetString(now, entry.timeZone),
      };
    } catch {
      return {
        city: entry.city,
        country: entry.country,
        timeZone: entry.timeZone,
        time12: '--:--',
        time24: '--:--',
        dayShort: '---',
        utcOffset: 'UTC',
      };
    }
  });
}

export function buildTimeSnapshot(
  now: Date = new Date(),
  targetCity?: string,
  overrideTimeZone?: string,
  overrideTzName?: string
): TimeSnapshot {
  const localTz =
    Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  const tz = overrideTimeZone || localTz;

  let safeTz = tz;
  try {
    new Intl.DateTimeFormat('en-US', {timeZone: tz}).format(now);
  } catch {
    safeTz = localTz;
  }

  const time12 = new Intl.DateTimeFormat('en-US', {
    timeZone: safeTz,
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  }).format(now);

  const time24 = new Intl.DateTimeFormat('en-GB', {
    timeZone: safeTz,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(now);

  const seconds = new Intl.DateTimeFormat('en-GB', {
    timeZone: safeTz,
    second: '2-digit',
  })
    .format(now)
    .padStart(2, '0');

  const weekday = new Intl.DateTimeFormat('en-US', {
    timeZone: safeTz,
    weekday: 'long',
  }).format(now);

  const gregorianDate = new Intl.DateTimeFormat('en-US', {
    timeZone: safeTz,
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  }).format(now);

  const hijriDate = formatHijriDate(now, safeTz);
  const utcOffset = getUtcOffsetString(now, safeTz);
  const timeZoneName = overrideTzName || getTimeZoneLongName(now, safeTz);
  const {dayOfYear, weekOfYear, daysRemainingInYear} =
    computeDayAndWeekOfYear(now);

  return {
    ...(targetCity ? {targetCity} : {}),
    timeZone: safeTz,
    timeZoneName,
    utcOffset,
    time12,
    time24,
    seconds,
    weekday,
    gregorianDate,
    hijriDate,
    dayOfYear,
    weekOfYear,
    daysRemainingInYear,
    isoTimestamp: now.toISOString(),
    worldClocks: buildWorldClocks(now),
  };
}

export function formatTimeSpokenReply(
  snapshot: TimeSnapshot,
  query: ParsedTimeQuery,
  language: LanguageMode,
  userName?: string
): string {
  const cleanName = (userName || '').trim();
  const suffix =
    cleanName && cleanName.toLowerCase() !== 'dost' ? ` ${cleanName}` : '';

  if (query.focus === 'world_time' && snapshot.targetCity) {
    const city = snapshot.targetCity;
    if (language === 'english') {
      return `In ${city}, it is currently ${snapshot.time12} (${snapshot.weekday}, ${snapshot.utcOffset})${suffix}.`;
    }
    if (language === 'urdu') {
      return `${city} میں اس وقت ${snapshot.time12} بجے ہیں (${snapshot.weekday}، ${snapshot.utcOffset})۔`;
    }
    if (language === 'hindi') {
      return `${city} में अभी ${snapshot.time12} बज रहे हैं (${snapshot.weekday}, ${snapshot.utcOffset})${suffix}।`;
    }
    if (language === 'punjabi') {
      return `${city} vich is wele ${snapshot.time12} waje ne (${snapshot.weekday}, ${snapshot.utcOffset})${suffix}.`;
    }
    return `${city} mein is waqt ${snapshot.time12} baj rahe hain (${snapshot.weekday}, ${snapshot.utcOffset})${suffix}.`;
  }

  if (query.focus === 'hijri') {
    if (language === 'english') {
      return `Today's Islamic Hijri date is ${snapshot.hijriDate} (${snapshot.gregorianDate})${suffix}.`;
    }
    if (language === 'urdu') {
      return `آج کی اسلامی ہجری تاریخ ${snapshot.hijriDate} ہے اور انگریزی تاریخ ${snapshot.gregorianDate} ہے۔`;
    }
    if (language === 'hindi') {
      return `आज की इस्लामी हिजरी तारीख़ ${snapshot.hijriDate} है (${snapshot.gregorianDate})${suffix}।`;
    }
    if (language === 'punjabi') {
      return `Ajj di Islami tareekh ${snapshot.hijriDate} ae te angrezi tareekh ${snapshot.gregorianDate} ae${suffix}.`;
    }
    return `Aaj ki Islami Hijri tareekh ${snapshot.hijriDate} hai (${snapshot.gregorianDate})${suffix}.`;
  }

  if (query.focus === 'day') {
    const offset = query.dayOffset || 0;
    const shifted = new Date(Date.now() + offset * 86400000);
    const shiftedDay = shifted.toLocaleDateString('en-US', {
      weekday: 'long',
      month: 'long',
      day: 'numeric',
    });
    const labelEn =
      offset === 1
        ? 'Tomorrow is'
        : offset === -1
          ? 'Yesterday was'
          : offset === 2
            ? 'The day after tomorrow is'
            : 'Today is';
    const labelRom =
      offset === 1
        ? 'Kal'
        : offset === -1
          ? 'Kal (guzra hua din)'
          : offset === 2
            ? 'Parson'
            : 'Aaj';
    if (language === 'english') {
      return `${labelEn} ${shiftedDay}${suffix}.`;
    }
    if (language === 'urdu') {
      return `${offset === 1 ? 'کل' : offset === -1 ? 'کل گزرا ہوا دن' : 'آج'} ${shiftedDay} ہے۔`;
    }
    if (language === 'hindi') {
      return `${offset === 1 ? 'कल' : offset === -1 ? 'कल बीता हुआ दिन' : 'आज'} ${shiftedDay} है${suffix}।`;
    }
    if (language === 'punjabi') {
      return `${labelRom} ${shiftedDay} ae${suffix}.`;
    }
    return `${labelRom} ${shiftedDay} ${offset === -1 ? 'tha' : offset === 0 ? 'hai' : 'hoga'}${suffix}.`;
  }

  if (query.focus === 'date') {
    if (language === 'english') {
      return `Today is ${snapshot.gregorianDate}, and the Islamic Hijri date is ${snapshot.hijriDate}${suffix}.`;
    }
    if (language === 'urdu') {
      return `آج ${snapshot.gregorianDate} ہے، اور اسلامی تاریخ ${snapshot.hijriDate} ہے۔`;
    }
    if (language === 'hindi') {
      return `आज ${snapshot.gregorianDate} है, और इस्लामी तारीख़ ${snapshot.hijriDate} है${suffix}।`;
    }
    if (language === 'punjabi') {
      return `Ajj ${snapshot.gregorianDate} ae, te Islami tareekh ${snapshot.hijriDate} ae${suffix}.`;
    }
    return `Aaj ${snapshot.gregorianDate} hai, aur Islami tareekh ${snapshot.hijriDate} hai${suffix}.`;
  }

  if (query.focus === 'timezone' || query.focus === 'full') {
    if (language === 'english') {
      return `It is ${snapshot.time12} on ${snapshot.gregorianDate} (${snapshot.hijriDate}), timezone ${snapshot.timeZoneName} (${snapshot.utcOffset})${suffix}.`;
    }
    if (language === 'urdu') {
      return `اس وقت ${snapshot.time12} بجے ہیں، تاریخ ${snapshot.gregorianDate} اور اسلامی تاریخ ${snapshot.hijriDate} ہے (${snapshot.utcOffset})۔`;
    }
    if (language === 'hindi') {
      return `अभी ${snapshot.time12} बज रहे हैं, तारीख़ ${snapshot.gregorianDate} और इस्लामी तारीख़ ${snapshot.hijriDate} है (${snapshot.utcOffset})${suffix}।`;
    }
    if (language === 'punjabi') {
      return `Is wele ${snapshot.time12} waje ne, tareekh ${snapshot.gregorianDate} te Islami tareekh ${snapshot.hijriDate} ae (${snapshot.utcOffset})${suffix}.`;
    }
    return `Is waqt ${snapshot.time12} baj rahe hain, aaj ${snapshot.gregorianDate} aur Islami tareekh ${snapshot.hijriDate} hai (${snapshot.utcOffset})${suffix}.`;
  }

  // Default: concise time + day/date glance
  if (language === 'english') {
    return `It is ${snapshot.time12} right now on ${snapshot.weekday}, ${snapshot.gregorianDate}${suffix}.`;
  }
  if (language === 'urdu') {
    return `اس وقت ${snapshot.time12} بجے ہیں، آج ${snapshot.gregorianDate} ہے۔`;
  }
  if (language === 'hindi') {
    return `अभी ${snapshot.time12} बज रहे हैं, आज ${snapshot.gregorianDate} है${suffix}।`;
  }
  if (language === 'punjabi') {
    return `Is wele ${snapshot.time12} waje ne, ajj ${snapshot.gregorianDate} ae${suffix}.`;
  }
  return `Is waqt ${snapshot.time12} baj rahe hain, aaj ${snapshot.gregorianDate} hai${suffix}.`;
}

export interface ParsedWeatherQuery {
  city?: string;
  focus: WeatherFocus;
  days: number;
}

const WEATHER_TRIGGER_RE =
  /(?:\b(?:weather|mausam|mosam|mousam|temperature|temp|darja\s*hararat|forecast|barish|baarish|meenh|rain|raining|rainy|humidity|nami|wind\s*speed|hawa\s+ki\s+raftar|aqi|air\s+quality|pollution|smog|uv\s+index|sunrise|sunset|tulu|ghuroob|suraj\s+kab|sooraj\s+kab|garmi\s+kitni|sardi\s+kitni|thand\s+kitni)\b|موسم|بارش|درجہ\s*حرارت|سورج\s*کب|ہوا\s*کی\s*رفتار|سموگ|آلودگی|मौसम|बारिश|तापमान|सूरज\s*कब|प्रदूषण)/i;

export function parseWeatherQuery(rawText: string): ParsedWeatherQuery | null {
  const text = rawText.trim();
  if (!text) return null;

  if (!WEATHER_TRIGGER_RE.test(text)) {
    return null;
  }

  // Avoid catching songs/videos like "barish song play karo" or "mausam gana chalao"
  if (
    /\b(?:play|chalao|lagao|sunao|song|gana|gaana|music|video|naat|youtube)\b/i.test(
      text
    ) &&
    !/\b(?:weather|forecast|temperature|aqi|humidity|sunrise|sunset)\b/i.test(text)
  ) {
    return null;
  }

  const lower = text
    .toLowerCase()
    .replace(/^(?:hey\s+|ok\s+|okay\s+)?jarvis[\s,:-]*/i, '')
    .trim();

  // Detect focus
  let focus: WeatherFocus = 'current';
  if (/(?:\b(?:aqi|air\s+quality|pollution|smog|hawa\s+saaf)\b|سموگ|آلودگی|प्रदूषण)/i.test(text)) {
    focus = 'aqi';
  } else if (
    /(?:\b(?:sunrise|sunset|tulu|ghuroob|suraj\s+kab|sooraj\s+kab)\b|سورج\s*کب|सूरज\s*कब)/i.test(
      text
    )
  ) {
    focus = 'sun';
  } else if (/(?:\b(?:barish|baarish|meenh|rain|raining|rainy)\b|بارش|बारिश)/i.test(text)) {
    focus = 'rain';
  } else if (
    /(?:\b(?:hourly|har\s+ghante|ghante\s+ka|next\s+hours)\b)/i.test(lower)
  ) {
    focus = 'hourly';
  } else if (
    /(?:\b(?:forecast|kal\s+ka|tomorrow|week|hafta|hafte|5\s*days?|7\s*days?|aglay\s+din|aane\s+wale\s+din)\b|کل\s+کا\s+موسم|ہفتے|कल\s+का\s+मौसम)/i.test(
      text
    )
  ) {
    focus = 'forecast';
  }

  const days = /\b(?:7|seven|week|hafta|hafte|saat)\b/i.test(lower) ? 7 : 5;

  // 1. Try known world/Pakistani/South Asian cities first
  const known = findKnownCity(text);
  if (known) {
    return {city: known.name, focus, days};
  }

  // 2. Extract any other city name cleanly
  const cityExtractors = [
    /(?:weather|mausam|mosam|mousam|temperature|temp|forecast|aqi|air\s+quality|barish|rain|sunrise|sunset)\s+(?:in|of|at|for)\s+([a-z][a-z\s-]{1,28})/i,
    /^([a-z][a-z\s-]{1,24}?)\s+(?:ka|ki|ke|da|di|mein|me|main|vich)\s+(?:aaj\s+ka\s+|kal\s+ka\s+)?(?:weather|mausam|mosam|mousam|temperature|temp|forecast|aqi|air\s+quality|barish|baarish|rain|sunrise|sunset)/i,
    /^([a-z][a-z\s-]{1,24}?)\s+(?:weather|mausam|mosam|temperature|temp|forecast|aqi)\b/i,
  ];
  const stopWords = new Set([
    'aaj',
    'ajj',
    'abhi',
    'kal',
    'today',
    'tomorrow',
    'current',
    'local',
    'my',
    'our',
    'mera',
    'mere',
    'hamara',
    'hamare',
    'mujhe',
    'yahan',
    'idhar',
    'here',
    'what',
    'how',
    'kya',
    'kaisa',
    'kaisi',
    'ka',
    'ki',
    'ke',
    'da',
    'di',
    'de',
    'mein',
    'me',
    'main',
    'vich',
    'is',
    'are',
    'the',
    'a',
    'an',
    'in',
    'of',
    'at',
    'for',
    'tell',
    'show',
    'check',
    'give',
    'batao',
    'bata',
    'complete',
    'full',
    'sari',
    'puri',
    'live',
    '7',
    '5',
    'next',
    'this',
    'week',
    'weekly',
    'shehar',
    'city',
    'area',
    'location',
  ]);

  for (const pat of cityExtractors) {
    const m = lower.match(pat);
    if (m && m[1]) {
      const cleaned = m[1]
        .replace(
          /\b(?:kaisa|kaisi|hai|hoga|hogi|batao|bata|do|please|today|tomorrow|aaj|kal|right\s+now|now|7\s*days?|5\s*days?|forecast|weather|mausam)\b/gi,
          ''
        )
        .trim();
      const words = cleaned.toLowerCase().split(/\s+/).filter(Boolean);
      const hasStopWord = words.some((w) => stopWords.has(w));
      if (
        cleaned.length >= 3 &&
        words.length >= 1 &&
        words.length <= 3 &&
        !hasStopWord
      ) {
        const pretty = cleaned
          .split(/\s+/)
          .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
          .join(' ');
        return {city: pretty, focus, days};
      }
    }
  }

  return {focus, days};
}

export function formatWeatherSpokenReply(
  weather: WeatherPayload,
  focus: WeatherFocus,
  language: LanguageMode,
  userName?: string
): string {
  const cleanName = (userName || '').trim();
  const suffix =
    cleanName && cleanName.toLowerCase() !== 'dost' ? ` ${cleanName}` : '';
  const loc = weather.locationName;
  const c = weather.current;
  const temp = Math.round(c.tempC);
  const feels = Math.round(c.feelsLikeC);
  const hum = Math.round(c.humidity);
  const wind = Math.round(c.windKph);
  const rain = Math.round(c.rainChance);

  if (focus === 'aqi' && weather.airQuality) {
    const aq = weather.airQuality;
    if (language === 'english') {
      return `Air quality in ${loc} is ${aq.category} with AQI ${aq.aqi}${aq.dominantPollutant ? ` (dominant pollutant: ${aq.dominantPollutant.toUpperCase()})` : ''}${suffix}.`;
    }
    if (language === 'urdu') {
      return `${loc} میں ہوا کا معیار ${aq.category} ہے اور AQI ${aq.aqi} ہے۔`;
    }
    if (language === 'hindi') {
      return `${loc} में हवा की गुणवत्ता ${aq.category} है और AQI ${aq.aqi} है${suffix}।`;
    }
    if (language === 'punjabi') {
      return `${loc} vich hawa da AQI ${aq.aqi} (${aq.category}) ae${suffix}.`;
    }
    return `${loc} mein air quality ${aq.category} hai aur AQI ${aq.aqi} hai${aq.dominantPollutant ? ` (${aq.dominantPollutant.toUpperCase()})` : ''}${suffix}.`;
  }

  if (focus === 'sun' && weather.astronomy?.sunrise && weather.astronomy?.sunset) {
    const sr = weather.astronomy.sunrise;
    const ss = weather.astronomy.sunset;
    if (language === 'english') {
      return `In ${loc}, sunrise is at ${sr} and sunset is at ${ss}${suffix}.`;
    }
    if (language === 'urdu') {
      return `${loc} میں سورج طلوع ہونے کا وقت ${sr} اور غروب ہونے کا وقت ${ss} ہے۔`;
    }
    if (language === 'hindi') {
      return `${loc} में सूर्योदय ${sr} पर और सूर्यास्त ${ss} पर है${suffix}।`;
    }
    if (language === 'punjabi') {
      return `${loc} vich suraj ${sr} te niklega te ${ss} te doobega${suffix}.`;
    }
    return `${loc} mein aaj suraj ${sr} par nikla/niklega aur ${ss} par ghuroob hoga${suffix}.`;
  }

  if (focus === 'rain') {
    const tomorrow = weather.daily[1];
    const tomorrowRain = tomorrow ? Math.round(tomorrow.rainChance) : null;
    if (language === 'english') {
      return `In ${loc}, rain chance right now is ${rain}% (${c.condition}, ${temp}°C)${tomorrowRain !== null ? `, and tomorrow's rain chance is ${tomorrowRain}%` : ''}${suffix}.`;
    }
    if (language === 'urdu') {
      return `${loc} میں اس وقت بارش کا امکان ${rain} فیصد ہے (${temp} ڈگری، ${c.condition})${tomorrowRain !== null ? ` اور کل بارش کا امکان ${tomorrowRain} فیصد ہے` : ''}۔`;
    }
    if (language === 'hindi') {
      return `${loc} में अभी बारिश की संभावना ${rain}% है (${temp}°C, ${c.condition})${tomorrowRain !== null ? ` और कल ${tomorrowRain}% संभावना है` : ''}${suffix}।`;
    }
    if (language === 'punjabi') {
      return `${loc} vich hunne meenh da chance ${rain}% ae (${temp}°C)${tomorrowRain !== null ? ` te kal ${tomorrowRain}% chance ae` : ''}${suffix}.`;
    }
    return `${loc} mein is waqt barish ka chance ${rain}% hai (${temp}°C, ${c.condition})${tomorrowRain !== null ? `, aur kal barish ka chance ${tomorrowRain}% hai` : ''}${suffix}.`;
  }

  if (focus === 'forecast' && weather.daily.length > 1) {
    const tom = weather.daily[1];
    if (language === 'english') {
      return `${loc} is currently ${temp}°C (${c.condition}). Tomorrow expects ${tom.condition} with highs of ${Math.round(tom.maxTempC)}°C, lows of ${Math.round(tom.minTempC)}°C, and ${Math.round(tom.rainChance)}% rain chance${suffix}.`;
    }
    if (language === 'urdu') {
      return `${loc} میں اس وقت درجہ حرارت ${temp} ڈگری (${c.condition}) ہے۔ کل موسم ${tom.condition} رہے گا، زیادہ سے زیادہ ${Math.round(tom.maxTempC)} اور کم سے کم ${Math.round(tom.minTempC)} ڈگری۔`;
    }
    if (language === 'hindi') {
      return `${loc} में अभी ${temp}°C (${c.condition}) है। कल ${tom.condition} रहेगा, अधिकतम ${Math.round(tom.maxTempC)}°C और न्यूनतम ${Math.round(tom.minTempC)}°C${suffix}।`;
    }
    if (language === 'punjabi') {
      return `${loc} vich hunne ${temp}°C (${c.condition}) ae. Kal ${tom.condition} rahega, max ${Math.round(tom.maxTempC)}°C te min ${Math.round(tom.minTempC)}°C${suffix}.`;
    }
    return `${loc} mein is waqt ${temp}°C (${c.condition}) hai. Kal ${tom.condition} rahega — max ${Math.round(tom.maxTempC)}°C, min ${Math.round(tom.minTempC)}°C aur barish ka chance ${Math.round(tom.rainChance)}% hai${suffix}.`;
  }

  const aqiNote = weather.airQuality
    ? `, AQI ${weather.airQuality.aqi}`
    : '';
  if (language === 'english') {
    return `In ${loc}, it is ${temp}°C (feels like ${feels}°C) and ${c.condition}. Humidity is ${hum}%, wind ${wind} km/h, rain chance ${rain}%${aqiNote}${suffix}.`;
  }
  if (language === 'urdu') {
    return `${loc} میں اس وقت درجہ حرارت ${temp} ڈگری سینٹی گریڈ ہے اور موسم ${c.condition} ہے۔ نمی ${hum} فیصد، ہوا ${wind} کلومیٹر فی گھنٹہ اور بارش کا امکان ${rain} فیصد ہے${aqiNote}۔`;
  }
  if (language === 'hindi') {
    return `${loc} में अभी तापमान ${temp}°C (महसूस ${feels}°C) और मौसम ${c.condition} है। नमी ${hum}%, हवा ${wind} किमी/घंटा और बारिश की संभावना ${rain}% है${aqiNote}${suffix}।`;
  }
  if (language === 'punjabi') {
    return `${loc} vich is wele ${temp}°C (mehsoos ${feels}°C) te mausam ${c.condition} ae. Nami ${hum}%, hawa ${wind} km/h te meenh da chance ${rain}% ae${aqiNote}${suffix}.`;
  }
  return `${loc} mein is waqt ${temp}°C (feels like ${feels}°C) aur mausam ${c.condition} hai. Humidity ${hum}%, hawa ${wind} km/h aur barish ka chance ${rain}% hai${aqiNote}${suffix}.`;
}
