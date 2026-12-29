/**
 * 0ms Local Personal AI Assistant Tools (works offline & on slow 2G/3G networks).
 * Covers:
 * - Natural English / Roman Urdu / Urdu math & percentage calculations
 * - Everyday unit conversions (distance, weight, temperature, height, time, data)
 * - Quick utility tools (coin flip, dice roll, random number)
 * - Smart Personal Daily Briefing composer (time, Hijri date, alarms, tasks, notes, battery)
 */

import type {AlarmItem, LanguageMode, SavedNote, TaskItem} from '../types.ts';
import {buildTimeSnapshot} from './timeWeatherEngine.ts';

export interface LocalCalculationResult {
  expression: string;
  valueLabel: string;
  result: string;
  reply: string;
}

function formatNumberClean(n: number): string {
  if (!Number.isFinite(n)) return '0';
  if (Math.abs(n - Math.round(n)) < 1e-6) {
    return Math.round(n).toLocaleString('en-US');
  }
  return Number(n.toFixed(2)).toLocaleString('en-US');
}

/**
 * Parses everyday spoken math & percentages like:
 * - "2500 ka 15 percent kitna hota hai"
 * - "15% of 2500"
 * - "450 guna 12" / "450 times 12" / "450 * 12"
 * - "15000 divide by 3" / "850 plus 420" / "1200 minus 350"
 */
export function evaluateSpokenMath(
  rawText: string,
  language: LanguageMode = 'roman-urdu'
): LocalCalculationResult | null {
  const text = rawText
    .toLowerCase()
    .replace(/,/g, '')
    .replace(/\b(?:jarvis|hey|ok|okay|please|batao|bata\s+do|kitna\s+hota\s+hai|kitna\s+banta\s+hai|kya\s+hoga|calculate|hisab|hisaab|karo|what\s+is|how\s+much\s+is)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!text) return null;

  // 1. Percentage: "2500 ka 15 percent" OR "15 percent of 2500"
  const pctRoman = text.match(/(\d+(?:\.\d+)?)\s*(?:ka|ke|ki)\s*(\d+(?:\.\d+)?)\s*(?:%|percent|fisad|feesad)\b/i);
  const pctEng = text.match(/(\d+(?:\.\d+)?)\s*(?:%|percent|fisad|feesad)\s*(?:of|ka|ke)\s*(\d+(?:\.\d+)?)/i);
  if (pctRoman || pctEng) {
    const base = pctRoman ? Number(pctRoman[1]) : Number(pctEng![2]);
    const pct = pctRoman ? Number(pctRoman[2]) : Number(pctEng![1]);
    if (Number.isFinite(base) && Number.isFinite(pct)) {
      const result = (base * pct) / 100;
      const val = formatNumberClean(result);
      const expr = `${pct}% of ${formatNumberClean(base)}`;
      const reply =
        language === 'english'
          ? `${expr} is ${val}.`
          : language === 'urdu'
            ? `${formatNumberClean(base)} کا ${pct} فیصد ${val} ہوتا ہے۔`
            : `${formatNumberClean(base)} ka ${pct} percent ${val} hota hai.`;
      return {expression: expr, valueLabel: val, result: val, reply};
    }
  }

  // 2. Binary arithmetic with spoken operators (safe — NO eval!)
  const normalized = text
    .replace(/\b(?:plus|jama|add|aur)\b/gi, '+')
    .replace(/\b(?:minus|kam|ghatao|subtract)\b/gi, '-')
    .replace(/\b(?:times|multiplied\s+by|multiply\s+by|multiply|into|zarb|guna|x)\b/gi, '*')
    .replace(/\b(?:divided\s+by|divide\s+by|divide|taqseem|bata)\b/gi, '/')
    .replace(/\s+/g, ' ')
    .trim();

  const binMatch = normalized.match(/^(-?\d+(?:\.\d+)?)\s*([+\-*/])\s*(-?\d+(?:\.\d+)?)$/);
  if (!binMatch) return null;

  const a = Number(binMatch[1]);
  const op = binMatch[2];
  const b = Number(binMatch[3]);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  if (op === '/' && b === 0) return null;

  const ans =
    op === '+' ? a + b : op === '-' ? a - b : op === '*' ? a * b : a / b;
  const val = formatNumberClean(ans);
  const opSym = op === '*' ? '×' : op === '/' ? '÷' : op;
  const expr = `${formatNumberClean(a)} ${opSym} ${formatNumberClean(b)}`;
  const reply =
    language === 'english'
      ? `${expr} equals ${val}.`
      : language === 'urdu'
        ? `${expr} کا جواب ${val} ہے۔`
        : `${expr} ka jawab ${val} hai.`;
  return {expression: expr, valueLabel: val, result: val, reply};
}

