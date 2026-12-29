import React, {useEffect, useRef, useState} from 'react';
import {
  Flashlight,
  Moon,
  Mic,
  Volume2,
  VolumeX,
  Vibrate,
  Timer,
  Play,
  Pause,
  RotateCcw,
  Trash2,
  Plus,
  Battery,
  User,
  Check,
  X,
  AlarmClock,
  CheckSquare,
  Square,
  Flag,
  Monitor,
  Sun,
  Eye,
  Maximize2,
  Type,
  Wifi,
  WifiOff,
  RefreshCw,
  Sliders,
  BatteryCharging,
  BellRing,
  Clock,
  CloudSun,
} from 'lucide-react';
import {
  ActiveTimer,
  AlarmItem,
  ApiHealthStatus,
  AssistantAction,
  ConversationMode,
  DeviceStatus,
  GeminiVoiceName,
  LanguageMode,
  LaunchBehavior,
  Routine,
  SavedNote,
  TaskItem,
  UserProfile,
  WakeSensitivity,
} from '../types';
import {
  DisplayOperation,
  DisplaySettings,
  fontScaleToPercent,
} from '../utils/displayControl';
import {
  computeSnoozeTime24,
  formatTime12h,
} from '../utils/alarmCallSmsEngine';
import {buildTimeSnapshot} from '../utils/timeWeatherEngine';
import {
  OwnerVoiceProfile,
  VoiceLockStrictness,
} from '../utils/voiceBiometrics';
import {OwnerVoiceLockCard} from './OwnerVoiceLockCard';

interface ControlsViewProps {
  language: LanguageMode;
  deviceStatus: DeviceStatus;
  displaySettings: DisplaySettings;
  userProfile: UserProfile;
  alwaysListen: boolean;
  noiseShield: boolean;
  voiceReplyEnabled: boolean;
  launchBehavior: LaunchBehavior;
  wakeSensitivity: WakeSensitivity;
  conversationMode: ConversationMode;
  ownerVoiceLockEnabled: boolean;
  ownerVoiceProfile: OwnerVoiceProfile | null;
  voiceLockStrictness: VoiceLockStrictness;
  lastVoiceVerify?: {
    status: 'idle' | 'verified' | 'rejected';
    score: number;
    at: number;
  };
  isOnline: boolean;
  apiHealth: ApiHealthStatus;
  timers: ActiveTimer[];
  alarms: AlarmItem[];
  tasks: TaskItem[];
  notes: SavedNote[];
  routines: Routine[];
  onUpdateProfile: (next: UserProfile) => void;
  onChangeLaunchBehavior: (next: LaunchBehavior) => void;
  onChangeWakeSensitivity: (next: WakeSensitivity) => void;
  onToggleOwnerVoiceLock: (next: boolean) => void;
  onChangeVoiceLockStrictness: (next: VoiceLockStrictness) => void;
  onSaveOwnerVoiceProfile: (profile: OwnerVoiceProfile) => void;
  onDeleteOwnerVoiceProfile: () => void;
  onPauseListeningForVoiceprint?: () => void;
  onResumeListeningAfterVoiceprint?: () => void;
  onEnterSleepMode: () => void;
  onRefreshApiHealth: () => void;
  onQuickCommand?: (cmd: string) => void;
  onDisplayControl: (operation: DisplayOperation, value?: number) => void;
  onToggleFlashlight: () => void;
  onTogglePocketMode: () => void;
  onToggleAlwaysListen: () => void;
  onToggleNoiseShield: () => void;
  onToggleVoiceReply: () => void;
  onTestVoice: (voice: GeminiVoiceName) => void;
  onVibrate: (pattern: 'short' | 'double' | 'sos') => void;
  onAddTimer: (seconds: number, label: string) => void;
  onToggleTimer: (id: string) => void;
  onResetTimer: (id: string) => void;
  onDeleteTimer: (id: string) => void;
  onAddAlarm: (time24: string, label: string) => void;
  onToggleAlarm: (id: string) => void;
  onDeleteAlarm: (id: string) => void;
  onSnoozeAlarm?: (id: string, minutes?: number) => void;
  onStopAlarm?: (id?: string) => void;
  onTestAlarmRing?: (id: string) => void;
  onAddTask: (title: string) => void;
  onToggleTask: (id: string) => void;
  onDeleteTask: (id: string) => void;
  onAddNote: (content: string) => void;
  onDeleteNote: (id: string) => void;
  onRunRoutine: (routine: Routine) => void;
  onAddRoutine: (routine: Omit<Routine, 'id'>) => void;
  onDeleteRoutine: (id: string) => void;
}

