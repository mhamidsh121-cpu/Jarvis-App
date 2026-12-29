import React, {useState} from 'react';
import {
  Activity,
  Calendar,
  Check,
  Droplets,
  Flame,
  Footprints,
  Info,
  Pill,
  Play,
  Plus,
  ShoppingCart,
  Trash2,
  Zap,
} from 'lucide-react';
import {
  AutomationTriggerType,
  CalendarEventItem,
  getLocalDateIso,
  getUpcomingEventsAndBirthdays,
  HabitGoalItem,
  ShoppingItem,
  SmartAutomationRule,
  WellnessState,
} from '../utils/lifeWellnessEngine';

interface LifeWellnessViewProps {
  calendarEvents: CalendarEventItem[];
  shoppingList: ShoppingItem[];
  habits: HabitGoalItem[];
  wellness: WellnessState;
  automations: SmartAutomationRule[];
  onAddCalendarEvent: (ev: Omit<CalendarEventItem, 'id'>) => void;
  onDeleteCalendarEvent: (id: string) => void;
  onAddShoppingItem: (name: string, qty?: string) => void;
  onToggleShoppingItem: (id: string) => void;
  onDeleteShoppingItem: (id: string) => void;
  onClearCheckedShopping: () => void;
  onAddHabit: (title: string, category: 'habit' | 'goal', targetPerDay: number) => void;
  onCheckInHabit: (id: string) => void;
  onDeleteHabit: (id: string) => void;
  onLogWater: (delta: number) => void;
  onLogSteps: (addSteps: number) => void;
  onUpdateWellnessSchedule: (patch: Partial<WellnessState>) => void;
  onAddMedication: (name: string, time24: string) => void;
  onToggleMedicationTaken: (id: string) => void;
  onDeleteMedication: (id: string) => void;
  onToggleAutomation: (id: string) => void;
  onRunAutomation: (rule: SmartAutomationRule) => void;
  onAddAutomation: (rule: Omit<SmartAutomationRule, 'id'>) => void;
  onDeleteAutomation: (id: string) => void;
}