/**
 * Everyday unit conversions (distance, mass, temperature, length, time, storage).
 */
export function evaluateUnitConversion(
  rawText: string,
  language: LanguageMode = 'roman-urdu'
): LocalCalculationResult | null {
  const m = rawText
    .toLowerCase()
    .replace(/,/g, '')
    .match(
      /(-?\d+(?:\.\d+)?)\s*(km|kilometer|kilometers|kilometre|m|meter|meters|metre|miles?|mi|ft|feet|foot|inch|inches|in|cm|centimeter|kg|kilogram|kilograms|kilo|g|gram|grams|lb|lbs|pounds?|c|celsius|centigrade|f|fahrenheit|hours?|hr|hrs|ghante|minutes?|min|mins|gb|mb)\s*(?:to|in|into|mein\s+kitne|me\s+kitne|mein|me|kitne)\s*(km|kilometer|kilometers|kilometre|m|meter|meters|metre|miles?|mi|ft|feet|foot|inch|inches|in|cm|centimeter|kg|kilogram|kilograms|kilo|g|gram|grams|lb|lbs|pounds?|c|celsius|centigrade|f|fahrenheit|hours?|hr|hrs|ghante|minutes?|min|mins|gb|mb)\b/i
    );
  if (!m) return null;

  const val = Number(m[1]);
  if (!Number.isFinite(val)) return null;

  const canon = (u: string): string => {
    const s = u.toLowerCase();
    if (/^km|kilometer|kilometre/.test(s)) return 'km';
    if (/^mi|mile/.test(s)) return 'mi';
    if (/^m$|meter|metre/.test(s)) return 'm';
    if (/^ft|feet|foot/.test(s)) return 'ft';
    if (/^in|inch/.test(s)) return 'in';
    if (/^cm|centimeter/.test(s)) return 'cm';
    if (/^kg|kilogram|kilo/.test(s)) return 'kg';
    if (/^g$|gram/.test(s)) return 'g';
    if (/^lb|pound/.test(s)) return 'lb';
    if (/^c$|celsius|centigrade/.test(s)) return 'C';
    if (/^f$|fahrenheit/.test(s)) return 'F';
    if (/^hr|hour|ghante/.test(s)) return 'hr';
    if (/^min|minute/.test(s)) return 'min';
    if (s === 'gb') return 'GB';
    if (s === 'mb') return 'MB';
    return s;
  };

  const from = canon(m[2]);
  const to = canon(m[3]);
  if (from === to) return null;

  let out: number | null = null;
  if (from === 'km' && to === 'm') out = val * 1000;
  else if (from === 'm' && to === 'km') out = val / 1000;
  else if (from === 'km' && to === 'mi') out = val * 0.621371;
  else if (from === 'mi' && to === 'km') out = val * 1.60934;
  else if (from === 'ft' && to === 'cm') out = val * 30.48;
  else if (from === 'cm' && to === 'ft') out = val / 30.48;
  else if (from === 'ft' && to === 'in') out = val * 12;
  else if (from === 'in' && to === 'cm') out = val * 2.54;
  else if (from === 'cm' && to === 'in') out = val / 2.54;
  else if (from === 'kg' && to === 'g') out = val * 1000;
  else if (from === 'g' && to === 'kg') out = val / 1000;
  else if (from === 'kg' && to === 'lb') out = val * 2.20462;
  else if (from === 'lb' && to === 'kg') out = val / 2.20462;
  else if (from === 'C' && to === 'F') out = (val * 9) / 5 + 32;
  else if (from === 'F' && to === 'C') out = ((val - 32) * 5) / 9;
  else if (from === 'hr' && to === 'min') out = val * 60;
  else if (from === 'min' && to === 'hr') out = val / 60;
  else if (from === 'GB' && to === 'MB') out = val * 1024;
  else if (from === 'MB' && to === 'GB') out = val / 1024;

  if (out === null) return null;
  const formatted = formatNumberClean(out);
  const displayFrom = from === 'C' ? '°C' : from === 'F' ? '°F' : from;
  const displayTo = to === 'C' ? '°C' : to === 'F' ? '°F' : to;
  const expr = `${formatNumberClean(val)} ${displayFrom} → ${displayTo}`;
  const valueLabel = `${formatted} ${displayTo}`;
  const reply =
    language === 'english'
      ? `${formatNumberClean(val)} ${displayFrom} is ${valueLabel}.`
      : language === 'urdu'
        ? `${formatNumberClean(val)} ${displayFrom} برابر ہے ${valueLabel} کے۔`
        : `${formatNumberClean(val)} ${displayFrom} mein ${valueLabel} hote hain.`;

  return {expression: expr, valueLabel, result: valueLabel, reply};
}