function formatSeconds(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function formatStopwatch(ms: number): string {
  const totalSec = Math.floor(ms / 1000);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  const tenths = Math.floor((ms % 1000) / 10);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(tenths).padStart(2, '0')}`;
}

export const ControlsView: React.FC<ControlsViewProps> = ({
  language,
  deviceStatus,
  displaySettings,
  userProfile,
  alwaysListen,
  noiseShield,
  voiceReplyEnabled,
  launchBehavior,
  wakeSensitivity,
  conversationMode,
  ownerVoiceLockEnabled,
  ownerVoiceProfile,
  voiceLockStrictness,
  lastVoiceVerify,
  isOnline,
  apiHealth,
  timers,
  alarms,
  tasks,
  notes,
  routines,
  onUpdateProfile,
  onChangeLaunchBehavior,
  onChangeWakeSensitivity,
  onToggleOwnerVoiceLock,
  onChangeVoiceLockStrictness,
  onSaveOwnerVoiceProfile,
  onDeleteOwnerVoiceProfile,
  onPauseListeningForVoiceprint,
  onResumeListeningAfterVoiceprint,
  onEnterSleepMode,
  onRefreshApiHealth,
  onQuickCommand,
  onDisplayControl,
  onToggleFlashlight,
  onTogglePocketMode,
  onToggleAlwaysListen,
  onToggleNoiseShield,
  onToggleVoiceReply,
  onTestVoice,
  onVibrate,
  onAddTimer,
  onToggleTimer,
  onResetTimer,
  onDeleteTimer,
  onAddAlarm,
  onToggleAlarm,
  onDeleteAlarm,
  onSnoozeAlarm,
  onStopAlarm,
  onTestAlarmRing,
  onAddTask,
  onToggleTask,
  onDeleteTask,
  onAddNote,
  onDeleteNote,
  onRunRoutine,
  onAddRoutine,
  onDeleteRoutine,
}) => {
  const [newNoteText, setNewNoteText] = useState('');
  const [newTaskText, setNewTaskText] = useState('');
  const [newAlarmTime, setNewAlarmTime] = useState('07:00');
  const [newAlarmLabel, setNewAlarmLabel] = useState('Morning Briefing');
  const [profileSaved, setProfileSaved] = useState(false);

  // Stopwatch state
  const [swMs, setSwMs] = useState(0);
  const swMsRef = useRef(0);
  const [swRunning, setSwRunning] = useState(false);
  const [swLaps, setSwLaps] = useState<string[]>([]);

  useEffect(() => {
    swMsRef.current = swMs;
  }, [swMs]);

  useEffect(() => {
    if (!swRunning) return;
    const start = Date.now() - swMsRef.current;
    const id = window.setInterval(() => {
      const elapsed = Date.now() - start;
      swMsRef.current = elapsed;
      setSwMs(elapsed);
    }, 50);
    return () => window.clearInterval(id);
  }, [swRunning]);

  // Live clock & Hijri calendar tick for Tools panel
  const [liveClock, setLiveClock] = useState(() => buildTimeSnapshot(new Date()));
  useEffect(() => {
    const id = window.setInterval(() => {
      setLiveClock(buildTimeSnapshot(new Date()));
    }, 1000);
    return () => window.clearInterval(id);
  }, []);

  // Custom routine builder state
  const [showRoutineForm, setShowRoutineForm] = useState(false);
  const [routineName, setRoutineName] = useState('');
  const [routineTrigger, setRoutineTrigger] = useState('');
  const [rFlashlight, setRFlashlight] = useState<'none' | 'on' | 'off'>('none');
  const [rPocket, setRPocket] = useState<boolean>(false);
  const [rVibrate, setRVibrate] = useState<boolean>(false);
  const [rTimerMins, setRTimerMins] = useState<string>('');

  const handleSaveNote = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newNoteText.trim()) return;
    onAddNote(newNoteText.trim());
    setNewNoteText('');
  };

  const handleSaveTask = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTaskText.trim()) return;
    onAddTask(newTaskText.trim());
    setNewTaskText('');
  };

  const handleSaveAlarm = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newAlarmTime) return;
    onAddAlarm(newAlarmTime, newAlarmLabel.trim() || 'Alarm');
    setNewAlarmLabel('');
  };

  const handleProfileChange = (patch: Partial<UserProfile>) => {
    onUpdateProfile({...userProfile, ...patch});
    setProfileSaved(true);
    window.setTimeout(() => setProfileSaved(false), 1500);
  };

  const handleCreateRoutine = (e: React.FormEvent) => {
    e.preventDefault();
    if (!routineName.trim() || !routineTrigger.trim()) return;

    const actions: AssistantAction[] = [];
    const descParts: string[] = [];

    if (rFlashlight !== 'none') {
      actions.push({type: 'toggle_flashlight', params: {state: rFlashlight}});
      descParts.push(`Flashlight ${rFlashlight}`);
    }
    if (rPocket) {
      actions.push({type: 'toggle_pocket_mode', params: {enabled: true}});
      descParts.push('Pocket Screen-Off Mode');
    }
    if (rVibrate) {
      actions.push({type: 'vibrate_phone', params: {pattern: 'double'}});
      descParts.push('Double vibration');
    }
    const minsNum = Number(rTimerMins);
    if (minsNum > 0) {
      actions.push({
        type: 'set_timer',
        params: {durationSeconds: Math.round(minsNum * 60), label: routineName.trim()},
      });
      descParts.push(`${minsNum} min timer`);
    }

    if (actions.length === 0) return;

    onAddRoutine({
      name: routineName.trim(),
      triggerPhrase: routineTrigger.trim(),
      description: descParts.join(' + '),
      actions,
    });

    setRoutineName('');
    setRoutineTrigger('');
    setRFlashlight('none');
    setRPocket(false);
    setRVibrate(false);
    setRTimerMins('');
    setShowRoutineForm(false);
  };

  return (
    <section className="space-y-6">
      <div>
        <h2 className="text-lg font-semibold tracking-tight text-[#0F172A] dark:text-[#E8F7FF]">
          Assistant &amp; Device Settings
        </h2>
        <p className="mt-0.5 text-xs text-[#475569] dark:text-[#7FAAC4]">
          Owner voice lock, wake-word sensitivity, voice engine, live time &amp; weather, alarms, and controls.
        </p>
      </div>

      {/* Owner-Only Biometric Voice Lock */}
      <OwnerVoiceLockCard
        language={language}
        ownerName={userProfile.userName || 'Owner'}
        wakeWord={userProfile.wakeWord || 'Jarvis'}
        enabled={ownerVoiceLockEnabled}
        strictness={voiceLockStrictness}
        profile={ownerVoiceProfile}
        lastVoiceVerify={lastVoiceVerify}
        onToggleEnabled={onToggleOwnerVoiceLock}
        onChangeStrictness={onChangeVoiceLockStrictness}
        onSaveProfile={onSaveOwnerVoiceProfile}
        onDeleteProfile={onDeleteOwnerVoiceProfile}
        onBeforeRecord={onPauseListeningForVoiceprint}
        onAfterRecord={onResumeListeningAfterVoiceprint}
      />

      {/* Live Time, Hijri Date & Weather Quick Panel */}
      <div
        data-testid="tools-time-weather-panel"
        className="rounded-3xl border border-[#0284C7]/20 dark:border-[#00D8FF]/20 bg-white/90 dark:bg-[#09182D] p-4 flex flex-wrap items-center justify-between gap-4"
      >
        <div className="flex items-center gap-3 min-w-0">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[#E0F2FE] dark:bg-[#00D8FF]/15 text-[#0284C7] dark:text-[#00D8FF]">
            <Clock className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <p className="font-mono text-lg font-bold tabular-nums leading-tight text-[#0F172A] dark:text-[#E8F7FF]">
              {liveClock.time12}{' '}
              <span className="text-xs font-normal text-[#475569] dark:text-[#7FAAC4]">
                :{liveClock.seconds} · {liveClock.utcOffset}
              </span>
            </p>
            <p className="text-xs text-[#334155] dark:text-[#B9D6EC] leading-snug">
              {liveClock.gregorianDate}
            </p>
            <p className="text-[11px] text-[#0284C7] dark:text-[#7CEEFF] leading-snug">
              {liveClock.hijriDate}
            </p>
          </div>
        </div>
        {onQuickCommand && (
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => onQuickCommand('Aaj ka mausam kaisa hai')}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-full bg-[#0284C7] dark:bg-[#00D8FF] px-4 py-2 text-xs font-semibold text-white dark:text-[#031320] hover:opacity-90 transition-opacity cursor-pointer"
            >
              <CloudSun className="h-3.5 w-3.5" />
              <span>Live Weather</span>
            </button>
            <button
              type="button"
              onClick={() => onQuickCommand('Aaj ka time, tareekh aur Islami tareekh batao')}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-full border border-[#0284C7]/25 dark:border-[#00D8FF]/30 bg-[#0284C7]/10 dark:bg-[#00D8FF]/10 px-3.5 py-2 text-xs font-medium text-[#0369A1] dark:text-[#7CEEFF] hover:bg-[#0284C7]/15 dark:hover:bg-[#00D8FF]/20 transition-colors cursor-pointer"
            >
              <Clock className="h-3.5 w-3.5" />
              <span>World Clock</span>
            </button>
          </div>
        )}
      </div>

      {/* Live API Connection, Wake-Word Sensitivity & Battery Usage Settings */}
      <div
        data-testid="ai-wake-battery-panel"
        className="rounded-3xl border border-[#0284C7]/20 dark:border-[#00D8FF]/20 bg-white/90 dark:bg-[#09182D] p-5 space-y-5"
      >
        {/* Row 1: Live API & Internet Status */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div
              className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl ${
                isOnline && apiHealth.status === 'connected'
                  ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                  : !isOnline
                    ? 'bg-amber-500/15 text-amber-500'
                    : 'bg-[#0284C7]/15 text-[#0284C7] dark:text-[#00D8FF]'
              }`}
            >
              {isOnline ? (
                <Wifi className="h-4 w-4" />
              ) : (
                <WifiOff className="h-4 w-4" />
              )}
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-semibold text-[#0F172A] dark:text-[#E8F7FF]">
                AI Engine &amp; Internet Status
              </h3>
              <p
                data-testid="api-health-status"
                className="text-xs text-[#475569] dark:text-[#7FAAC4]"
              >
                {!isOnline
                  ? 'Offline — Local offline commands active'
                  : apiHealth.status === 'connected'
                    ? `Connected (${apiHealth.primaryModel}${apiHealth.latencyMs !== null ? ` · ${apiHealth.latencyMs}ms` : ''})`
                    : apiHealth.status === 'unconfigured'
                      ? 'Online — Server AI key not configured'
                      : apiHealth.status === 'checking'
                        ? 'Checking API connection...'
                        : 'API temporarily unreachable — local controls active'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <span
              data-testid="conversation-mode-badge"
              className={`rounded-full px-3 py-1 font-mono text-[11px] font-semibold ${
                conversationMode === 'active'
                  ? 'bg-[#E0F2FE] dark:bg-[#00D8FF]/20 text-[#0369A1] dark:text-[#7CEEFF]'
                  : 'bg-black/[0.05] dark:bg-white/[0.07] text-[#475569] dark:text-[#9EC1DB]'
              }`}
            >
              {conversationMode === 'active' ? 'ACTIVE' : 'INACTIVE'}
            </span>
            {conversationMode === 'active' && (
              <button
                type="button"
                onClick={onEnterSleepMode}
                className="min-h-[34px] rounded-full bg-[#0284C7]/10 dark:bg-[#00D8FF]/15 px-3 text-xs font-medium text-[#0369A1] dark:text-[#7CEEFF] hover:opacity-90 cursor-pointer"
              >
                Inactive Now
              </button>
            )}
            <button
              type="button"
              data-testid="refresh-api-health"
              onClick={onRefreshApiHealth}
              aria-label="Refresh API connection status"
              className="inline-flex min-h-[34px] items-center gap-1.5 rounded-full bg-black/[0.05] dark:bg-white/[0.07] px-3 text-xs font-medium text-[#475569] dark:text-[#9EC1DB] hover:bg-black/[0.08] dark:hover:bg-white/[0.12] cursor-pointer"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>Check</span>
            </button>
          </div>
        </div>

        {/* Row 2: Wake-Word Sensitivity Settings */}
        <div className="space-y-2 border-t border-[#0284C7]/15 dark:border-[#00D8FF]/15 pt-4">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0F172A] dark:text-[#E8F7FF]">
              <Sliders className="h-3.5 w-3.5 text-[#0284C7] dark:text-[#00D8FF]" />
              <span>Wake-Word Sensitivity (&ldquo;{userProfile.wakeWord || 'Jarvis'}&rdquo;)</span>
            </span>
            <span className="text-[11px] text-[#475569] dark:text-[#7FAAC4]">
              {wakeSensitivity === 'low'
                ? 'Strict (Anti-TV & Music)'
                : wakeSensitivity === 'high'
                  ? 'High (Noisy Rooms)'
                  : 'Balanced (Recommended)'}
            </span>
          </div>
          <p className="text-[11px] text-[#475569] dark:text-[#7FAAC4]">
            Auto-Inactive Cycle: Owner says &ldquo;{userProfile.wakeWord || 'Jarvis'}&rdquo; → executes 1 command → automatically returns to Inactive.
          </p>
          <div
            role="group"
            data-testid="wake-sensitivity-group"
            aria-label="Wake-word sensitivity"
            className="grid grid-cols-3 gap-1 rounded-full border border-[#0284C7]/15 dark:border-[#00D8FF]/15 bg-black/[0.04] dark:bg-[#040B16] p-1"
          >
            {(
              [
                {id: 'low', label: 'Low · Anti-TV'},
                {id: 'balanced', label: 'Balanced'},
                {id: 'high', label: 'High · Noise'},
              ] as Array<{id: WakeSensitivity; label: string}>
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                data-testid={`wake-sensitivity-${opt.id}`}
                onClick={() => onChangeWakeSensitivity(opt.id)}
                className={`min-h-[36px] whitespace-nowrap rounded-full px-2 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                  wakeSensitivity === opt.id
                    ? 'bg-[#0284C7] dark:bg-[#00D8FF] text-white dark:text-[#031320] font-semibold'
                    : 'text-[#475569] dark:text-[#7FAAC4] hover:text-[#0F172A] dark:hover:text-[#E8F7FF]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {/* Row 3: Android Battery & Background Listening Guidance */}
        <div className="rounded-xl border border-zinc-200/80 dark:border-slate-800 bg-zinc-50 dark:bg-[#080D16] p-3.5 space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-zinc-800 dark:text-slate-200">
              <BatteryCharging className="h-3.5 w-3.5 text-sky-500" />
              <span>Battery Usage &amp; Android Background Guidance</span>
            </span>
            {deviceStatus.batteryLevel !== null && (
              <span className="font-mono text-[11px] font-semibold tabular-nums text-sky-600 dark:text-sky-400">
                {deviceStatus.batteryLevel <= 1
                  ? Math.round(deviceStatus.batteryLevel * 100)
                  : Math.round(deviceStatus.batteryLevel)}
                %{deviceStatus.batteryCharging ? ' ⚡' : ''}
              </span>
            )}
          </div>
          <p className="text-xs leading-relaxed text-zinc-600 dark:text-slate-400">
            Android battery-saver pauses background web tabs. For reliable continuous wake listening in the Android APK wrapper, open <strong>Android Settings → Apps → Jarvis → Battery → Unrestricted</strong> and keep the persistent microphone notification enabled. In browser mode, use <strong>Pocket Mode</strong> to keep wake-word listening active with minimal AMOLED battery drain.
          </p>
        </div>
      </div>

      {/* Personal Profile & Voice Identity */}
      <div className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#12161E] p-5 space-y-5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <User className="h-4 w-4 text-[#E5A23C]" />
            <h3 className="text-base font-semibold text-zinc-900 dark:text-zinc-100">
              Personal Profile &amp; Assistant Identity
            </h3>
          </div>
          {profileSaved && (
            <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-600 dark:text-emerald-400">
              <Check className="h-3.5 w-3.5" />
              Saved
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 md:grid-cols-3">
          <div>
            <label className="block text-xs font-medium text-zinc-600 dark:text-zinc-400 mb-1.5">
              Your Name
            </label>
            <input
              type="text"
              value={userProfile.userName}
              placeholder="e.g. Hamid"
              onChange={(e) => handleProfileChange({userName: e.target.value})}
              className="w-full min-h-[42px] rounded-xl border border-zinc-300 dark:border-zinc-700 bg-zinc-50 dark:bg-[#0A0C10] px-3 text-sm text-zinc-900 dark:text-zinc-100 focus:border-[#E5A23C] focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-zinc-600 dark:text-zinc-400 mb-1.5">
              Age (Optional)
            </label>
            <input
              type="text"
              value={userProfile.userAge}
              placeholder="e.g. 26"
              onChange={(e) => handleProfileChange({userAge: e.target.value})}
              className="w-full min-h-[42px] rounded-xl border border-zinc-300 dark:border-zinc-700 bg-zinc-50 dark:bg-[#0A0C10] px-3 font-mono text-sm text-zinc-900 dark:text-zinc-100 focus:border-[#E5A23C] focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-zinc-600 dark:text-zinc-400 mb-1.5">
              Role / Profession
            </label>
            <input
              type="text"
              value={userProfile.userClass}
              placeholder="e.g. Software Engineer"
              onChange={(e) => handleProfileChange({userClass: e.target.value})}
              className="w-full min-h-[42px] rounded-xl border border-zinc-300 dark:border-zinc-700 bg-zinc-50 dark:bg-[#0A0C10] px-3 text-sm text-zinc-900 dark:text-zinc-100 focus:border-[#E5A23C] focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-zinc-600 dark:text-zinc-400 mb-1.5">
              Assistant Name
            </label>
            <input
              type="text"
              value={userProfile.assistantName}
              onChange={(e) =>
                handleProfileChange({assistantName: e.target.value})
              }
              className="w-full min-h-[42px] rounded-xl border border-zinc-300 dark:border-zinc-700 bg-zinc-50 dark:bg-[#0A0C10] px-3 text-sm text-zinc-900 dark:text-zinc-100 focus:border-[#E5A23C] focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-zinc-600 dark:text-zinc-400 mb-1.5">
              Wake Word
            </label>
            <input
              type="text"
              value={userProfile.wakeWord}
              onChange={(e) => handleProfileChange({wakeWord: e.target.value})}
              placeholder="Jarvis"
              className="w-full min-h-[42px] rounded-xl border border-zinc-300 dark:border-zinc-700 bg-zinc-50 dark:bg-[#0A0C10] px-3 text-sm text-zinc-900 dark:text-zinc-100 focus:border-[#E5A23C] focus:outline-none"
            />
          </div>
        </div>

        {/* Voice Engine & Launch Behavior Row */}
        <div className="grid grid-cols-1 gap-5 border-t border-zinc-100 dark:border-zinc-800 pt-4">
          <div className="space-y-2.5" data-testid="jarvis-permanent-voice-card">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-zinc-700 dark:text-zinc-300">
                Real J.A.R.V.I.S. Studio Voice
              </span>
              <span className="text-[11px] font-semibold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
                Permanent Lock · 24kHz Neural
              </span>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E5A23C]/35 bg-[#E5A23C]/10 px-3 py-2.5">
              <div className="min-w-0">
                <p className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                  J.A.R.V.I.S. Permanent Studio Baritone (Charon)
                </p>
                <p className="text-[11px] text-zinc-600 dark:text-zinc-400">
                  Locked permanently across Urdu, Roman Urdu, Punjabi, Hindi &amp; English with real-time neural continuity.
                </p>
              </div>
              <button
                type="button"
                data-testid="test-jarvis-voice-btn"
                onClick={() => onTestVoice('Charon')}
                className="inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-lg bg-[#E5A23C] px-3 py-1.5 text-xs font-semibold text-zinc-950 hover:bg-[#d8942d] transition-colors"
              >
                <Volume2 className="h-3.5 w-3.5" />
                <span>Test J.A.R.V.I.S. Voice</span>
              </button>
            </div>
          </div>

          <div className="space-y-2">
            <span className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300">
              Call &amp; WhatsApp Action Timing
            </span>
            <div
              role="group"
              aria-label="Call and WhatsApp launch timing"
              className="grid grid-cols-3 gap-1.5 rounded-xl bg-zinc-100 dark:bg-[#0E1012] p-1"
            >
              {(
                [
                  {id: 'countdown', label: '3s Countdown'},
                  {id: 'instant', label: 'Instant Open'},
                  {id: 'manual', label: 'Manual Tap'},
                ] as Array<{id: LaunchBehavior; label: string}>
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => onChangeLaunchBehavior(opt.id)}
                  className={`min-h-[38px] whitespace-nowrap rounded-lg px-2 py-1.5 text-xs font-medium transition-colors ${
                    launchBehavior === opt.id
                      ? 'bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 shadow-xs'
                      : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Voice & Touch Display Controls */}
      <div
        data-testid="display-control-panel"
        className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#12161E] p-5 space-y-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <Monitor className="h-4 w-4 text-[#E5A23C]" />
            <div>
              <h3 className="text-base font-semibold text-zinc-900 dark:text-zinc-100">
                Display Controls (Voice &amp; Touch)
              </h3>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                Bolein: &ldquo;brightness 60% kar do&rdquo;, &ldquo;eye comfort on&rdquo;, &ldquo;full screen&rdquo;, &ldquo;text bara karo&rdquo;
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onDisplayControl('reset_all')}
            className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 px-3 text-xs font-medium text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>Reset Display</span>
          </button>
        </div>

        {/* Brightness Slider */}
        <div className="space-y-2">
          <div className="flex items-center justify-between text-xs">
            <span className="inline-flex items-center gap-1.5 font-medium text-zinc-700 dark:text-zinc-300">
              <Sun className="h-3.5 w-3.5 text-[#E5A23C]" />
              <span>Display Brightness</span>
            </span>
            <span className="font-mono font-semibold tabular-nums text-[#C8841D] dark:text-[#E5A23C]">
              {displaySettings.brightness}%
            </span>
          </div>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => onDisplayControl('brightness_down')}
              aria-label="Decrease display brightness"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-zinc-200 dark:border-zinc-700 text-sm font-semibold text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
            >
              -
            </button>
            <input
              type="range"
              min={20}
              max={100}
              step={5}
              value={displaySettings.brightness}
              aria-label="Display brightness slider"
              onChange={(e) =>
                onDisplayControl('brightness_set', Number(e.target.value))
              }
              className="h-2 flex-1 accent-[#E5A23C] cursor-pointer"
            />
            <button
              type="button"
              onClick={() => onDisplayControl('brightness_up')}
              aria-label="Increase display brightness"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-zinc-200 dark:border-zinc-700 text-sm font-semibold text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
            >
              +
            </button>
          </div>
        </div>

        {/* Eye Comfort, Keep Awake, Full Screen & Text Size */}
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          <button
            type="button"
            onClick={() =>
              onDisplayControl(
                displaySettings.eyeComfort ? 'eye_comfort_off' : 'eye_comfort_on'
              )
            }
            className={`flex min-h-[46px] items-center justify-between rounded-xl border px-3.5 py-2.5 text-left text-xs font-semibold transition-colors cursor-pointer ${
              displaySettings.eyeComfort
                ? 'border-[#E5A23C] bg-[#E5A23C]/15 text-zinc-900 dark:text-zinc-100'
                : 'border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#0A0C10] text-zinc-700 dark:text-zinc-300 hover:border-zinc-300 dark:hover:border-zinc-700'
            }`}
          >
            <span className="inline-flex items-center gap-2">
              <Eye className="h-4 w-4 text-[#E5A23C]" />
              <span>Eye Comfort</span>
            </span>
            <span className="font-mono text-[11px]">
              {displaySettings.eyeComfort ? 'ON' : 'OFF'}
            </span>
          </button>

          <button
            type="button"
            onClick={() =>
              onDisplayControl(
                displaySettings.keepAwake ? 'keep_awake_off' : 'keep_awake_on'
              )
            }
            className={`flex min-h-[46px] items-center justify-between rounded-xl border px-3.5 py-2.5 text-left text-xs font-semibold transition-colors cursor-pointer ${
              displaySettings.keepAwake
                ? 'border-[#E5A23C] bg-[#E5A23C]/15 text-zinc-900 dark:text-zinc-100'
                : 'border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#0A0C10] text-zinc-700 dark:text-zinc-300 hover:border-zinc-300 dark:hover:border-zinc-700'
            }`}
          >
            <span className="inline-flex items-center gap-2">
              <Sun className="h-4 w-4 text-[#E5A23C]" />
              <span>Keep Awake</span>
            </span>
            <span className="font-mono text-[11px]">
              {displaySettings.keepAwake ? 'ON' : 'OFF'}
            </span>
          </button>

          <button
            type="button"
            onClick={() =>
              onDisplayControl(
                typeof document !== 'undefined' && document.fullscreenElement
                  ? 'fullscreen_off'
                  : 'fullscreen_on'
              )
            }
            className="flex min-h-[46px] items-center justify-between rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#0A0C10] px-3.5 py-2.5 text-left text-xs font-semibold text-zinc-700 dark:text-zinc-300 hover:border-[#E5A23C]/50 transition-colors cursor-pointer"
          >
            <span className="inline-flex items-center gap-2">
              <Maximize2 className="h-4 w-4 text-[#E5A23C]" />
              <span>Full Screen</span>
            </span>
            <span className="font-mono text-[11px]">TOGGLE</span>
          </button>

          <div className="flex min-h-[46px] items-center justify-between gap-1 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#0A0C10] px-2.5 py-1.5">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-zinc-700 dark:text-zinc-300">
              <Type className="h-3.5 w-3.5 text-[#E5A23C]" />
              <span className="font-mono text-[11px] tabular-nums">
                {fontScaleToPercent(displaySettings.fontScale)}%
              </span>
            </span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => onDisplayControl('font_down')}
                aria-label="Decrease display text size"
                className="flex h-8 w-8 items-center justify-center rounded-lg border border-zinc-200 dark:border-zinc-700 text-xs font-semibold text-zinc-700 dark:text-zinc-300 hover:bg-zinc-200/70 dark:hover:bg-zinc-800 cursor-pointer"
              >
                A-
              </button>
              <button
                type="button"
                onClick={() => onDisplayControl('font_up')}
                aria-label="Increase display text size"
                className="flex h-8 w-8 items-center justify-center rounded-lg border border-zinc-200 dark:border-zinc-700 text-xs font-semibold text-zinc-700 dark:text-zinc-300 hover:bg-zinc-200/70 dark:hover:bg-zinc-800 cursor-pointer"
              >
                A+
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Alarms & Daily Tasks Grid */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Scheduled Alarms */}
        <div
          data-testid="alarms-control-panel"
          className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#12161E] p-5 space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <AlarmClock className="h-4 w-4 text-[#E5A23C]" />
              <h3 className="text-base font-semibold text-zinc-900 dark:text-zinc-100">
                Alarms &amp; Wake Control
              </h3>
            </div>
            <span className="font-mono text-xs tabular-nums text-zinc-500">
              {alarms.filter((a) => a.enabled).length} active
            </span>
          </div>

          {/* Quick 1-Tap Alarm Presets */}
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => onAddAlarm('05:00', 'Fajr Namaz')}
              className="min-h-[32px] rounded-lg border border-zinc-200 dark:border-zinc-700 px-2.5 text-[11px] font-medium text-zinc-700 dark:text-zinc-300 hover:border-[#E5A23C]/60 hover:text-[#E5A23C] cursor-pointer"
            >
              + Fajr 5:00 AM
            </button>
            <button
              type="button"
              onClick={() => onAddAlarm('07:00', 'Wake Up')}
              className="min-h-[32px] rounded-lg border border-zinc-200 dark:border-zinc-700 px-2.5 text-[11px] font-medium text-zinc-700 dark:text-zinc-300 hover:border-[#E5A23C]/60 hover:text-[#E5A23C] cursor-pointer"
            >
              + Morning 7:00 AM
            </button>
            <button
              type="button"
              onClick={() => onAddAlarm(computeSnoozeTime24(new Date(), 20), 'Power Nap')}
              className="min-h-[32px] rounded-lg border border-zinc-200 dark:border-zinc-700 px-2.5 text-[11px] font-medium text-zinc-700 dark:text-zinc-300 hover:border-[#E5A23C]/60 hover:text-[#E5A23C] cursor-pointer"
            >
              + Nap (+20m)
            </button>
          </div>

          <form onSubmit={handleSaveAlarm} className="flex flex-wrap gap-2">
            <input
              type="time"
              required
              value={newAlarmTime}
              onChange={(e) => setNewAlarmTime(e.target.value)}
              aria-label="Alarm time"
              className="min-h-[44px] rounded-xl border border-zinc-300 dark:border-zinc-700 bg-zinc-50 dark:bg-[#0A0C10] px-3 font-mono text-sm text-zinc-900 dark:text-zinc-100 focus:border-[#E5A23C] focus:outline-none"
            />
            <input
              type="text"
              value={newAlarmLabel}
              onChange={(e) => setNewAlarmLabel(e.target.value)}
              placeholder="Label (Meeting, Namaz, Wake Up)"
              className="min-h-[44px] flex-1 min-w-[140px] rounded-xl border border-zinc-300 dark:border-zinc-700 bg-zinc-50 dark:bg-[#0A0C10] px-3 text-sm text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:border-[#E5A23C] focus:outline-none"
            />
            <button
              type="submit"
              aria-label="Add alarm"
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 hover:opacity-90 cursor-pointer"
            >
              <Plus className="h-4 w-4" />
            </button>
          </form>

          {alarms.length === 0 ? (
            <p className="py-2 text-xs text-zinc-500 dark:text-zinc-400">
              Abhi koi alarm set nahi hai. &ldquo;Subah saarhe 7 baje ka alarm lagao&rdquo; ya &ldquo;20 minute baad jagana&rdquo; bolein.
            </p>
          ) : (
            <div className="divide-y divide-zinc-100 dark:divide-zinc-800 max-h-64 overflow-y-auto">
              {alarms.map((alarm) => (
                <div
                  key={alarm.id}
                  className="flex items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0"
                >
                  <div className="min-w-0">
                    <p className="font-mono text-sm font-semibold tabular-nums text-zinc-900 dark:text-zinc-100">
                      {formatTime12h(alarm.time24)}{' '}
                      <span className="text-xs font-normal text-zinc-400">
                        ({alarm.time24})
                      </span>
                    </p>
                    <p className="text-xs text-zinc-500 dark:text-zinc-400 truncate">
                      {alarm.label}
                      {alarm.ringing ? ' · RINGING NOW' : ''}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {alarm.ringing && onSnoozeAlarm && onStopAlarm ? (
                      <>
                        <button
                          type="button"
                          onClick={() => onSnoozeAlarm(alarm.id, 5)}
                          className="min-h-[36px] rounded-lg border border-[#E5A23C] px-2.5 text-xs font-semibold text-[#C8841D] dark:text-[#E5A23C] cursor-pointer"
                        >
                          Snooze
                        </button>
                        <button
                          type="button"
                          onClick={() => onStopAlarm(alarm.id)}
                          className="min-h-[36px] rounded-lg bg-[#E5A23C] px-3 text-xs font-semibold text-zinc-950 cursor-pointer"
                        >
                          Stop
                        </button>
                      </>
                    ) : (
                      <>
                        {onTestAlarmRing && (
                          <button
                            type="button"
                            onClick={() => onTestAlarmRing(alarm.id)}
                            aria-label={`Test ring alarm ${alarm.label}`}
                            title="Test Ring"
                            className="flex h-9 w-9 items-center justify-center rounded-lg border border-zinc-200 dark:border-zinc-700 text-zinc-500 hover:text-[#E5A23C] cursor-pointer"
                          >
                            <BellRing className="h-4 w-4" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => onToggleAlarm(alarm.id)}
                          className={`min-h-[36px] rounded-lg px-3 text-xs font-semibold transition-colors cursor-pointer ${
                            alarm.enabled
                              ? 'bg-[#E5A23C] text-zinc-950'
                              : 'border border-zinc-200 dark:border-zinc-700 text-zinc-600 dark:text-zinc-400 font-medium'
                          }`}
                        >
                          {alarm.enabled ? 'On' : 'Off'}
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteAlarm(alarm.id)}
                          aria-label={`Delete alarm ${alarm.label}`}
                          className="flex h-9 w-9 items-center justify-center rounded-lg text-zinc-400 hover:text-red-500 cursor-pointer"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Daily Tasks & Action Items */}
        <div className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#12161E] p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <CheckSquare className="h-4 w-4 text-[#E5A23C]" />
              <h3 className="text-base font-semibold text-zinc-900 dark:text-zinc-100">
                Daily Tasks &amp; Action Items
              </h3>
            </div>
            <span className="font-mono text-xs tabular-nums text-zinc-500">
              {tasks.filter((t) => t.done).length}/{tasks.length} done
            </span>
          </div>

          <form onSubmit={handleSaveTask} className="flex gap-2">
            <input
              type="text"
              value={newTaskText}
              onChange={(e) => setNewTaskText(e.target.value)}
              placeholder="Naya task likhein ya 'Task add karo...' bolein"
              className="min-h-[44px] flex-1 rounded-xl border border-zinc-300 dark:border-zinc-700 bg-zinc-50 dark:bg-[#0A0C10] px-3.5 text-sm text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:border-[#E5A23C] focus:outline-none"
            />
            <button
              type="submit"
              aria-label="Add task"
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 hover:opacity-90"
            >
              <Plus className="h-4 w-4" />
            </button>
          </form>

          {tasks.length === 0 ? (
            <p className="py-2 text-xs text-zinc-500 dark:text-zinc-400">
              Abhi koi task nahi hai. Upar apna daily action item add karein.
            </p>
          ) : (
            <div className="divide-y divide-zinc-100 dark:divide-zinc-800 max-h-60 overflow-y-auto">
              {tasks.map((task) => (
                <div
                  key={task.id}
                  className="flex items-center justify-between gap-2 py-2.5 first:pt-0 last:pb-0"
                >
                  <button
                    type="button"
                    onClick={() => onToggleTask(task.id)}
                    className="flex min-h-[40px] flex-1 items-center gap-3 text-left min-w-0"
                  >
                    {task.done ? (
                      <CheckSquare className="h-4 w-4 shrink-0 text-emerald-500" />
                    ) : (
                      <Square className="h-4 w-4 shrink-0 text-zinc-400" />
                    )}
                    <span
                      className={`text-sm truncate ${
                        task.done
                          ? 'line-through text-zinc-400 dark:text-zinc-500'
                          : 'text-zinc-800 dark:text-zinc-200'
                      }`}
                    >
                      {task.title}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeleteTask(task.id)}
                    aria-label={`Delete task ${task.title}`}
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-zinc-400 hover:text-red-500"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Hardware Switches Grid */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <button
          type="button"
          onClick={onToggleFlashlight}
          className={`flex min-h-[92px] flex-col justify-between rounded-2xl border p-4 text-left transition-colors ${
            deviceStatus.flashlightOn
              ? 'border-[#E5A23C] bg-[#E5A23C]/12 text-zinc-900 dark:text-zinc-100'
              : 'border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#12161E] text-zinc-900 dark:text-zinc-100 hover:border-zinc-300 dark:hover:border-zinc-700'
          }`}
        >
          <div className="flex w-full items-center justify-between">
            <Flashlight
              className={`h-5 w-5 ${
                deviceStatus.flashlightOn ? 'text-[#E5A23C]' : 'text-zinc-500'
              }`}
            />
            <span className="font-mono text-xs font-medium text-zinc-500 dark:text-zinc-400">
              {deviceStatus.flashlightOn ? 'ON' : 'OFF'}
            </span>
          </div>
          <div className="mt-3">
            <p className="text-sm font-semibold">Flashlight / Torch</p>
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              {deviceStatus.flashlightOn
                ? deviceStatus.flashlightMode === 'hardware'
                  ? 'Camera LED active'
                  : 'Screen Light active'
                : 'Tap karein ya "Flashlight on karo" bolein'}
            </p>
          </div>
        </button>

        <button
          type="button"
          onClick={onTogglePocketMode}
          className={`flex min-h-[92px] flex-col justify-between rounded-2xl border p-4 text-left transition-colors ${
            deviceStatus.pocketModeOn
              ? 'border-[#E5A23C] bg-[#E5A23C]/12 text-zinc-900 dark:text-zinc-100'
              : 'border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#12161E] text-zinc-900 dark:text-zinc-100 hover:border-zinc-300 dark:hover:border-zinc-700'
          }`}
        >
          <div className="flex w-full items-center justify-between">
            <Moon
              className={`h-5 w-5 ${
                deviceStatus.pocketModeOn ? 'text-[#E5A23C]' : 'text-zinc-500'
              }`}
            />
            <span className="font-mono text-xs font-medium text-zinc-500 dark:text-zinc-400">
              {deviceStatus.pocketModeOn ? 'ACTIVE' : 'READY'}
            </span>
          </div>
          <div className="mt-3">
            <p className="text-sm font-semibold">Screen-Off Pocket Mode</p>
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              Pitch-black OLED screen + wake lock listening
            </p>
          </div>
        </button>

        <button
          type="button"
          onClick={onToggleAlwaysListen}
          className={`flex min-h-[92px] flex-col justify-between rounded-2xl border p-4 text-left transition-colors ${
            alwaysListen
              ? 'border-[#E5A23C] bg-[#E5A23C]/12 text-zinc-900 dark:text-zinc-100'
              : 'border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#12161E] text-zinc-900 dark:text-zinc-100 hover:border-zinc-300 dark:hover:border-zinc-700'
          }`}
        >
          <div className="flex w-full items-center justify-between">
            <Mic
              className={`h-5 w-5 ${
                alwaysListen ? 'text-[#E5A23C]' : 'text-zinc-500'
              }`}
            />
            <span className="font-mono text-xs font-medium text-zinc-500 dark:text-zinc-400">
              {alwaysListen ? 'LISTENING' : 'MANUAL'}
            </span>
          </div>
          <div className="mt-3">
            <p className="text-sm font-semibold">
              Wake Word &ldquo;{userProfile.wakeWord}&rdquo;
            </p>
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              Continuous hands-free microphone trigger
            </p>
          </div>
        </button>

        <button
          type="button"
          onClick={onToggleNoiseShield}
          className={`flex min-h-[92px] flex-col justify-between rounded-2xl border p-4 text-left transition-colors cursor-pointer ${
            noiseShield
              ? 'border-sky-500 bg-sky-500/12 text-zinc-900 dark:text-zinc-100'
              : 'border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#12161E] text-zinc-900 dark:text-zinc-100 hover:border-zinc-300 dark:hover:border-zinc-700'
          }`}
        >
          <div className="flex w-full items-center justify-between">
            <Mic
              className={`h-5 w-5 ${
                noiseShield ? 'text-sky-500 dark:text-sky-400' : 'text-zinc-500'
              }`}
            />
            <span className="font-mono text-xs font-medium text-sky-600 dark:text-sky-400">
              {noiseShield ? 'SHIELD ON' : 'OFF'}
            </span>
          </div>
          <div className="mt-3">
            <p className="text-sm font-semibold">Noise Shield (Shor Filter)</p>
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              Isolates your voice in loud fans, traffic &amp; crowds
            </p>
          </div>
        </button>

        <button
          type="button"
          onClick={onToggleVoiceReply}
          className="flex min-h-[92px] flex-col justify-between rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#12161E] p-4 text-left hover:border-zinc-300 dark:hover:border-zinc-700 transition-colors cursor-pointer"
        >
          <div className="flex w-full items-center justify-between">
            {voiceReplyEnabled ? (
              <Volume2 className="h-5 w-5 text-[#E5A23C]" />
            ) : (
              <VolumeX className="h-5 w-5 text-zinc-500" />
            )}
            <span className="font-mono text-xs font-medium text-zinc-500 dark:text-zinc-400">
              {voiceReplyEnabled ? 'SPOKEN' : 'MUTED'}
            </span>
          </div>
          <div className="mt-3">
            <p className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
              Voice Replies
            </p>
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              Read confirmations &amp; answers aloud
            </p>
          </div>
        </button>

        <div className="flex min-h-[92px] flex-col justify-between rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#12161E] p-4 sm:col-span-2">
          <div className="flex w-full items-center justify-between">
            <div className="flex items-center gap-2">
              <Battery className="h-5 w-5 text-zinc-500" />
              <span className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                Battery &amp; Haptics
              </span>
            </div>
            <span className="font-mono text-xs font-medium tabular-nums text-zinc-600 dark:text-zinc-300">
              {deviceStatus.batteryLevel !== null
                ? `${Math.round(deviceStatus.batteryLevel * 100)}%${deviceStatus.batteryCharging ? ' · Charging' : ''}`
                : 'Browser Managed'}
            </span>
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <Vibrate className="h-4 w-4 text-zinc-500 shrink-0" />
            <button
              type="button"
              onClick={() => onVibrate('short')}
              className="min-h-[38px] rounded-lg border border-zinc-200 dark:border-zinc-700 px-3 text-xs text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800"
            >
              Short Buzz
            </button>
            <button
              type="button"
              onClick={() => onVibrate('double')}
              className="min-h-[38px] rounded-lg border border-zinc-200 dark:border-zinc-700 px-3 text-xs text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800"
            >
              Double Tap
            </button>
            <button
              type="button"
              onClick={() => onVibrate('sos')}
              className="min-h-[38px] rounded-lg border border-zinc-200 dark:border-zinc-700 px-3 text-xs text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800"
            >
              SOS Signal
            </button>
          </div>
        </div>
      </div>

      {/* Routines + Custom Builder */}
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="text-base font-semibold text-zinc-900 dark:text-zinc-100">
            Voice Routines
          </h3>
          <button
            type="button"
            onClick={() => setShowRoutineForm((v) => !v)}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-[#E5A23C] px-3.5 py-2 text-xs font-semibold text-zinc-950 hover:bg-[#D4912B] transition-colors"
          >
            {showRoutineForm ? <X className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
            <span>{showRoutineForm ? 'Close' : 'New Routine'}</span>
          </button>
        </div>

        {showRoutineForm && (
          <form
            onSubmit={handleCreateRoutine}
            className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#12161E] p-5 space-y-4"
          >
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-medium text-zinc-600 dark:text-zinc-400 mb-1.5">
                  Routine Name
                </label>
                <input
                  type="text"
                  required
                  value={routineName}
                  onChange={(e) => setRoutineName(e.target.value)}
                  placeholder="e.g. Deep Work Session"
                  className="w-full min-h-[42px] rounded-xl border border-zinc-300 dark:border-zinc-700 bg-zinc-50 dark:bg-[#0A0C10] px-3 text-sm text-zinc-900 dark:text-zinc-100 focus:border-[#E5A23C] focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-zinc-600 dark:text-zinc-400 mb-1.5">
                  Voice Trigger Phrase
                </label>
                <input
                  type="text"
                  required
                  value={routineTrigger}
                  onChange={(e) => setRoutineTrigger(e.target.value)}
                  placeholder="e.g. Focus mode start karo"
                  className="w-full min-h-[42px] rounded-xl border border-zinc-300 dark:border-zinc-700 bg-zinc-50 dark:bg-[#0A0C10] px-3 text-sm text-zinc-900 dark:text-zinc-100 focus:border-[#E5A23C] focus:outline-none"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
              <select
                value={rFlashlight}
                onChange={(e) =>
                  setRFlashlight(e.target.value as 'none' | 'on' | 'off')
                }
                aria-label="Routine flashlight action"
                className="min-h-[42px] rounded-xl border border-zinc-300 dark:border-zinc-700 bg-zinc-50 dark:bg-[#0A0C10] px-3 text-xs text-zinc-900 dark:text-zinc-100"
              >
                <option value="none">Flashlight: Unchanged</option>
                <option value="on">Flashlight: Turn On</option>
                <option value="off">Flashlight: Turn Off</option>
              </select>

              <label className="flex min-h-[42px] items-center gap-2 rounded-xl border border-zinc-300 dark:border-zinc-700 bg-zinc-50 dark:bg-[#0A0C10] px-3 text-xs text-zinc-800 dark:text-zinc-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={rPocket}
                  onChange={(e) => setRPocket(e.target.checked)}
                  className="accent-[#E5A23C]"
                />
                <span>Enable Pocket Mode</span>
              </label>

              <label className="flex min-h-[42px] items-center gap-2 rounded-xl border border-zinc-300 dark:border-zinc-700 bg-zinc-50 dark:bg-[#0A0C10] px-3 text-xs text-zinc-800 dark:text-zinc-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={rVibrate}
                  onChange={(e) => setRVibrate(e.target.checked)}
                  className="accent-[#E5A23C]"
                />
                <span>Vibrate Phone</span>
              </label>

              <input
                type="number"
                min={0}
                max={240}
                value={rTimerMins}
                onChange={(e) => setRTimerMins(e.target.value)}
                placeholder="Timer minutes (optional)"
                className="min-h-[42px] rounded-xl border border-zinc-300 dark:border-zinc-700 bg-zinc-50 dark:bg-[#0A0C10] px-3 text-xs text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400"
              />
            </div>

            <div className="flex justify-end">
              <button
                type="submit"
                className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-zinc-900 dark:bg-zinc-100 px-4 py-2 text-xs font-semibold text-white dark:text-zinc-900 hover:opacity-90"
              >
                <Check className="h-4 w-4" />
                <span>Save Routine</span>
              </button>
            </div>
          </form>
        )}

        <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
          {routines.map((routine) => (
            <div
              key={routine.id}
              className="flex flex-col justify-between rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#12161E] p-4"
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <p className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                    {routine.name}
                  </p>
                  {routine.id.startsWith('routine-custom-') && (
                    <button
                      type="button"
                      onClick={() => onDeleteRoutine(routine.id)}
                      aria-label={`Delete ${routine.name}`}
                      className="flex h-8 w-8 items-center justify-center rounded-lg text-zinc-400 hover:text-red-500"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
                <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
                  Say &ldquo;{routine.triggerPhrase}&rdquo; · {routine.description}
                </p>
              </div>
              <button
                type="button"
                onClick={() => onRunRoutine(routine)}
                className="mt-4 inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl bg-zinc-900 dark:bg-zinc-100 px-3.5 py-2 text-xs font-medium text-white dark:text-zinc-900 hover:opacity-90 transition-opacity"
              >
                <Play className="h-3.5 w-3.5" />
                <span>Run Routine</span>
              </button>
            </div>
          ))}
        </div>
      </div>

      {/* Timers, Stopwatch & Notes */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        {/* Countdown Timers */}
        <div className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#12161E] p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-base font-semibold text-zinc-900 dark:text-zinc-100">
              Countdown Timers
            </h3>
            <div className="flex items-center gap-1">
              {[
                {label: '1m', sec: 60},
                {label: '5m', sec: 300},
                {label: '25m', sec: 1500},
              ].map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() =>
                    onAddTimer(preset.sec, `${preset.label} Timer`)
                  }
                  className="min-h-[34px] rounded-lg border border-zinc-200 dark:border-zinc-700 px-2 text-xs font-mono text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800"
                >
                  +{preset.label}
                </button>
              ))}
            </div>
          </div>

          {timers.length === 0 ? (
            <p className="py-2 text-xs text-zinc-500 dark:text-zinc-400">
              Koi active timer nahi hai. &ldquo;5 minute ka timer lagao&rdquo; bolein.
            </p>
          ) : (
            <div className="divide-y divide-zinc-100 dark:divide-zinc-800">
              {timers.map((t) => (
                <div
                  key={t.id}
                  className="flex items-center justify-between gap-2 py-2.5 first:pt-0 last:pb-0"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Timer
                      className={`h-4 w-4 shrink-0 ${
                        t.finished ? 'text-[#E5A23C]' : 'text-zinc-500'
                      }`}
                    />
                    <div className="min-w-0">
                      <p className="text-xs font-medium text-zinc-900 dark:text-zinc-100 truncate">
                        {t.label}
                      </p>
                      <p className="font-mono text-sm font-semibold tabular-nums text-[#C8841D] dark:text-[#E5A23C]">
                        {t.finished ? 'Time Up!' : formatSeconds(t.remainingSeconds)}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    {!t.finished && (
                      <button
                        type="button"
                        onClick={() => onToggleTimer(t.id)}
                        aria-label={t.running ? 'Pause timer' : 'Resume timer'}
                        className="flex h-9 w-9 items-center justify-center rounded-lg border border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-300"
                      >
                        {t.running ? (
                          <Pause className="h-3.5 w-3.5" />
                        ) : (
                          <Play className="h-3.5 w-3.5" />
                        )}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onResetTimer(t.id)}
                      aria-label="Reset timer"
                      className="flex h-9 w-9 items-center justify-center rounded-lg border border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-300"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteTimer(t.id)}
                      aria-label="Delete timer"
                      className="flex h-9 w-9 items-center justify-center rounded-lg text-zinc-500 hover:text-red-500"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Live Stopwatch */}
        <div className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#12161E] p-5 space-y-4">
          <h3 className="text-base font-semibold text-zinc-900 dark:text-zinc-100">
            Stopwatch
          </h3>
          <p className="font-mono text-3xl font-bold tracking-tight tabular-nums text-zinc-900 dark:text-zinc-100">
            {formatStopwatch(swMs)}
          </p>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setSwRunning((r) => !r)}
              className="inline-flex min-h-[40px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#E5A23C] px-3 py-2 text-xs font-semibold text-zinc-950 hover:bg-[#D4912B]"
            >
              {swRunning ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
              <span>{swRunning ? 'Pause' : 'Start'}</span>
            </button>
            <button
              type="button"
              disabled={!swRunning && swMs === 0}
              onClick={() => setSwLaps((prev) => [formatStopwatch(swMs), ...prev].slice(0, 4))}
              className="inline-flex min-h-[40px] items-center gap-1 rounded-xl border border-zinc-200 dark:border-zinc-700 px-3 text-xs text-zinc-700 dark:text-zinc-300 disabled:opacity-40"
            >
              <Flag className="h-3.5 w-3.5" />
              <span>Lap</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setSwRunning(false);
                swMsRef.current = 0;
                setSwMs(0);
                setSwLaps([]);
              }}
              aria-label="Reset stopwatch"
              className="flex h-10 w-10 items-center justify-center rounded-xl border border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-300"
            >
              <RotateCcw className="h-3.5 w-3.5" />
            </button>
          </div>
          {swLaps.length > 0 && (
            <div className="space-y-1 border-t border-zinc-100 dark:border-zinc-800 pt-2.5 text-xs font-mono tabular-nums text-zinc-500">
              {swLaps.map((lap, i) => (
                <div key={`${lap}-${i}`} className="flex justify-between">
                  <span>Lap {swLaps.length - i}</span>
                  <span>{lap}</span>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Quick Voice Notes */}
        <div className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#12161E] p-5 space-y-4">
          <h3 className="text-base font-semibold text-zinc-900 dark:text-zinc-100">
            Quick Voice Notes
          </h3>
          <form onSubmit={handleSaveNote} className="flex gap-2">
            <input
              type="text"
              value={newNoteText}
              onChange={(e) => setNewNoteText(e.target.value)}
              placeholder="Note likhein..."
              className="min-h-[44px] flex-1 rounded-xl border border-zinc-300 dark:border-zinc-700 bg-zinc-50 dark:bg-[#0A0C10] px-3 text-sm text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:border-[#E5A23C] focus:outline-none"
            />
            <button
              type="submit"
              aria-label="Add note"
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 hover:opacity-90"
            >
              <Plus className="h-4 w-4" />
            </button>
          </form>

          {notes.length === 0 ? (
            <p className="py-2 text-xs text-zinc-500 dark:text-zinc-400">
              No saved notes yet.
            </p>
          ) : (
            <div className="divide-y divide-zinc-100 dark:divide-zinc-800 max-h-48 overflow-y-auto">
              {notes.map((n) => (
                <div
                  key={n.id}
                  className="flex items-start justify-between gap-2 py-2 first:pt-0 last:pb-0"
                >
                  <div className="min-w-0">
                    <p className="text-xs text-zinc-800 dark:text-zinc-200 break-words">
                      {n.content}
                    </p>
                    <p className="mt-0.5 text-[11px] text-zinc-500">{n.createdAt}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onDeleteNote(n.id)}
                    aria-label="Delete note"
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-zinc-400 hover:text-red-500"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </section>
  );
};
