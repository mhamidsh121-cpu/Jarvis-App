/**
 * Personal Life Management, Daily Wellness, IF-THIS-THEN-THAT Automation,
 * and Command Frequency Learning Engine (Sections 4, 6, 11, 15).
 * Pure TypeScript so every calculation, date match, streak, and trigger is unit-tested.
 */

export interface CalendarEventItem {
  id: string;
  title: string;
  dateIso: string; // YYYY-MM-DD
  time24?: string; // HH:MM
  category: 'appointment' | 'meeting' | 'birthday' | 'important';
  notes?: string;
}

export interface ShoppingItem {
  id: string;
  name: string;
  qty?: string;
  checked: boolean;
  createdAt: string;
}

export interface HabitGoalItem {
  id: string;
  title: string;
  category: 'habit' | 'goal';
  targetPerDay: number;
  completedToday: number;
  streak: number;
  lastDateIso: string;
}

export interface MedicationReminderItem {
  id: string;
  name: string;
  time24: string;
  takenDateIso?: string;
}

export interface WellnessState {
  waterGlassesToday: number;
  waterGoalGlasses: number;
  waterDateIso: string;
  stepsToday: number;
  stepsGoal: number;
  sleepScheduleTime24: string;
  exerciseTime24: string;
  medicationReminders: MedicationReminderItem[];
  wellnessNotes: Array<{id: string; text: string; createdAt: string}>;
}

export type AutomationTriggerType = 'voice' | 'time' | 'battery_low';

export interface AutomationActionStep {
  kind:
    | 'daily_briefing'
    | 'live_weather'
    | 'flashlight_on'
    | 'flashlight_off'
    | 'pocket_mode'
    | 'eye_comfort'
    | 'timer_minutes'
    | 'announce';
  value?: string;
}

export interface SmartAutomationRule {
  id: string;
  name: string;
  enabled: boolean;
  triggerType: AutomationTriggerType;
  triggerValue: string; // voice phrase OR "HH:MM" OR battery % like "20"
  actions: AutomationActionStep[];
}

export interface CommandHistoryEntry {
  id: string;
  command: string;
  source: 'voice' | 'text';
  at: number;
}

export interface SearchHistoryEntry {
  id: string;
  query: string;
  kind: 'web' | 'wiki' | 'currency' | 'news';
  summary?: string;
  at: number;
}