/**
 * Composes a crisp, natural spoken Personal Daily Briefing combining live time,
 * Gregorian & Hijri date, battery, active alarms, pending tasks, and recent notes.
 */
export function buildDailyBriefingReply(params: {
  language: LanguageMode;
  userName?: string;
  timeLabel?: string;
  dateLabel?: string;
  hijriDateLabel?: string;
  batteryPercent?: number | null;
  batteryLevel?: number | null;
  batteryCharging?: boolean | null;
  activeAlarmCount?: number;
  nextAlarmLabel?: string;
  pendingTaskCount?: number;
  topTaskTitle?: string;
  noteCount?: number;
  alarms?: AlarmItem[];
  tasks?: TaskItem[];
  notes?: SavedNote[];
}): string {
  const snap =
    !params.timeLabel || !params.dateLabel
      ? buildTimeSnapshot(new Date())
      : null;
  const language = params.language;
  const userName = params.userName || '';
  const timeLabel = params.timeLabel || snap?.time12 || '';
  const dateLabel = params.dateLabel || snap?.gregorianDate || '';
  const hijriDateLabel = params.hijriDateLabel ?? snap?.hijriDate ?? '';
  const rawBattery =
    params.batteryPercent !== undefined
      ? params.batteryPercent
      : params.batteryLevel;
  const batteryPercent =
    typeof rawBattery === 'number' && Number.isFinite(rawBattery) && rawBattery >= 0
      ? rawBattery > 0 && rawBattery <= 1
        ? Math.round(rawBattery * 100)
        : Math.round(rawBattery)
      : null;

  const enabledAlarms = (params.alarms || []).filter((a) => a.enabled);
  const activeAlarmCount =
    params.activeAlarmCount !== undefined
      ? params.activeAlarmCount
      : enabledAlarms.length;
  const nextAlarmLabel =
    params.nextAlarmLabel ||
    (enabledAlarms[0]
      ? `${enabledAlarms[0].time24}${enabledAlarms[0].label ? ` (${enabledAlarms[0].label})` : ''}`
      : undefined);

  const pendingTasks = (params.tasks || []).filter((t) => !t.done);
  const pendingTaskCount =
    params.pendingTaskCount !== undefined
      ? params.pendingTaskCount
      : pendingTasks.length;
  const topTaskTitle = params.topTaskTitle || pendingTasks[0]?.title;
  const noteCount =
    params.noteCount !== undefined
      ? params.noteCount
      : (params.notes || []).length;

  const addr = userName.trim() ? ` ${userName.trim()}` : '';
  const batText =
    typeof batteryPercent === 'number' && batteryPercent >= 0
      ? ` Battery ${batteryPercent}%${params.batteryCharging ? ' (charging)' : ''} hai.`
      : '';

  if (language === 'english') {
    const parts: string[] = [
      `Hello${addr}, here is your daily briefing.`,
      `It is ${timeLabel} on ${dateLabel}${hijriDateLabel ? ` (${hijriDateLabel})` : ''}.`,
    ];
    if (activeAlarmCount > 0) {
      parts.push(
        `You have ${activeAlarmCount} active alarm${activeAlarmCount > 1 ? 's' : ''}${nextAlarmLabel ? `, next at ${nextAlarmLabel}` : ''}.`
      );
    }
    if (pendingTaskCount > 0) {
      parts.push(
        `You have ${pendingTaskCount} pending task${pendingTaskCount > 1 ? 's' : ''}${topTaskTitle ? `, starting with "${topTaskTitle}"` : ''}.`
      );
    } else {
      parts.push('All your tasks are clear right now.');
    }
    if (noteCount > 0) {
      parts.push(`You also have ${noteCount} saved note${noteCount > 1 ? 's' : ''}.`);
    }
    if (typeof batteryPercent === 'number' && batteryPercent >= 0) {
      parts.push(`Battery is at ${batteryPercent} percent.`);
    }
    return parts.join(' ');
  }

  if (language === 'urdu') {
    const parts: string[] = [
      `السلام علیکم${addr}، یہ رہی آج کی بریفنگ۔`,
      `اس وقت ${timeLabel} بجے ہیں اور آج ${dateLabel}${hijriDateLabel ? ` (${hijriDateLabel})` : ''} ہے۔`,
    ];
    if (activeAlarmCount > 0) {
      parts.push(`آپ کے ${activeAlarmCount} الارم آن ہیں۔`);
    }
    if (pendingTaskCount > 0) {
      parts.push(
        `آپ کے ${pendingTaskCount} کام باقی ہیں${topTaskTitle ? `، جن میں پہلے "${topTaskTitle}" ہے` : ''}۔`
      );
    } else {
      parts.push('آپ کی ٹاسک لسٹ ابھی بالکل کلیئر ہے۔');
    }
    if (typeof batteryPercent === 'number' && batteryPercent >= 0) {
      parts.push(`فون کی بیٹری ${batteryPercent} فیصد ہے۔`);
    }
    return parts.join(' ');
  }

  // Roman Urdu / Hindi / Punjabi natural briefing
  const parts: string[] = [
    `Assalam o Alaikum${addr}, yeh rahi aapki daily briefing.`,
    `Abhi ${timeLabel} baj rahe hain aur aaj ${dateLabel}${hijriDateLabel ? ` (${hijriDateLabel})` : ''} hai.`,
  ];
  if (activeAlarmCount > 0) {
    parts.push(
      `Aapke ${activeAlarmCount} alarm active hain${nextAlarmLabel ? ` (agla ${nextAlarmLabel} par)` : ''}.`
    );
  }
  if (pendingTaskCount > 0) {
    parts.push(
      `Aapke ${pendingTaskCount} pending tasks hain${topTaskTitle ? `, sabse pehle "${topTaskTitle}"` : ''}.`
    );
  } else {
    parts.push('Aapki task list abhi bilkul clear hai.');
  }
  if (noteCount > 0) {
    parts.push(`${noteCount} notes saved hain.`);
  }
  if (batText) {
    parts.push(batText.trim());
  }
  return parts.join(' ');
}