export const LifeWellnessView: React.FC<LifeWellnessViewProps> = ({
  calendarEvents,
  shoppingList,
  habits,
  wellness,
  automations,
  onAddCalendarEvent,
  onDeleteCalendarEvent,
  onAddShoppingItem,
  onToggleShoppingItem,
  onDeleteShoppingItem,
  onClearCheckedShopping,
  onAddHabit,
  onCheckInHabit,
  onDeleteHabit,
  onLogWater,
  onLogSteps,
  onUpdateWellnessSchedule,
  onAddMedication,
  onToggleMedicationTaken,
  onDeleteMedication,
  onToggleAutomation,
  onRunAutomation,
  onAddAutomation,
  onDeleteAutomation,
}) => {
  const [subTab, setSubTab] = useState<'planner' | 'automations' | 'wellness'>('planner');

  // Calendar form
  const [evTitle, setEvTitle] = useState('');
  const [evDate, setEvDate] = useState(() => getLocalDateIso());
  const [evTime, setEvTime] = useState('');
  const [evCategory, setEvCategory] =
    useState<CalendarEventItem['category']>('appointment');

  // Shopping form
  const [shopName, setShopName] = useState('');
  const [shopQty, setShopQty] = useState('');

  // Habit form
  const [habitTitle, setHabitTitle] = useState('');
  const [habitCat, setHabitCat] = useState<'habit' | 'goal'>('habit');

  // Automation form
  const [autoName, setAutoName] = useState('');
  const [autoTrigType, setAutoTrigType] = useState<AutomationTriggerType>('voice');
  const [autoTrigVal, setAutoTrigVal] = useState('');
  const [autoActionText, setAutoActionText] = useState('');

  // Medication form
  const [medName, setMedName] = useState('');
  const [medTime, setMedTime] = useState('09:00');

  const todayIso = getLocalDateIso();
  const upcoming = getUpcomingEventsAndBirthdays(calendarEvents, new Date(), 14);
  const waterCount = wellness.waterDateIso === todayIso ? wellness.waterGlassesToday : 0;
  const stepsCount = wellness.waterDateIso === todayIso ? wellness.stepsToday : 0;
  const waterPct = Math.min(100, Math.round((waterCount / Math.max(1, wellness.waterGoalGlasses)) * 100));
  const stepsPct = Math.min(100, Math.round((stepsCount / Math.max(1, wellness.stepsGoal)) * 100));

  return (
    <div className="space-y-4" data-testid="life-wellness-view">
      {/* Sub-navigation */}
      <div className="grid grid-cols-3 gap-1.5 rounded-2xl border border-[#0284C7]/15 dark:border-[#00D8FF]/15 bg-black/[0.03] dark:bg-[#040B16] p-1">
        {(
          [
            {id: 'planner', label: 'Life Planner', icon: <Calendar className="h-3.5 w-3.5" />},
            {id: 'automations', label: 'Automations', icon: <Zap className="h-3.5 w-3.5" />},
            {id: 'wellness', label: 'Wellness', icon: <Activity className="h-3.5 w-3.5" />},
          ] as const
        ).map((t) => (
          <button
            key={t.id}
            type="button"
            data-testid={`life-subtab-${t.id}`}
            onClick={() => setSubTab(t.id)}
            className={`flex min-h-[36px] items-center justify-center gap-1.5 rounded-xl px-2 text-xs font-medium transition-colors cursor-pointer ${
              subTab === t.id
                ? 'bg-[#0284C7] dark:bg-[#00D8FF] text-white dark:text-[#031320] font-semibold'
                : 'text-[#475569] dark:text-[#7FAAC4] hover:bg-[#0284C7]/10'
            }`}
          >
            {t.icon}
            <span className="truncate">{t.label}</span>
          </button>
        ))}
      </div>

      {subTab === 'planner' && (
        <div className="space-y-4">
          {/* Upcoming Events & Birthdays */}
          {upcoming.length > 0 && (
            <div className="rounded-2xl border border-amber-500/30 bg-amber-500/10 p-3.5 space-y-2">
              <p className="text-xs font-semibold text-amber-800 dark:text-amber-200">
                Upcoming (Next 14 Days)
              </p>
              <div className="space-y-1.5">
                {upcoming.slice(0, 5).map((ev) => (
                  <div
                    key={ev.id}
                    className="flex items-center justify-between gap-2 text-xs text-[#0F172A] dark:text-[#E2F1FF]"
                  >
                    <span className="truncate font-medium">
                      {ev.category === 'birthday' ? '🎂 ' : '📅 '}
                      {ev.title}
                    </span>
                    <span className="shrink-0 font-mono text-[11px] text-amber-700 dark:text-amber-300">
                      {ev.daysUntil === 0
                        ? 'Today'
                        : ev.daysUntil === 1
                          ? 'Tomorrow'
                          : `In ${ev.daysUntil}d`}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Personal Calendar & Birthdays */}
          <section className="rounded-2xl border border-[#0284C7]/15 dark:border-[#00D8FF]/15 bg-white/75 dark:bg-[#08172B]/80 p-4 space-y-3">
            <div className="flex items-center gap-2">
              <Calendar className="h-4 w-4 text-[#0284C7] dark:text-[#00D8FF]" />
              <h3 className="text-sm font-semibold">Calendar, Appointments & Birthdays</h3>
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!evTitle.trim()) return;
                onAddCalendarEvent({
                  title: evTitle.trim(),
                  dateIso: evDate || todayIso,
                  time24: evTime || undefined,
                  category: evCategory,
                });
                setEvTitle('');
                setEvTime('');
              }}
              className="space-y-2"
            >
              <input
                type="text"
                value={evTitle}
                onChange={(e) => setEvTitle(e.target.value)}
                placeholder="Event, meeting, or birthday (e.g. Ammi Birthday)"
                className="w-full min-h-[40px] rounded-xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#040B16] px-3 text-xs focus:border-[#0284C7] focus:outline-none"
              />
              <div className="grid grid-cols-3 gap-2">
                <input
                  type="date"
                  value={evDate}
                  onChange={(e) => setEvDate(e.target.value)}
                  className="min-h-[38px] rounded-xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#040B16] px-2 text-xs"
                />
                <input
                  type="time"
                  value={evTime}
                  onChange={(e) => setEvTime(e.target.value)}
                  className="min-h-[38px] rounded-xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#040B16] px-2 text-xs"
                />
                <select
                  value={evCategory}
                  onChange={(e) =>
                    setEvCategory(e.target.value as CalendarEventItem['category'])
                  }
                  className="min-h-[38px] rounded-xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#040B16] px-2 text-xs"
                >
                  <option value="appointment">Appointment</option>
                  <option value="meeting">Meeting</option>
                  <option value="birthday">Birthday</option>
                  <option value="important">Important</option>
                </select>
              </div>
              <button
                type="submit"
                className="inline-flex min-h-[38px] w-full items-center justify-center gap-1.5 rounded-xl bg-[#0284C7] dark:bg-[#00D8FF] text-white dark:text-[#031320] text-xs font-semibold hover:opacity-90 cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Add to Calendar</span>
              </button>
            </form>

            {calendarEvents.length === 0 ? (
              <p className="text-xs text-[#64748B] dark:text-[#7FAAC4]">
                No calendar events yet. Add appointments, meetings, or birthdays above or by voice.
              </p>
            ) : (
              <div className="space-y-1.5 max-h-44 overflow-y-auto pr-1">
                {calendarEvents.map((ev) => (
                  <div
                    key={ev.id}
                    className="flex items-center justify-between gap-2 rounded-xl border border-black/[0.06] dark:border-white/[0.08] bg-black/[0.02] dark:bg-white/[0.03] px-3 py-2"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-medium truncate">{ev.title}</p>
                      <p className="text-[11px] text-[#64748B] dark:text-[#7FAAC4] font-mono">
                        {ev.dateIso}
                        {ev.time24 ? ` · ${ev.time24}` : ''} · {ev.category}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => onDeleteCalendarEvent(ev.id)}
                      aria-label={`Delete ${ev.title}`}
                      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[#64748B] hover:text-red-500 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Shopping List */}
          <section className="rounded-2xl border border-[#0284C7]/15 dark:border-[#00D8FF]/15 bg-white/75 dark:bg-[#08172B]/80 p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <ShoppingCart className="h-4 w-4 text-[#0284C7] dark:text-[#00D8FF]" />
                <h3 className="text-sm font-semibold">Shopping List ({shoppingList.length})</h3>
              </div>
              {shoppingList.some((i) => i.checked) && (
                <button
                  type="button"
                  onClick={onClearCheckedShopping}
                  className="text-[11px] font-medium text-[#0284C7] dark:text-[#7CEEFF] hover:underline cursor-pointer"
                >
                  Clear Checked
                </button>
              )}
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!shopName.trim()) return;
                onAddShoppingItem(shopName.trim(), shopQty.trim() || undefined);
                setShopName('');
                setShopQty('');
              }}
              className="flex gap-2"
            >
              <input
                type="text"
                value={shopName}
                onChange={(e) => setShopName(e.target.value)}
                placeholder="Item (e.g. Milk, Bread)"
                className="min-h-[38px] min-w-0 flex-1 rounded-xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#040B16] px-3 text-xs focus:border-[#0284C7] focus:outline-none"
              />
              <input
                type="text"
                value={shopQty}
                onChange={(e) => setShopQty(e.target.value)}
                placeholder="Qty"
                className="min-h-[38px] w-16 rounded-xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#040B16] px-2 text-xs focus:border-[#0284C7] focus:outline-none"
              />
              <button
                type="submit"
                aria-label="Add shopping item"
                className="flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-xl bg-[#0284C7] dark:bg-[#00D8FF] text-white dark:text-[#031320] cursor-pointer"
              >
                <Plus className="h-4 w-4" />
              </button>
            </form>
            {shoppingList.length === 0 ? (
              <p className="text-xs text-[#64748B] dark:text-[#7FAAC4]">
                Say &ldquo;Shopping list mein doodh add karo&rdquo; or add items above.
              </p>
            ) : (
              <div className="space-y-1.5 max-h-40 overflow-y-auto">
                {shoppingList.map((item) => (
                  <div
                    key={item.id}
                    className="flex items-center justify-between gap-2 rounded-xl border border-black/[0.06] dark:border-white/[0.08] bg-black/[0.02] dark:bg-white/[0.03] px-3 py-2"
                  >
                    <button
                      type="button"
                      onClick={() => onToggleShoppingItem(item.id)}
                      className="flex min-w-0 flex-1 items-center gap-2 text-left cursor-pointer"
                    >
                      <span
                        className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border ${
                          item.checked
                            ? 'border-emerald-500 bg-emerald-500 text-white'
                            : 'border-slate-400'
                        }`}
                      >
                        {item.checked && <Check className="h-3 w-3" />}
                      </span>
                      <span
                        className={`text-xs truncate ${
                          item.checked ? 'line-through opacity-55' : 'font-medium'
                        }`}
                      >
                        {item.name}
                        {item.qty ? ` (${item.qty})` : ''}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteShoppingItem(item.id)}
                      aria-label={`Remove ${item.name}`}
                      className="text-[#64748B] hover:text-red-500 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Habits & Goals */}
          <section className="rounded-2xl border border-[#0284C7]/15 dark:border-[#00D8FF]/15 bg-white/75 dark:bg-[#08172B]/80 p-4 space-y-3">
            <div className="flex items-center gap-2">
              <Flame className="h-4 w-4 text-amber-500" />
              <h3 className="text-sm font-semibold">Daily Habits & Personal Goals</h3>
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!habitTitle.trim()) return;
                onAddHabit(habitTitle.trim(), habitCat, 1);
                setHabitTitle('');
              }}
              className="flex gap-2"
            >
              <input
                type="text"
                value={habitTitle}
                onChange={(e) => setHabitTitle(e.target.value)}
                placeholder="e.g. Read 20 mins, Evening Walk"
                className="min-h-[38px] min-w-0 flex-1 rounded-xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#040B16] px-3 text-xs focus:border-[#0284C7] focus:outline-none"
              />
              <select
                value={habitCat}
                onChange={(e) => setHabitCat(e.target.value as 'habit' | 'goal')}
                className="min-h-[38px] rounded-xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#040B16] px-2 text-xs"
              >
                <option value="habit">Habit</option>
                <option value="goal">Goal</option>
              </select>
              <button
                type="submit"
                aria-label="Add habit or goal"
                className="flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-xl bg-[#0284C7] dark:bg-[#00D8FF] text-white dark:text-[#031320] cursor-pointer"
              >
                <Plus className="h-4 w-4" />
              </button>
            </form>

            {habits.length === 0 ? (
              <p className="text-xs text-[#64748B] dark:text-[#7FAAC4]">
                Track daily habits and goals with streak counters.
              </p>
            ) : (
              <div className="space-y-1.5">
                {habits.map((h) => {
                  const doneToday = h.lastDateIso === todayIso && h.completedToday >= h.targetPerDay;
                  return (
                    <div
                      key={h.id}
                      className="flex items-center justify-between gap-2 rounded-xl border border-black/[0.06] dark:border-white/[0.08] bg-black/[0.02] dark:bg-white/[0.03] px-3 py-2"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-medium truncate">{h.title}</p>
                        <p className="text-[11px] text-[#64748B] dark:text-[#7FAAC4]">
                          {h.category === 'goal' ? 'Goal' : 'Habit'} · Streak: {h.streak}d
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => onCheckInHabit(h.id)}
                          className={`min-h-[32px] rounded-lg px-2.5 text-[11px] font-semibold cursor-pointer ${
                            doneToday
                              ? 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-300'
                              : 'bg-[#0284C7]/15 dark:bg-[#00D8FF]/15 text-[#0369A1] dark:text-[#7CEEFF]'
                          }`}
                        >
                          {doneToday ? 'Done ✓' : 'Check-in'}
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteHabit(h.id)}
                          aria-label={`Delete ${h.title}`}
                          className="text-[#64748B] hover:text-red-500 cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      )}

      {subTab === 'automations' && (
        <div className="space-y-4">
          <section className="rounded-2xl border border-[#0284C7]/15 dark:border-[#00D8FF]/15 bg-white/75 dark:bg-[#08172B]/80 p-4 space-y-3">
            <div className="flex items-center gap-2">
              <Zap className="h-4 w-4 text-amber-500" />
              <h3 className="text-sm font-semibold">IF-THIS-THEN-THAT Smart Automations</h3>
            </div>
            <p className="text-xs text-[#64748B] dark:text-[#7FAAC4]">
              Say &ldquo;Jarvis, start my morning routine&rdquo; to announce time, date, weather, reminders, and tasks automatically.
            </p>
            <div className="space-y-2">
              {automations.map((rule) => (
                <div
                  key={rule.id}
                  className="rounded-xl border border-black/[0.06] dark:border-white/[0.08] bg-black/[0.02] dark:bg-white/[0.03] p-3 space-y-2"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-xs font-semibold truncate">{rule.name}</p>
                      <p className="text-[11px] text-[#64748B] dark:text-[#7FAAC4] font-mono">
                        IF {rule.triggerType}: {rule.triggerValue} → {rule.actions.map((a) => a.kind).join(' + ')}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => onRunAutomation(rule)}
                        title="Run workflow now"
                        className="inline-flex h-8 items-center gap-1 rounded-lg bg-[#0284C7]/15 dark:bg-[#00D8FF]/15 px-2.5 text-[11px] font-semibold text-[#0369A1] dark:text-[#7CEEFF] cursor-pointer"
                      >
                        <Play className="h-3 w-3" />
                        <span>Run</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onToggleAutomation(rule.id)}
                        className={`h-8 rounded-lg px-2.5 text-[11px] font-semibold cursor-pointer ${
                          rule.enabled
                            ? 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-300'
                            : 'bg-slate-500/15 text-slate-500'
                        }`}
                      >
                        {rule.enabled ? 'ON' : 'OFF'}
                      </button>
                      {!rule.id.startsWith('auto-') && (
                        <button
                          type="button"
                          onClick={() => onDeleteAutomation(rule.id)}
                          aria-label={`Delete ${rule.name}`}
                          className="text-[#64748B] hover:text-red-500 cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </section>

          <section className="rounded-2xl border border-[#0284C7]/15 dark:border-[#00D8FF]/15 bg-white/75 dark:bg-[#08172B]/80 p-4 space-y-2.5">
            <h4 className="text-xs font-semibold uppercase tracking-wider text-[#475569] dark:text-[#7FAAC4]">
              Create Custom Workflow Rule
            </h4>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!autoName.trim() || !autoTrigVal.trim()) return;
                onAddAutomation({
                  name: autoName.trim(),
                  enabled: true,
                  triggerType: autoTrigType,
                  triggerValue: autoTrigVal.trim(),
                  actions: [
                    {
                      kind: 'announce',
                      value:
                        autoActionText.trim() ||
                        `${autoName.trim()} workflow activated.`,
                    },
                  ],
                });
                setAutoName('');
                setAutoTrigVal('');
                setAutoActionText('');
              }}
              className="space-y-2"
            >
              <input
                type="text"
                value={autoName}
                onChange={(e) => setAutoName(e.target.value)}
                placeholder="Rule name (e.g. Tea Break Reminder)"
                className="w-full min-h-[38px] rounded-xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#040B16] px-3 text-xs"
              />
              <div className="grid grid-cols-2 gap-2">
                <select
                  value={autoTrigType}
                  onChange={(e) =>
                    setAutoTrigType(e.target.value as AutomationTriggerType)
                  }
                  className="min-h-[38px] rounded-xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#040B16] px-2 text-xs"
                >
                  <option value="voice">Voice Phrase</option>
                  <option value="time">Scheduled Time (HH:MM)</option>
                  <option value="battery_low">Battery Below (%)</option>
                </select>
                <input
                  type="text"
                  value={autoTrigVal}
                  onChange={(e) => setAutoTrigVal(e.target.value)}
                  placeholder={
                    autoTrigType === 'time'
                      ? '17:00'
                      : autoTrigType === 'battery_low'
                        ? '25'
                        : 'study time'
                  }
                  className="min-h-[38px] rounded-xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#040B16] px-3 text-xs"
                />
              </div>
              <input
                type="text"
                value={autoActionText}
                onChange={(e) => setAutoActionText(e.target.value)}
                placeholder="Voice announcement message when triggered"
                className="w-full min-h-[38px] rounded-xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#040B16] px-3 text-xs"
              />
              <button
                type="submit"
                className="inline-flex min-h-[38px] w-full items-center justify-center gap-1.5 rounded-xl bg-[#0284C7] dark:bg-[#00D8FF] text-white dark:text-[#031320] text-xs font-semibold cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Add Automation Rule</span>
              </button>
            </form>
          </section>
        </div>
      )}

      {subTab === 'wellness' && (
        <div className="space-y-4">
          {/* Honest Non-Medical Disclaimer */}
          <div className="flex items-start gap-2 rounded-2xl border border-sky-500/25 bg-sky-500/10 p-3 text-[11px] text-[#334155] dark:text-[#B8D8EE]">
            <Info className="h-4 w-4 shrink-0 text-[#0284C7] dark:text-[#00D8FF] mt-0.5" />
            <p>
              Optional personal wellness reminders only. Jarvis does not diagnose medical conditions or provide clinical advice.
            </p>
          </div>

          {/* Water Intake Card */}
          <section className="rounded-2xl border border-[#0284C7]/15 dark:border-[#00D8FF]/15 bg-white/75 dark:bg-[#08172B]/80 p-4 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Droplets className="h-4 w-4 text-sky-500" />
                <h3 className="text-sm font-semibold">Water Intake Today</h3>
              </div>
              <span className="font-mono text-xs font-semibold text-[#0284C7] dark:text-[#7CEEFF]">
                {waterCount} / {wellness.waterGoalGlasses} glasses
              </span>
            </div>
            <div className="h-2 w-full overflow-hidden rounded-full bg-black/10 dark:bg-white/10">
              <div
                className="h-full rounded-full bg-sky-500 transition-all"
                style={{width: `${waterPct}%`}}
              />
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                data-testid="wellness-add-water-btn"
                onClick={() => onLogWater(1)}
                className="flex-1 min-h-[38px] rounded-xl bg-[#0284C7] dark:bg-[#00D8FF] text-white dark:text-[#031320] text-xs font-semibold cursor-pointer"
              >
                +1 Glass
              </button>
              <button
                type="button"
                onClick={() => onLogWater(-1)}
                className="min-h-[38px] rounded-xl border border-black/10 dark:border-white/15 px-3 text-xs font-medium cursor-pointer"
              >
                -1
              </button>
            </div>
          </section>

          {/* Walking Goal Card */}
          <section className="rounded-2xl border border-[#0284C7]/15 dark:border-[#00D8FF]/15 bg-white/75 dark:bg-[#08172B]/80 p-4 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Footprints className="h-4 w-4 text-emerald-500" />
                <h3 className="text-sm font-semibold">Daily Walking Steps</h3>
              </div>
              <span className="font-mono text-xs font-semibold text-emerald-600 dark:text-emerald-300">
                {stepsCount.toLocaleString()} / {wellness.stepsGoal.toLocaleString()}
              </span>
            </div>
            <div className="h-2 w-full overflow-hidden rounded-full bg-black/10 dark:bg-white/10">
              <div
                className="h-full rounded-full bg-emerald-500 transition-all"
                style={{width: `${stepsPct}%`}}
              />
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => onLogSteps(500)}
                className="flex-1 min-h-[36px] rounded-xl border border-emerald-500/35 bg-emerald-500/10 text-xs font-semibold text-emerald-700 dark:text-emerald-300 cursor-pointer"
              >
                +500 Steps
              </button>
              <button
                type="button"
                onClick={() => onLogSteps(1000)}
                className="flex-1 min-h-[36px] rounded-xl border border-emerald-500/35 bg-emerald-500/10 text-xs font-semibold text-emerald-700 dark:text-emerald-300 cursor-pointer"
              >
                +1,000 Steps
              </button>
            </div>
          </section>

          {/* Sleep & Exercise Schedule + Medication Reminders */}
          <section className="rounded-2xl border border-[#0284C7]/15 dark:border-[#00D8FF]/15 bg-white/75 dark:bg-[#08172B]/80 p-4 space-y-3">
            <div className="grid grid-cols-2 gap-2">
              <label className="space-y-1">
                <span className="text-[11px] font-medium text-[#64748B] dark:text-[#7FAAC4]">
                  Sleep Reminder
                </span>
                <input
                  type="time"
                  value={wellness.sleepScheduleTime24}
                  onChange={(e) =>
                    onUpdateWellnessSchedule({sleepScheduleTime24: e.target.value})
                  }
                  className="w-full min-h-[38px] rounded-xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#040B16] px-2.5 text-xs"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[11px] font-medium text-[#64748B] dark:text-[#7FAAC4]">
                  Exercise Reminder
                </span>
                <input
                  type="time"
                  value={wellness.exerciseTime24}
                  onChange={(e) =>
                    onUpdateWellnessSchedule({exerciseTime24: e.target.value})
                  }
                  className="w-full min-h-[38px] rounded-xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#040B16] px-2.5 text-xs"
                />
              </label>
            </div>

            <div className="pt-2 border-t border-black/10 dark:border-white/10 space-y-2">
              <div className="flex items-center gap-2">
                <Pill className="h-4 w-4 text-violet-500" />
                <h4 className="text-xs font-semibold">Medication Reminders</h4>
              </div>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!medName.trim()) return;
                  onAddMedication(medName.trim(), medTime || '09:00');
                  setMedName('');
                }}
                className="flex gap-2"
              >
                <input
                  type="text"
                  value={medName}
                  onChange={(e) => setMedName(e.target.value)}
                  placeholder="Medicine / Vitamin name"
                  className="min-h-[36px] min-w-0 flex-1 rounded-xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#040B16] px-2.5 text-xs"
                />
                <input
                  type="time"
                  value={medTime}
                  onChange={(e) => setMedTime(e.target.value)}
                  className="min-h-[36px] w-24 rounded-xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#040B16] px-2 text-xs"
                />
                <button
                  type="submit"
                  aria-label="Add medication reminder"
                  className="flex h-[36px] w-[36px] shrink-0 items-center justify-center rounded-xl bg-[#0284C7] dark:bg-[#00D8FF] text-white dark:text-[#031320] cursor-pointer"
                >
                  <Plus className="h-4 w-4" />
                </button>
              </form>
              {wellness.medicationReminders.map((m) => {
                const taken = m.takenDateIso === todayIso;
                return (
                  <div
                    key={m.id}
                    className="flex items-center justify-between gap-2 rounded-xl border border-black/[0.06] dark:border-white/[0.08] px-3 py-2"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-medium truncate">{m.name}</p>
                      <p className="font-mono text-[11px] text-[#64748B] dark:text-[#7FAAC4]">
                        {m.time24}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => onToggleMedicationTaken(m.id)}
                        className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold cursor-pointer ${
                          taken
                            ? 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-300'
                            : 'bg-violet-500/15 text-violet-700 dark:text-violet-300'
                        }`}
                      >
                        {taken ? 'Taken ✓' : 'Mark Taken'}
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteMedication(m.id)}
                        aria-label={`Delete ${m.name}`}
                        className="text-[#64748B] hover:text-red-500 cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        </div>
      )}
    </div>
  );
};