export function getLocalDateIso(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function createDefaultWellnessState(todayIso = getLocalDateIso()): WellnessState {
  return {
    waterGlassesToday: 0,
    waterGoalGlasses: 8,
    waterDateIso: todayIso,
    stepsToday: 0,
    stepsGoal: 6000,
    sleepScheduleTime24: '23:00',
    exerciseTime24: '07:30',
    medicationReminders: [],
    wellnessNotes: [],
  };
}

export const DEFAULT_SMART_AUTOMATIONS: SmartAutomationRule[] = [
  {
    id: 'auto-morning-routine',
    name: 'Morning Routine',
    enabled: true,
    triggerType: 'voice',
    triggerValue: 'morning routine',
    actions: [
      {kind: 'daily_briefing'},
      {kind: 'live_weather'},
    ],
  },
  {
    id: 'auto-low-battery',
    name: 'Low Battery Saver (≤ 20%)',
    enabled: true,
    triggerType: 'battery_low',
    triggerValue: '20',
    actions: [
      {kind: 'eye_comfort'},
      {
        kind: 'announce',
        value: 'Battery 20 percent se kam ho gayi hai, charger laga lein.',
      },
    ],
  },
  {
    id: 'auto-night-winddown',
    name: 'Night Sleep Reminder (11:00 PM)',
    enabled: false,
    triggerType: 'time',
    triggerValue: '23:00',
    actions: [
      {kind: 'eye_comfort'},
      {
        kind: 'announce',
        value: 'Raat ke 11 baj gaye hain — achi neend ke liye screen off karne ka waqt hai.',
      },
    ],
  },
];

export function logWaterGlasses(
  state: WellnessState,
  deltaGlasses: number,
  todayIso = getLocalDateIso()
): WellnessState {
  const baseCount = state.waterDateIso === todayIso ? state.waterGlassesToday : 0;
  return {
    ...state,
    waterDateIso: todayIso,
    waterGlassesToday: Math.max(0, Math.min(30, baseCount + deltaGlasses)),
  };
}

export function logSteps(
  state: WellnessState,
  addSteps: number,
  todayIso = getLocalDateIso()
): WellnessState {
  const baseSteps = state.waterDateIso === todayIso ? state.stepsToday : 0;
  return {
    ...state,
    waterDateIso: todayIso,
    stepsToday: Math.max(0, Math.min(100000, baseSteps + addSteps)),
  };
}

export function checkInHabitOrGoal(
  items: HabitGoalItem[],
  id: string,
  todayIso = getLocalDateIso()
): HabitGoalItem[] {
  return items.map((item) => {
    if (item.id !== id) return item;
    const isSameDay = item.lastDateIso === todayIso;
    const nextCount = isSameDay ? item.completedToday + 1 : 1;
    const reachedNow =
      nextCount === item.targetPerDay ||
      (!isSameDay && item.targetPerDay <= 1);
    return {
      ...item,
      completedToday: nextCount,
      lastDateIso: todayIso,
      streak: reachedNow ? item.streak + 1 : item.streak,
    };
  });
}

/**
 * Returns upcoming events & annual birthdays within the next `daysAhead` days.
 */
export function getUpcomingEventsAndBirthdays(
  events: CalendarEventItem[],
  today: Date = new Date(),
  daysAhead = 7
): Array<CalendarEventItem & {daysUntil: number}> {
  const startOfDay = new Date(
    today.getFullYear(),
    today.getMonth(),
    today.getDate()
  ).getTime();
  const dayMs = 24 * 60 * 60 * 1000;
  const results: Array<CalendarEventItem & {daysUntil: number}> = [];

  for (const ev of events) {
    const parts = ev.dateIso.split('-').map(Number);
    if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) continue;
    const [y, m, d] = parts;
    let targetDate = new Date(y, m - 1, d);
    // Birthdays recur annually on the same month/day
    if (ev.category === 'birthday') {
      targetDate = new Date(today.getFullYear(), m - 1, d);
      if (targetDate.getTime() < startOfDay) {
        targetDate = new Date(today.getFullYear() + 1, m - 1, d);
      }
    }
    const diffDays = Math.round((targetDate.getTime() - startOfDay) / dayMs);
    if (diffDays >= 0 && diffDays <= daysAhead) {
      results.push({...ev, daysUntil: diffDays});
    }
  }

  return results.sort((a, b) => a.daysUntil - b.daysUntil);
}

/**
 * Evaluates time-based and battery-based IF-THIS-THEN-THAT automations cleanly.
 * Returns only rules that should fire RIGHT NOW and haven't fired in the current window.
 */
export function evaluateScheduledAutomations(params: {
  rules: SmartAutomationRule[];
  now: Date;
  batteryPercent: number | null;
  firedKeys: Set<string>;
}): Array<{rule: SmartAutomationRule; triggerKey: string}> {
  const {rules, now, batteryPercent, firedKeys} = params;
  const dateIso = getLocalDateIso(now);
  const hhmm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  const due: Array<{rule: SmartAutomationRule; triggerKey: string}> = [];

  for (const rule of rules) {
    if (!rule.enabled) continue;
    if (rule.triggerType === 'time') {
      if (rule.triggerValue.trim() === hhmm) {
        const key = `${rule.id}:time:${dateIso}:${hhmm}`;
        if (!firedKeys.has(key)) {
          due.push({rule, triggerKey: key});
        }
      }
    } else if (rule.triggerType === 'battery_low') {
      const threshold = Number(rule.triggerValue);
      if (
        batteryPercent !== null &&
        Number.isFinite(threshold) &&
        batteryPercent > 0 &&
        batteryPercent <= threshold
      ) {
        const key = `${rule.id}:bat:${dateIso}:${threshold}`;
        if (!firedKeys.has(key)) {
          due.push({rule, triggerKey: key});
        }
      }
    }
  }

  return due;
}

/**
 * Learns frequently repeated user commands so Jarvis can surface smart automation suggestions.
 */
export function computeFrequentCommands(
  history: CommandHistoryEntry[],
  limit = 5
): Array<{command: string; count: number}> {
  const counts = new Map<string, {display: string; count: number}>();
  for (const h of history) {
    const norm = h.command.trim().toLowerCase().replace(/\s+/g, ' ');
    if (norm.length < 3) continue;
    const prev = counts.get(norm);
    if (prev) {
      prev.count += 1;
    } else {
      counts.set(norm, {display: h.command.trim(), count: 1});
    }
  }
  return Array.from(counts.values())
    .sort((a, b) => b.count - a.count)
    .slice(0, limit)
    .map((v) => ({command: v.display, count: v.count}));
}
