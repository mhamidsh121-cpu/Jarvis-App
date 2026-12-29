import React, {useEffect, useState} from 'react';
import {
  Phone,
  MessageCircle,
  Flashlight,
  Moon,
  Timer,
  FileText,
  Vibrate,
  ExternalLink,
  MessageSquare,
  Play,
  UserPlus,
  AlarmClock,
  CheckSquare,
  Languages,
  Calculator,
  Copy,
  Check,
  Volume2,
  Sun,
  Camera,
  Brain,
  Music2,
  FolderOpen,
  Monitor,
  ShieldAlert,
  Wifi,
  BellRing,
  Trash2,
  Clock,
  Cloud,
  CloudRain,
  CloudSun,
  CloudSnow,
  CloudLightning,
  Wind,
  Droplets,
  Sunrise,
  Sunset,
  Globe,
  RefreshCw,
  Calendar,
  MapPin,
} from 'lucide-react';
import {
  AlarmItem,
  AppLaunchTarget,
  AssistantAction,
  LaunchBehavior,
  LocalMediaKind,
  TimeSnapshot,
  WeatherPayload,
} from '../types';
import {
  APP_TARGET_LABELS,
  buildExternalServiceUrl,
  buildSmsUrl,
  buildTelUrl,
  buildWhatsAppUrl,
} from '../services/deviceHardware';
import {formatTime12h} from '../utils/alarmCallSmsEngine';
import {buildTimeSnapshot} from '../utils/timeWeatherEngine';

interface ActionCardProps {
  action: AssistantAction;
  launchBehavior: LaunchBehavior;
  alarms?: AlarmItem[];
  onToggleFlashlight: (state: 'on' | 'off' | 'toggle') => void;
  onTogglePocketMode: (enabled: boolean) => void;
  onOpenCamera: (facing: 'environment' | 'user') => void;
  onOpenContacts: () => void;
  onOpenMediaLibrary?: (filter?: 'all' | LocalMediaKind) => void;
  onOpenAndroidBridge?: () => void;
  onSpeakText?: (text: string) => void;
  onToggleAlarm?: (id: string) => void;
  onDeleteAlarm?: (id: string) => void;
  onSnoozeAlarm?: (id: string, minutes?: number) => void;
  onStopAlarm?: (id?: string) => void;
  onTestAlarmRing?: (id: string) => void;
  onRequestWeatherCity?: (city: string) => void;
  onRequestTimeCity?: (city: string) => void;
}

export const ActionCard: React.FC<ActionCardProps> = ({
  action,
  alarms = [],
  onToggleFlashlight,
  onTogglePocketMode,
  onOpenCamera,
  onOpenContacts,
  onOpenMediaLibrary,
  onOpenAndroidBridge,
  onSpeakText,
  onToggleAlarm,
  onDeleteAlarm,
  onSnoozeAlarm,
  onStopAlarm,
  onTestAlarmRing,
  onRequestWeatherCity,
  onRequestTimeCity,
}) => {
  const [copied, setCopied] = useState(false);
  const p = action.params || {};

  const copyValue = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      // Ignore
    }
  };

  if (action.type === 'open_camera') {
    const facing = (p.facing === 'user' ? 'user' : 'environment') as
      | 'environment'
      | 'user';
    return (
      <div className="flex items-center justify-between gap-3 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#13171E] px-4 py-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#E5A23C]/15 text-[#E5A23C]">
            <Camera className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <p className="text-sm font-medium text-zinc-900 dark:text-zinc-100 truncate">
              {facing === 'user' ? 'Selfie Camera' : 'Phone Camera'}
            </p>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 truncate">
              Live viewfinder ready
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => onOpenCamera(facing)}
          className="min-h-[40px] shrink-0 whitespace-nowrap rounded-xl bg-[#E5A23C] px-3.5 py-2 text-xs font-semibold text-zinc-950 hover:opacity-90"
        >
          Open Camera
        </button>
      </div>
    );
  }

  if (action.type === 'remember_fact') {
    return (
      <div className="flex items-center gap-3 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#13171E] px-4 py-3">
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#E5A23C]/15 text-[#E5A23C]">
          <Brain className="h-4 w-4" />
        </div>
        <div className="min-w-0">
          <p className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
            Saved in Jarvis Memory
          </p>
          <p className="text-sm font-medium text-zinc-900 dark:text-zinc-100 truncate">
            {String(p.fact || '')}
          </p>
        </div>
      </div>
    );
  }

  if (action.type === 'open_app_or_search') {
    const target = (String(p.target || 'google') as AppLaunchTarget);
    const query = String(p.query || '');
    const href = action.launchUrl || buildExternalServiceUrl(target, query);
    const label = APP_TARGET_LABELS[target] || 'App';
    return (
      <div className="flex items-center justify-between gap-3 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#13171E] px-4 py-3">
        <div className="min-w-0">
          <p className="text-sm font-medium text-zinc-900 dark:text-zinc-100 truncate">
            {label}
          </p>
          <p className="text-xs text-zinc-500 dark:text-zinc-400 truncate">
            {query || 'Direct launch'}
          </p>
        </div>
        <a
          href={href}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex min-h-[40px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl bg-[#E5A23C] px-4 py-2 text-xs font-semibold text-zinc-950 hover:opacity-90 transition-opacity"
        >
          <ExternalLink className="h-3.5 w-3.5" />
          <span>Open {label}</span>
        </a>
      </div>
    );
  }

  if (action.type === 'play_song') {
    const title = String(p.resolvedTitle || p.query || 'Music Track');
    const playedInApp = Boolean(p.playedInApp);
    const href =
      action.launchUrl || buildExternalServiceUrl('youtube', String(p.query || ''));
    return (
      <div className="flex items-center justify-between gap-3 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#13171E] px-4 py-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#E5A23C]/15 text-[#E5A23C]">
            <Music2 className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <p className="text-sm font-medium text-zinc-900 dark:text-zinc-100 truncate">
              {title}
            </p>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 truncate">
              {playedInApp ? 'Playing directly inside Jarvis' : 'YouTube Direct Link'}
            </p>
          </div>
        </div>
        <a
          href={href}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex min-h-[40px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl border border-zinc-300 dark:border-zinc-700 px-3 py-2 text-xs font-medium text-zinc-800 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800"
        >
          <ExternalLink className="h-3.5 w-3.5" />
          <span>YouTube</span>
        </a>
      </div>
    );
  }

  if (action.type === 'stop_song') {
    return (
      <div className="flex items-center gap-3 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#13171E] px-4 py-3">
        <Music2 className="h-4 w-4 text-zinc-500 shrink-0" />
        <p className="text-xs font-medium text-zinc-700 dark:text-zinc-300">
          Song playback stopped
        </p>
      </div>
    );
  }

  if (action.type === 'media_control') {
    const op = String(p.operation || 'control');
    const labels: Record<string, string> = {
      pause: 'Playback paused',
      resume: 'Playback resumed',
      replay: 'Replaying from start',
      next: 'Switched to next track',
      previous: 'Switched to previous track',
      stop: 'Playback stopped',
      mute: 'Audio muted',
      unmute: 'Audio unmuted',
      volume_up: 'Volume increased',
      volume_down: 'Volume lowered',
    };
    return (
      <div className="flex items-center gap-3 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#13171E] px-4 py-3">
        <Music2 className="h-4 w-4 text-[#E5A23C] shrink-0" />
        <p className="text-xs font-medium text-zinc-700 dark:text-zinc-300 truncate">
          {action.detail || labels[op] || 'Media control applied'}
        </p>
      </div>
    );
  }

  if (action.type === 'open_media_library' || action.type === 'play_local_media') {
    const filter = (String(p.filter || p.kind || 'all') as 'all' | LocalMediaKind);
    return (
      <div className="flex items-center justify-between gap-3 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#13171E] px-4 py-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#E5A23C]/15 text-[#E5A23C]">
            <FolderOpen className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <p className="text-sm font-medium text-zinc-900 dark:text-zinc-100 truncate">
              Phone Media · {filter === 'audio' ? 'MP3 Songs' : filter === 'video' ? 'Movies' : filter === 'image' ? 'Gallery' : 'Library'}
            </p>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 truncate">
              {action.detail || 'Select phone MP3, movies & gallery files'}
            </p>
          </div>
        </div>
        {onOpenMediaLibrary && (
          <button
            type="button"
            onClick={() => onOpenMediaLibrary(filter)}
            className="min-h-[40px] shrink-0 whitespace-nowrap rounded-xl bg-[#E5A23C] px-3.5 py-2 text-xs font-semibold text-zinc-950 hover:opacity-90 cursor-pointer"
          >
            Open Media
          </button>
        )}
      </div>
    );
  }

  if (action.type === 'toggle_flashlight') {
    const desired = String(p.state || 'toggle');
    return (
      <div className="flex items-center justify-between gap-3 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#13171E] px-4 py-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#E5A23C]/15 text-[#E5A23C]">
            <Flashlight className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <p className="text-sm font-medium text-zinc-900 dark:text-zinc-100 truncate">
              Flashlight {desired === 'off' ? 'Off' : 'On'}
            </p>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 truncate">
              {action.detail || 'Applied'}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => onToggleFlashlight('toggle')}
          className="min-h-[40px] shrink-0 whitespace-nowrap rounded-xl border border-zinc-300 dark:border-zinc-700 px-3 py-1.5 text-xs font-medium text-zinc-800 dark:text-zinc-200"
        >
          Toggle
        </button>
      </div>
    );
  }

  if (action.type === 'make_phone_call') {
    return (
      <DirectCallCard
        contactName={String(p.contactName || 'Direct Call')}
        initialPhone={String(p.phoneNumber || '').trim()}
        detail={action.detail}
        onOpenContacts={onOpenContacts}
      />
    );
  }

  if (action.type === 'send_whatsapp_message') {
    return (
      <DirectWhatsAppCard
        contactName={String(p.contactName || 'WhatsApp')}
        phone={String(p.phoneNumber || '').trim()}
        initialMessage={String(p.message || '').trim()}
        detail={action.detail}
        onOpenContacts={onOpenContacts}
      />
    );
  }

  if (action.type === 'open_workspace_cloud') {
    const mode = String(p.section || 'cloud');
    return (
      <div
        data-testid="workspace-cloud-action-card"
        className="flex items-center justify-between gap-3 rounded-2xl border border-sky-500/30 bg-white dark:bg-[#0D1524] px-4 py-3"
      >
        <div className="min-w-0">
          <p className="text-sm font-medium text-zinc-900 dark:text-sky-50 truncate">
            {mode === 'drive'
              ? 'Google Drive Memory Backup'
              : mode === 'gmail'
                ? 'Gmail Inbox & Compose'
                : 'Gmail & Google Drive Cloud'}
          </p>
          <p className="text-xs text-zinc-500 dark:text-slate-400 truncate">
            {action.detail || 'Cloud panel opened'}
          </p>
        </div>
      </div>
    );
  }

  if (action.type === 'send_sms') {
    return (
      <DirectSmsCard
        contactName={String(p.contactName || 'Direct SMS')}
        initialPhone={String(p.phoneNumber || '').trim()}
        initialMessage={String(p.message || '').trim()}
        detail={action.detail}
        onOpenContacts={onOpenContacts}
      />
    );
  }

  if (action.type === 'set_alarm' || action.type === 'manage_alarm') {
    const targetId = typeof p.alarmId === 'string' ? p.alarmId : '';
    const targetTime = String(p.time24 || '');
    const targetLabel = String(p.label || 'Alarm');
    const matchedAlarm =
      (targetId ? alarms.find((a) => a.id === targetId) : undefined) ||
      (targetTime
        ? alarms.find((a) => a.time24 === targetTime)
        : undefined);

    return (
      <AlarmControlCard
        mode={action.type}
        operation={String(p.operation || 'set')}
        time24={targetTime || matchedAlarm?.time24 || '07:00'}
        label={targetLabel}
        detail={action.detail}
        matchedAlarm={matchedAlarm}
        allAlarms={alarms}
        onToggleAlarm={onToggleAlarm}
        onDeleteAlarm={onDeleteAlarm}
        onSnoozeAlarm={onSnoozeAlarm}
        onStopAlarm={onStopAlarm}
        onTestAlarmRing={onTestAlarmRing}
      />
    );
  }

  if (action.type === 'set_timer') {
    const sec = Number(p.durationSeconds || 60);
    return (
      <div className="flex items-center gap-3 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#13171E] px-4 py-3">
        <Timer className="h-4 w-4 text-[#E5A23C] shrink-0" />
        <p className="text-sm font-medium text-zinc-900 dark:text-zinc-100">
          {String(p.label || 'Timer')} · {Math.floor(sec / 60)}m {sec % 60}s
        </p>
      </div>
    );
  }

  if (action.type === 'show_calculation') {
    const expr = String(p.expression || '');
    const result = String(p.result || '');
    return (
      <div className="flex items-center justify-between gap-3 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#13171E] px-4 py-3">
        <div className="flex items-center gap-3 min-w-0">
          <Calculator className="h-4 w-4 text-[#E5A23C] shrink-0" />
          <div className="min-w-0">
            <p className="font-mono text-xs text-zinc-500 truncate">{expr}</p>
            <p className="font-mono text-base font-bold tabular-nums text-zinc-900 dark:text-zinc-100">
              = {result}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => copyValue(result)}
          className="inline-flex min-h-[38px] items-center gap-1 rounded-xl border border-zinc-300 dark:border-zinc-700 px-3 text-xs text-zinc-700 dark:text-zinc-200"
        >
          {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
          <span>{copied ? 'Copied' : 'Copy'}</span>
        </button>
      </div>
    );
  }

  if (action.type === 'translate_text') {
    const translated = String(p.translatedText || '');
    return (
      <div className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#13171E] p-3.5 space-y-2">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-1.5 text-xs text-zinc-500">
            <Languages className="h-3.5 w-3.5 text-[#E5A23C]" />
            <span>{String(p.targetLanguage || 'Translation')}</span>
          </div>
          <div className="flex items-center gap-1">
            {onSpeakText && (
              <button
                type="button"
                onClick={() => onSpeakText(translated)}
                aria-label="Speak translation"
                className="flex h-8 w-8 items-center justify-center rounded-lg text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800"
              >
                <Volume2 className="h-3.5 w-3.5" />
              </button>
            )}
            <button
              type="button"
              onClick={() => copyValue(translated)}
              className="inline-flex h-8 items-center gap-1 rounded-lg border border-zinc-200 dark:border-zinc-700 px-2.5 text-xs text-zinc-700 dark:text-zinc-200"
            >
              {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              <span>{copied ? 'Copied' : 'Copy'}</span>
            </button>
          </div>
        </div>
        <p className="text-sm font-medium text-zinc-900 dark:text-zinc-100">
          {translated}
        </p>
      </div>
    );
  }

  if (action.type === 'manage_task') {
    return (
      <div className="flex items-center gap-3 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#13171E] px-4 py-3">
        <CheckSquare className="h-4 w-4 text-emerald-500 shrink-0" />
        <p className="text-sm text-zinc-900 dark:text-zinc-100 truncate">
          {String(p.title || '')}
        </p>
      </div>
    );
  }

  if (action.type === 'save_note') {
    return (
      <div className="flex items-center gap-3 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#13171E] px-4 py-3">
        <FileText className="h-4 w-4 text-zinc-500 shrink-0" />
        <p className="text-sm text-zinc-900 dark:text-zinc-100 truncate">
          {String(p.content || '')}
        </p>
      </div>
    );
  }

  if (action.type === 'toggle_pocket_mode') {
    const enabled = Boolean(p.enabled);
    return (
      <div className="flex items-center justify-between gap-3 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#13171E] px-4 py-3">
        <div className="flex items-center gap-2.5">
          <Moon className="h-4 w-4 text-[#E5A23C]" />
          <p className="text-sm font-medium text-zinc-900 dark:text-zinc-100">
            Off-Screen Mode {enabled ? 'On' : 'Off'}
          </p>
        </div>
        <button
          type="button"
          onClick={() => onTogglePocketMode(!enabled)}
          className="min-h-[38px] rounded-xl border border-zinc-300 dark:border-zinc-700 px-3 text-xs font-medium text-zinc-800 dark:text-zinc-200"
        >
          {enabled ? 'Wake' : 'Enable'}
        </button>
      </div>
    );
  }

  if (action.type === 'set_theme') {
    const mode = String(p.mode || 'dark');
    return (
      <div className="flex items-center gap-2.5 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#13171E] px-4 py-3">
        {mode === 'light' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
        <p className="text-xs font-medium text-zinc-800 dark:text-zinc-200">
          {mode === 'light' ? 'Light Mode' : 'Dark Mode'}
        </p>
      </div>
    );
  }

  if (action.type === 'control_display') {
    return (
      <div className="flex items-center gap-3 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#13171E] px-4 py-3">
        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#E5A23C]/15 text-[#E5A23C]">
          <Monitor className="h-4 w-4" />
        </div>
        <div className="min-w-0">
          <p className="text-xs font-semibold text-zinc-900 dark:text-zinc-100 truncate">
            Display Control
          </p>
          <p className="text-xs text-zinc-500 dark:text-zinc-400 truncate">
            {action.detail || 'Display updated'}
          </p>
        </div>
      </div>
    );
  }

  if (action.type === 'device_system_control') {
    const op = String(p.operation || 'system');
    const isUnsupported = action.status === 'unsupported';
    const isFailed = action.status === 'failed';
    const opLabels: Record<string, string> = {
      check_connectivity: 'Internet & AI Connectivity',
      silent_mode: 'Silent / Do Not Disturb Mode',
      ring_mode: 'Normal Ring Mode',
      vibrate_mode: 'Vibrate Mode',
      open_settings: 'Android System Settings',
      read_notifications: 'Android Notifications',
      take_screenshot: 'Device Screenshot',
    };
    return (
      <div
        data-testid="device-system-action-card"
        data-status={action.status || 'pending'}
        className={`flex items-center justify-between gap-3 rounded-2xl border px-4 py-3 ${
          isUnsupported
            ? 'border-amber-500/40 bg-amber-500/10'
            : isFailed
              ? 'border-red-500/40 bg-red-500/10'
              : 'border-emerald-500/35 bg-white dark:bg-[#13171E]'
        }`}
      >
        <div className="flex items-center gap-3 min-w-0">
          <div
            className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
              isUnsupported
                ? 'bg-amber-500/20 text-amber-500'
                : isFailed
                  ? 'bg-red-500/20 text-red-500'
                  : 'bg-emerald-500/15 text-emerald-500'
            }`}
          >
            {op === 'check_connectivity' ? (
              <Wifi className="h-4 w-4" />
            ) : isUnsupported || isFailed ? (
              <ShieldAlert className="h-4 w-4" />
            ) : (
              <Check className="h-4 w-4" />
            )}
          </div>
          <div className="min-w-0">
            <p className="text-sm font-medium text-zinc-900 dark:text-zinc-100 truncate">
              {opLabels[op] || 'Device Control'}
            </p>
            <p
              className={`text-xs truncate ${
                isUnsupported
                  ? 'text-amber-700 dark:text-amber-300'
                  : isFailed
                    ? 'text-red-600 dark:text-red-400'
                    : 'text-zinc-500 dark:text-zinc-400'
              }`}
            >
              {action.detail ||
                (isUnsupported
                  ? 'Android APK / Native Bridge required'
                  : 'Verified')}
            </p>
          </div>
        </div>
        {isUnsupported && onOpenAndroidBridge && (
          <button
            type="button"
            onClick={onOpenAndroidBridge}
            className="min-h-[38px] shrink-0 whitespace-nowrap rounded-xl border border-amber-500/50 bg-amber-500/15 px-3 py-1.5 text-xs font-semibold text-amber-800 dark:text-amber-200 hover:bg-amber-500/25 cursor-pointer"
          >
            APK Setup
          </button>
        )}
      </div>
    );
  }

  if (action.type === 'sleep_assistant') {
    return (
      <div
        data-testid="sleep-mode-action-card"
        className="flex items-center gap-3 rounded-2xl border border-sky-500/30 bg-white dark:bg-[#13171E] px-4 py-3"
      >
        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-sky-500/15 text-sky-400">
          <Moon className="h-4 w-4" />
        </div>
        <div className="min-w-0">
          <p className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
            Sleep Mode Active
          </p>
          <p className="text-xs text-zinc-500 dark:text-zinc-400 truncate">
            {action.detail || 'Wake-word detection ready — say "Jarvis" anytime'}
          </p>
        </div>
      </div>
    );
  }

  if (action.type === 'vibrate_phone') {
    return (
      <div className="flex items-center gap-2.5 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#13171E] px-4 py-3">
        <Vibrate className="h-4 w-4 text-zinc-500" />
        <p className="text-xs text-zinc-700 dark:text-zinc-300">Vibrated</p>
      </div>
    );
  }

  if (action.type === 'run_routine') {
    return (
      <div className="flex items-center gap-2.5 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#13171E] px-4 py-3">
        <Play className="h-4 w-4 text-[#E5A23C]" />
        <p className="text-xs text-zinc-700 dark:text-zinc-300">
          {String(p.routineName || 'Routine')}
        </p>
      </div>
    );
  }

  if (action.type === 'get_weather_info') {
    const weatherData = p.weatherData as WeatherPayload | undefined;
    return (
      <WeatherHudCard
        weather={weatherData}
        detail={action.detail}
        onRequestCity={onRequestWeatherCity}
      />
    );
  }

  if (action.type === 'get_time_info') {
    const timeData = p.timeData as TimeSnapshot | undefined;
    return (
      <TimeWorldClockCard
        initialSnapshot={timeData}
        onRequestCity={onRequestTimeCity}
      />
    );
  }

  return null;
};

interface DirectWhatsAppCardProps {
  contactName: string;
  phone: string;
  initialMessage: string;
  detail?: string;
  onOpenContacts: () => void;
}

const DirectWhatsAppCard: React.FC<DirectWhatsAppCardProps> = ({
  contactName,
  phone,
  initialMessage,
  detail,
  onOpenContacts,
}) => {
  const [messageDraft, setMessageDraft] = useState(initialMessage);
  const waUrl = buildWhatsAppUrl(phone, messageDraft);

  return (
    <div
      data-testid="direct-whatsapp-card"
      className="rounded-2xl border border-emerald-500/35 bg-white dark:bg-[#0D1524] p-4 space-y-3"
    >
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-500">
            <MessageCircle className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <p className="text-sm font-semibold text-zinc-900 dark:text-sky-50 truncate">
              Direct WhatsApp · {contactName}
            </p>
            <p className="font-mono text-[11px] tabular-nums text-zinc-500 dark:text-slate-400 truncate">
              {phone || 'No phone number saved'}
              {detail ? ` · ${detail}` : ''}
            </p>
          </div>
        </div>
        {!phone && (
          <button
            type="button"
            onClick={onOpenContacts}
            className="inline-flex min-h-[36px] shrink-0 items-center gap-1 rounded-xl border border-zinc-300 dark:border-slate-700 px-2.5 text-xs font-medium text-zinc-700 dark:text-slate-200 hover:bg-zinc-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <UserPlus className="h-3.5 w-3.5" />
            <span>Add Number</span>
          </button>
        )}
      </div>

      <div className="flex items-center gap-2">
        <input
          type="text"
          value={messageDraft}
          onChange={(e) => setMessageDraft(e.target.value)}
          placeholder="Message likhein..."
          aria-label="Edit WhatsApp message before sending"
          className="min-h-[40px] min-w-0 flex-1 rounded-xl border border-zinc-200 dark:border-slate-700 bg-zinc-50 dark:bg-[#080E1A] px-3 text-xs text-zinc-900 dark:text-slate-100 placeholder:text-zinc-400 focus:border-emerald-500 focus:outline-none"
        />
        <a
          href={waUrl}
          target="_blank"
          rel="noopener noreferrer"
          data-testid="direct-whatsapp-send-link"
          className="inline-flex min-h-[40px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-500 transition-colors"
        >
          <ExternalLink className="h-3.5 w-3.5" />
          <span>Send on WhatsApp</span>
        </a>
      </div>
    </div>
  );
};

interface DirectCallCardProps {
  contactName: string;
  initialPhone: string;
  detail?: string;
  onOpenContacts: () => void;
}

const DirectCallCard: React.FC<DirectCallCardProps> = ({
  contactName,
  initialPhone,
  detail,
  onOpenContacts,
}) => {
  const [phoneDraft, setPhoneDraft] = useState(initialPhone);
  const cleanPhone = phoneDraft.trim();
  const telUrl = cleanPhone ? buildTelUrl(cleanPhone) : '';
  const smsUrl = cleanPhone ? buildSmsUrl(cleanPhone, '') : '';
  const waUrl = cleanPhone ? buildWhatsAppUrl(cleanPhone, '') : '';

  return (
    <div
      data-testid="direct-call-card"
      className="rounded-2xl border border-emerald-500/35 bg-white dark:bg-[#0D1524] p-4 space-y-3"
    >
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-500">
            <Phone className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <p className="text-sm font-semibold text-zinc-900 dark:text-sky-50 truncate">
              Direct Call · {contactName}
            </p>
            <p className="font-mono text-[11px] tabular-nums text-zinc-500 dark:text-slate-400 truncate">
              {cleanPhone || 'Enter number or open Contacts'}
              {detail ? ` · ${detail}` : ''}
            </p>
          </div>
        </div>
        {!cleanPhone && (
          <button
            type="button"
            onClick={onOpenContacts}
            className="inline-flex min-h-[36px] shrink-0 items-center gap-1 rounded-xl border border-zinc-300 dark:border-slate-700 px-2.5 text-xs font-medium text-zinc-700 dark:text-slate-200 hover:bg-zinc-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <UserPlus className="h-3.5 w-3.5" />
            <span>Contacts</span>
          </button>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <input
          type="tel"
          value={phoneDraft}
          onChange={(e) => setPhoneDraft(e.target.value)}
          placeholder="+923001234567"
          aria-label="Edit phone number before calling"
          className="min-h-[40px] min-w-[140px] flex-1 rounded-xl border border-zinc-200 dark:border-slate-700 bg-zinc-50 dark:bg-[#080E1A] px-3 font-mono text-xs text-zinc-900 dark:text-slate-100 placeholder:text-zinc-400 focus:border-emerald-500 focus:outline-none"
        />
        {cleanPhone ? (
          <>
            <a
              href={telUrl}
              data-testid="direct-call-dial-link"
              className="inline-flex min-h-[40px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-500 transition-colors"
            >
              <Phone className="h-3.5 w-3.5" />
              <span>Call Now</span>
            </a>
            <a
              href={smsUrl}
              aria-label={`SMS ${contactName}`}
              className="inline-flex min-h-[40px] shrink-0 items-center gap-1 whitespace-nowrap rounded-xl border border-sky-500/35 bg-sky-500/10 px-3 py-2 text-xs font-medium text-sky-700 dark:text-sky-300 hover:bg-sky-500/20 transition-colors"
            >
              <MessageSquare className="h-3.5 w-3.5" />
              <span>SMS</span>
            </a>
            <a
              href={waUrl}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={`WhatsApp ${contactName}`}
              className="inline-flex min-h-[40px] shrink-0 items-center gap-1 whitespace-nowrap rounded-xl border border-zinc-200 dark:border-slate-700 px-3 py-2 text-xs font-medium text-zinc-700 dark:text-slate-200 hover:bg-zinc-100 dark:hover:bg-slate-800 transition-colors"
            >
              <MessageCircle className="h-3.5 w-3.5" />
              <span>WA</span>
            </a>
          </>
        ) : (
          <button
            type="button"
            onClick={onOpenContacts}
            className="inline-flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white cursor-pointer"
          >
            <UserPlus className="h-3.5 w-3.5" />
            <span>Pick Contact</span>
          </button>
        )}
      </div>
    </div>
  );
};

interface DirectSmsCardProps {
  contactName: string;
  initialPhone: string;
  initialMessage: string;
  detail?: string;
  onOpenContacts: () => void;
}

const DirectSmsCard: React.FC<DirectSmsCardProps> = ({
  contactName,
  initialPhone,
  initialMessage,
  detail,
  onOpenContacts,
}) => {
  const [phoneDraft, setPhoneDraft] = useState(initialPhone);
  const [messageDraft, setMessageDraft] = useState(initialMessage);
  const cleanPhone = phoneDraft.trim();
  const smsUrl = cleanPhone ? buildSmsUrl(cleanPhone, messageDraft) : '';

  return (
    <div
      data-testid="direct-sms-card"
      className="rounded-2xl border border-sky-500/35 bg-white dark:bg-[#0D1524] p-4 space-y-3"
    >
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-sky-500/15 text-sky-500">
            <MessageSquare className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <p className="text-sm font-semibold text-zinc-900 dark:text-sky-50 truncate">
              Direct SMS · {contactName}
            </p>
            <p className="font-mono text-[11px] tabular-nums text-zinc-500 dark:text-slate-400 truncate">
              {cleanPhone || 'Offline SIM SMS · Enter number'}
              {detail ? ` · ${detail}` : ''}
            </p>
          </div>
        </div>
        {!cleanPhone && (
          <button
            type="button"
            onClick={onOpenContacts}
            className="inline-flex min-h-[36px] shrink-0 items-center gap-1 rounded-xl border border-zinc-300 dark:border-slate-700 px-2.5 text-xs font-medium text-zinc-700 dark:text-slate-200 hover:bg-zinc-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <UserPlus className="h-3.5 w-3.5" />
            <span>Contacts</span>
          </button>
        )}
      </div>

      {!initialPhone && (
        <input
          type="tel"
          value={phoneDraft}
          onChange={(e) => setPhoneDraft(e.target.value)}
          placeholder="Phone number (e.g. 03001234567)"
          aria-label="Phone number for direct SMS"
          className="w-full min-h-[38px] rounded-xl border border-zinc-200 dark:border-slate-700 bg-zinc-50 dark:bg-[#080E1A] px-3 font-mono text-xs text-zinc-900 dark:text-slate-100 placeholder:text-zinc-400 focus:border-sky-500 focus:outline-none"
        />
      )}

      <div className="flex items-center gap-2">
        <input
          type="text"
          value={messageDraft}
          onChange={(e) => setMessageDraft(e.target.value)}
          placeholder="SMS message likhein..."
          aria-label="Edit SMS message before sending"
          className="min-h-[40px] min-w-0 flex-1 rounded-xl border border-zinc-200 dark:border-slate-700 bg-zinc-50 dark:bg-[#080E1A] px-3 text-xs text-zinc-900 dark:text-slate-100 placeholder:text-zinc-400 focus:border-sky-500 focus:outline-none"
        />
        {cleanPhone ? (
          <a
            href={smsUrl}
            data-testid="direct-sms-send-link"
            className="inline-flex min-h-[40px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl bg-sky-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-sky-400 transition-colors"
          >
            <MessageSquare className="h-3.5 w-3.5" />
            <span>Send SMS Now</span>
          </a>
        ) : (
          <button
            type="button"
            onClick={onOpenContacts}
            className="inline-flex min-h-[40px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl border border-sky-500/40 bg-sky-500/15 px-3.5 py-2 text-xs font-semibold text-sky-700 dark:text-sky-300 cursor-pointer"
          >
            <UserPlus className="h-3.5 w-3.5" />
            <span>Pick Contact</span>
          </button>
        )}
      </div>
    </div>
  );
};

interface AlarmControlCardProps {
  mode: 'set_alarm' | 'manage_alarm';
  operation: string;
  time24: string;
  label: string;
  detail?: string;
  matchedAlarm?: AlarmItem;
  allAlarms: AlarmItem[];
  onToggleAlarm?: (id: string) => void;
  onDeleteAlarm?: (id: string) => void;
  onSnoozeAlarm?: (id: string, minutes?: number) => void;
  onStopAlarm?: (id?: string) => void;
  onTestAlarmRing?: (id: string) => void;
}

const AlarmControlCard: React.FC<AlarmControlCardProps> = ({
  mode,
  operation,
  time24,
  label,
  detail,
  matchedAlarm,
  allAlarms,
  onToggleAlarm,
  onDeleteAlarm,
  onSnoozeAlarm,
  onStopAlarm,
  onTestAlarmRing,
}) => {
  const showList = mode === 'manage_alarm' && (operation === 'list' || !matchedAlarm);

  if (showList) {
    return (
      <div
        data-testid="alarm-control-card"
        className="rounded-2xl border border-[#E5A23C]/40 bg-white dark:bg-[#0D1524] p-4 space-y-3"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#E5A23C]/15 text-[#E5A23C]">
              <AlarmClock className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <p className="text-sm font-semibold text-zinc-900 dark:text-sky-50 truncate">
                Alarm Control
              </p>
              <p className="text-xs text-zinc-500 dark:text-slate-400 truncate">
                {detail || `${allAlarms.filter((a) => a.enabled).length} active · ${allAlarms.length} total`}
              </p>
            </div>
          </div>
        </div>

        {allAlarms.length === 0 ? (
          <p className="text-xs text-zinc-500 dark:text-slate-400">
            Abhi koi alarm set nahi hai. &ldquo;Subah 7 baje ka alarm lagao&rdquo; bolein.
          </p>
        ) : (
          <div className="divide-y divide-zinc-100 dark:divide-slate-800">
            {allAlarms.slice(0, 5).map((alarm) => (
              <div
                key={alarm.id}
                className="flex items-center justify-between gap-2 py-2 first:pt-0 last:pb-0"
              >
                <div className="min-w-0">
                  <p className="font-mono text-xs font-semibold tabular-nums text-zinc-900 dark:text-sky-50">
                    {formatTime12h(alarm.time24)}{' '}
                    <span className="text-[11px] font-normal text-zinc-500 dark:text-slate-400">
                      ({alarm.time24})
                    </span>
                  </p>
                  <p className="text-[11px] text-zinc-500 dark:text-slate-400 truncate">
                    {alarm.label}
                  </p>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {alarm.ringing && onSnoozeAlarm && onStopAlarm ? (
                    <>
                      <button
                        type="button"
                        onClick={() => onSnoozeAlarm(alarm.id, 5)}
                        className="min-h-[32px] rounded-lg border border-[#E5A23C]/50 px-2.5 text-[11px] font-semibold text-[#C8841D] dark:text-[#E5A23C] cursor-pointer"
                      >
                        Snooze 5m
                      </button>
                      <button
                        type="button"
                        onClick={() => onStopAlarm(alarm.id)}
                        className="min-h-[32px] rounded-lg bg-[#E5A23C] px-2.5 text-[11px] font-semibold text-zinc-950 cursor-pointer"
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
                          aria-label={`Test ring alarm ${alarm.time24}`}
                          title="Test ring"
                          className="flex h-8 w-8 items-center justify-center rounded-lg border border-zinc-200 dark:border-slate-700 text-zinc-500 dark:text-slate-300 hover:text-[#E5A23C] cursor-pointer"
                        >
                          <BellRing className="h-3.5 w-3.5" />
                        </button>
                      )}
                      {onToggleAlarm && (
                        <button
                          type="button"
                          onClick={() => onToggleAlarm(alarm.id)}
                          className={`min-h-[32px] rounded-lg px-2.5 text-[11px] font-semibold transition-colors cursor-pointer ${
                            alarm.enabled
                              ? 'bg-[#E5A23C] text-zinc-950'
                              : 'border border-zinc-300 dark:border-slate-700 text-zinc-600 dark:text-slate-400'
                          }`}
                        >
                          {alarm.enabled ? 'ON' : 'OFF'}
                        </button>
                      )}
                      {onDeleteAlarm && (
                        <button
                          type="button"
                          onClick={() => onDeleteAlarm(alarm.id)}
                          aria-label={`Delete alarm ${alarm.time24}`}
                          className="flex h-8 w-8 items-center justify-center rounded-lg text-zinc-400 hover:text-red-500 cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    );
  }

  const alarm = matchedAlarm;
  const displayTime24 = alarm?.time24 || time24;
  const displayLabel = alarm?.label || label;

  return (
    <div
      data-testid="alarm-control-card"
      className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#E5A23C]/40 bg-white dark:bg-[#0D1524] px-4 py-3"
    >
      <div className="flex items-center gap-3 min-w-0">
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#E5A23C]/15 text-[#E5A23C]">
          <AlarmClock className="h-4 w-4" />
        </div>
        <div className="min-w-0">
          <p className="font-mono text-sm font-semibold tabular-nums text-zinc-900 dark:text-sky-50">
            {formatTime12h(displayTime24)}{' '}
            <span className="text-xs font-normal text-zinc-500 dark:text-slate-400">
              ({displayTime24})
            </span>
          </p>
          <p className="text-xs text-zinc-500 dark:text-slate-400 truncate">
            {displayLabel}
            {detail ? ` · ${detail}` : ''}
          </p>
        </div>
      </div>

      {alarm ? (
        <div className="flex items-center gap-1.5 shrink-0">
          {alarm.ringing && onSnoozeAlarm && onStopAlarm ? (
            <>
              <button
                type="button"
                onClick={() => onSnoozeAlarm(alarm.id, 5)}
                className="inline-flex min-h-[36px] items-center gap-1 rounded-xl border border-[#E5A23C]/50 px-3 text-xs font-semibold text-[#C8841D] dark:text-[#E5A23C] cursor-pointer"
              >
                <Clock className="h-3.5 w-3.5" />
                <span>Snooze 5m</span>
              </button>
              <button
                type="button"
                onClick={() => onStopAlarm(alarm.id)}
                className="min-h-[36px] rounded-xl bg-[#E5A23C] px-3.5 text-xs font-semibold text-zinc-950 cursor-pointer"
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
                  aria-label="Test alarm ringtone"
                  title="Test Ring"
                  className="inline-flex min-h-[36px] items-center gap-1 rounded-xl border border-zinc-200 dark:border-slate-700 px-2.5 text-xs font-medium text-zinc-600 dark:text-slate-300 hover:border-[#E5A23C]/60 hover:text-[#E5A23C] cursor-pointer"
                >
                  <BellRing className="h-3.5 w-3.5" />
                  <span>Test</span>
                </button>
              )}
              {onToggleAlarm && (
                <button
                  type="button"
                  data-testid="alarm-card-toggle"
                  onClick={() => onToggleAlarm(alarm.id)}
                  className={`min-h-[36px] rounded-xl px-3.5 text-xs font-semibold transition-colors cursor-pointer ${
                    alarm.enabled
                      ? 'bg-[#E5A23C] text-zinc-950'
                      : 'border border-zinc-300 dark:border-slate-700 text-zinc-600 dark:text-slate-400'
                  }`}
                >
                  {alarm.enabled ? 'ON' : 'OFF'}
                </button>
              )}
              {onDeleteAlarm && (
                <button
                  type="button"
                  onClick={() => onDeleteAlarm(alarm.id)}
                  aria-label={`Delete alarm ${displayLabel}`}
                  className="flex h-9 w-9 items-center justify-center rounded-xl text-zinc-400 hover:text-red-500 cursor-pointer"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              )}
            </>
          )}
        </div>
      ) : (
        <span className="font-mono text-[11px] uppercase tracking-wider text-zinc-500 dark:text-slate-400">
          {operation === 'delete' ? 'Deleted' : 'Updated'}
        </span>
      )}
    </div>
  );
};

function renderWeatherIcon(conditionType: string, isDaytime: boolean) {
  const t = conditionType.toUpperCase();
  if (t.includes('THUNDER')) {
    return <CloudLightning className="h-6 w-6 text-amber-400" />;
  }
  if (t.includes('SNOW')) {
    return <CloudSnow className="h-6 w-6 text-sky-300" />;
  }
  if (t.includes('RAIN') || t.includes('DRIZZLE') || t.includes('SHOWER')) {
    return <CloudRain className="h-6 w-6 text-sky-400" />;
  }
  if (t.includes('PARTLY')) {
    return <CloudSun className="h-6 w-6 text-amber-400" />;
  }
  if (t.includes('CLOUD') || t.includes('OVERCAST') || t.includes('FOG')) {
    return <Cloud className="h-6 w-6 text-slate-400" />;
  }
  return isDaytime ? (
    <Sun className="h-6 w-6 text-amber-400" />
  ) : (
    <Moon className="h-6 w-6 text-sky-300" />
  );
}

function getAqiTone(aqi: number, category?: string): string {
  const cat = (category || '').toLowerCase();
  if (/(?:very\s*poor|hazardous|very\s*unhealthy|severe|poor|unhealthy)/i.test(cat)) {
    return 'border-red-500/40 bg-red-500/15 text-red-700 dark:text-red-300';
  }
  if (/(?:low|moderate|fair|sensitive)/i.test(cat)) {
    return 'border-amber-500/40 bg-amber-500/15 text-amber-700 dark:text-amber-300';
  }
  if (/(?:excellent|good)/i.test(cat)) {
    return 'border-emerald-500/40 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300';
  }
  if (aqi <= 50) return 'border-emerald-500/40 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300';
  if (aqi <= 100) return 'border-amber-500/40 bg-amber-500/15 text-amber-700 dark:text-amber-300';
  if (aqi <= 150) return 'border-orange-500/40 bg-orange-500/15 text-orange-700 dark:text-orange-300';
  return 'border-red-500/40 bg-red-500/15 text-red-700 dark:text-red-300';
}

const QUICK_WEATHER_CITIES = ['Lahore', 'Karachi', 'Islamabad', 'Dubai', 'London'];

interface WeatherHudCardProps {
  weather?: WeatherPayload;
  detail?: string;
  onRequestCity?: (city: string) => void;
}

const WeatherHudCard: React.FC<WeatherHudCardProps> = ({
  weather,
  detail,
  onRequestCity,
}) => {
  if (!weather) {
    return (
      <div
        data-testid="weather-hud-card"
        className="rounded-2xl border border-sky-500/30 bg-white dark:bg-[#0D1524] p-4"
      >
        <div className="flex items-center gap-2.5 text-xs text-zinc-600 dark:text-slate-300">
          <CloudSun className="h-4 w-4 text-sky-400" />
          <span>{detail || 'Weather data unavailable for this location.'}</span>
        </div>
      </div>
    );
  }

  const c = weather.current;

  return (
    <div
      data-testid="weather-hud-card"
      className="rounded-2xl border border-sky-500/35 bg-white dark:bg-[#0B1424] p-4 space-y-3.5 shadow-sm"
    >
      {/* Top Location + Live Temperature */}
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border border-sky-500/25 bg-sky-500/10">
            {renderWeatherIcon(c.conditionType, c.isDaytime)}
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <MapPin className="h-3.5 w-3.5 shrink-0 text-sky-400" />
              <p className="text-sm font-semibold text-zinc-900 dark:text-sky-50 truncate">
                {weather.locationName}
                {weather.region ? `, ${weather.region}` : ''}
              </p>
            </div>
            <p className="text-xs text-zinc-600 dark:text-slate-300 truncate">
              {c.condition} · Feels like {Math.round(c.feelsLikeC)}°C
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <div className="text-right">
            <p
              data-testid="weather-temp-value"
              className="font-mono text-2xl font-bold tabular-nums leading-none text-zinc-900 dark:text-sky-50"
            >
              {Math.round(c.tempC)}°C
            </p>
            {weather.daily[0] && (
              <p className="mt-1 font-mono text-[10px] tabular-nums text-zinc-500 dark:text-slate-400">
                H:{Math.round(weather.daily[0].maxTempC)}° L:{Math.round(weather.daily[0].minTempC)}°
              </p>
            )}
          </div>
          {onRequestCity && (
            <button
              type="button"
              onClick={() => onRequestCity(weather.locationName)}
              aria-label={`Refresh weather for ${weather.locationName}`}
              title="Refresh"
              className="flex h-9 w-9 items-center justify-center rounded-xl border border-zinc-200 dark:border-slate-700 text-zinc-500 dark:text-slate-300 hover:border-sky-400 hover:text-sky-400 cursor-pointer"
            >
              <RefreshCw className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Core Metrics Grid */}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <div className="rounded-xl border border-zinc-200/80 dark:border-slate-800 bg-zinc-50 dark:bg-[#08101E] px-3 py-2">
          <p className="flex items-center gap-1 text-[10px] font-medium uppercase tracking-wider text-zinc-500 dark:text-slate-400">
            <Droplets className="h-3 w-3 text-sky-400" />
            <span>Humidity</span>
          </p>
          <p className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-zinc-900 dark:text-sky-50">
            {Math.round(c.humidity)}%
          </p>
        </div>

        <div className="rounded-xl border border-zinc-200/80 dark:border-slate-800 bg-zinc-50 dark:bg-[#08101E] px-3 py-2">
          <p className="flex items-center gap-1 text-[10px] font-medium uppercase tracking-wider text-zinc-500 dark:text-slate-400">
            <Wind className="h-3 w-3 text-cyan-400" />
            <span>Wind</span>
          </p>
          <p className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-zinc-900 dark:text-sky-50">
            {Math.round(c.windKph)} km/h{c.windDirection ? ` ${c.windDirection}` : ''}
          </p>
        </div>

        <div className="rounded-xl border border-zinc-200/80 dark:border-slate-800 bg-zinc-50 dark:bg-[#08101E] px-3 py-2">
          <p className="flex items-center gap-1 text-[10px] font-medium uppercase tracking-wider text-zinc-500 dark:text-slate-400">
            <CloudRain className="h-3 w-3 text-sky-400" />
            <span>Rain</span>
          </p>
          <p className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-zinc-900 dark:text-sky-50">
            {Math.round(c.rainChance)}%
          </p>
        </div>

        <div className="rounded-xl border border-zinc-200/80 dark:border-slate-800 bg-zinc-50 dark:bg-[#08101E] px-3 py-2">
          <p className="flex items-center gap-1 text-[10px] font-medium uppercase tracking-wider text-zinc-500 dark:text-slate-400">
            <Sun className="h-3 w-3 text-amber-400" />
            <span>{c.uvIndex !== null ? 'UV Index' : 'Pressure'}</span>
          </p>
          <p className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-zinc-900 dark:text-sky-50">
            {c.uvIndex !== null
              ? `${c.uvIndex}`
              : c.pressureMb
                ? `${c.pressureMb} mb`
                : '--'}
          </p>
        </div>
      </div>

      {/* AQI + Sunrise / Sunset Strip */}
      {(weather.airQuality || weather.astronomy?.sunrise || weather.astronomy?.sunset) && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-zinc-200/80 dark:border-slate-800 bg-zinc-50 dark:bg-[#08101E] px-3 py-2 text-xs">
          {weather.airQuality && (
            <div className="flex items-center gap-2 min-w-0">
              <span
                className={`rounded-md border px-2 py-0.5 font-mono text-[11px] font-semibold tabular-nums ${getAqiTone(
                  weather.airQuality.aqi,
                  weather.airQuality.category
                )}`}
              >
                AQI {weather.airQuality.aqi}
              </span>
              <span className="text-zinc-700 dark:text-slate-300 truncate">
                {weather.airQuality.category}
              </span>
            </div>
          )}
          <div className="flex items-center gap-3 font-mono text-[11px] tabular-nums text-zinc-600 dark:text-slate-300">
            {weather.astronomy?.sunrise && (
              <span className="inline-flex items-center gap-1">
                <Sunrise className="h-3.5 w-3.5 text-amber-400" />
                <span>{weather.astronomy.sunrise}</span>
              </span>
            )}
            {weather.astronomy?.sunset && (
              <span className="inline-flex items-center gap-1">
                <Sunset className="h-3.5 w-3.5 text-orange-400" />
                <span>{weather.astronomy.sunset}</span>
              </span>
            )}
          </div>
        </div>
      )}

      {/* Hourly Forecast Strip */}
      {weather.hourly.length > 0 && (
        <div className="space-y-1.5">
          <p className="font-mono text-[10px] font-semibold uppercase tracking-wider text-zinc-500 dark:text-slate-400">
            Hourly Outlook
          </p>
          <div className="flex gap-2 overflow-x-auto pb-1">
            {weather.hourly.slice(0, 6).map((h, i) => (
              <div
                key={`${h.timeLabel}-${i}`}
                className="flex min-w-[64px] shrink-0 flex-col items-center rounded-xl border border-zinc-200/70 dark:border-slate-800 bg-zinc-50/90 dark:bg-[#08101E] px-2.5 py-2"
              >
                <span className="font-mono text-[10px] text-zinc-500 dark:text-slate-400">
                  {h.timeLabel}
                </span>
                <span className="mt-1 font-mono text-xs font-bold tabular-nums text-zinc-900 dark:text-sky-50">
                  {Math.round(h.tempC)}°
                </span>
                <span className="mt-0.5 font-mono text-[10px] tabular-nums text-sky-600 dark:text-sky-400">
                  {Math.round(h.rainChance)}%
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Multi-Day Forecast */}
      {weather.daily.length > 0 && (
        <div className="space-y-1.5">
          <p className="font-mono text-[10px] font-semibold uppercase tracking-wider text-zinc-500 dark:text-slate-400">
            {weather.daily.length}-Day Forecast
          </p>
          <div className="divide-y divide-zinc-100 dark:divide-slate-800/80 rounded-xl border border-zinc-200/80 dark:border-slate-800 bg-zinc-50/70 dark:bg-[#08101E] px-3">
            {weather.daily.slice(0, 7).map((d) => (
              <div
                key={d.dateIso || d.dayLabel}
                className="flex items-center justify-between gap-2 py-2 text-xs"
              >
                <span className="w-24 shrink-0 font-medium text-zinc-800 dark:text-slate-200 truncate">
                  {d.dayLabel}
                </span>
                <span className="flex-1 text-[11px] text-zinc-500 dark:text-slate-400 truncate">
                  {d.condition}
                </span>
                <span className="w-10 text-right font-mono text-[11px] tabular-nums text-sky-600 dark:text-sky-400">
                  {Math.round(d.rainChance)}%
                </span>
                <span className="w-16 text-right font-mono text-xs font-semibold tabular-nums text-zinc-900 dark:text-sky-50">
                  {Math.round(d.maxTempC)}° / {Math.round(d.minTempC)}°
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Quick City Switcher */}
      {onRequestCity && (
        <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
          {QUICK_WEATHER_CITIES.map((city) => (
            <button
              key={city}
              type="button"
              onClick={() => onRequestCity(city)}
              className={`min-h-[30px] rounded-lg border px-2.5 text-[11px] font-medium transition-colors cursor-pointer ${
                weather.locationName.toLowerCase() === city.toLowerCase()
                  ? 'border-sky-500 bg-sky-500/15 text-sky-700 dark:text-sky-300 font-semibold'
                  : 'border-zinc-200 dark:border-slate-700 text-zinc-600 dark:text-slate-300 hover:border-sky-400 hover:text-sky-400'
              }`}
            >
              {city}
            </button>
          ))}
        </div>
      )}
    </div>
  );
};

interface TimeWorldClockCardProps {
  initialSnapshot?: TimeSnapshot;
  onRequestCity?: (city: string) => void;
}

const TimeWorldClockCard: React.FC<TimeWorldClockCardProps> = ({
  initialSnapshot,
  onRequestCity,
}) => {
  const targetTz = initialSnapshot?.timeZone;
  const targetCity = initialSnapshot?.targetCity;
  const targetTzName = initialSnapshot?.timeZoneName;

  const [snapshot, setSnapshot] = useState<TimeSnapshot>(
    () => initialSnapshot || buildTimeSnapshot(new Date(), targetCity, targetTz, targetTzName)
  );

  useEffect(() => {
    setSnapshot(
      initialSnapshot || buildTimeSnapshot(new Date(), targetCity, targetTz, targetTzName)
    );
    const id = window.setInterval(() => {
      setSnapshot(buildTimeSnapshot(new Date(), targetCity, targetTz, targetTzName));
    }, 1000);
    return () => window.clearInterval(id);
  }, [initialSnapshot, targetCity, targetTz, targetTzName]);

  return (
    <div
      data-testid="time-hud-card"
      className="rounded-2xl border border-cyan-500/35 bg-white dark:bg-[#0B1424] p-4 space-y-3.5 shadow-sm"
    >
      {/* Live Ticking Digital Clock Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-cyan-500/30 bg-cyan-500/10 text-cyan-500 dark:text-cyan-300">
            <Clock className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <p className="font-mono text-[11px] font-semibold uppercase tracking-wider text-cyan-700 dark:text-cyan-300 truncate">
              {snapshot.targetCity
                ? `${snapshot.targetCity} Local Time`
                : 'Live Time & Calendar'}
            </p>
            <p
              data-testid="time-live-clock"
              className="font-mono text-2xl font-bold tabular-nums leading-tight text-zinc-900 dark:text-sky-50"
            >
              {snapshot.time12}{' '}
              <span className="text-xs font-normal text-zinc-500 dark:text-slate-400">
                :{snapshot.seconds}
              </span>
            </p>
          </div>
        </div>

        <div className="text-right font-mono text-[11px] tabular-nums text-zinc-500 dark:text-slate-400">
          <p className="font-semibold text-zinc-800 dark:text-slate-200">
            24h: {snapshot.time24}
          </p>
          <p>{snapshot.utcOffset}</p>
        </div>
      </div>

      {/* Gregorian + Islamic Hijri Date + Year Progress */}
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <div className="rounded-xl border border-zinc-200/80 dark:border-slate-800 bg-zinc-50 dark:bg-[#08101E] px-3 py-2.5">
          <p className="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-zinc-500 dark:text-slate-400">
            <Calendar className="h-3 w-3 text-cyan-400" />
            <span>Gregorian Date</span>
          </p>
          <p
            data-testid="time-gregorian-date"
            className="mt-0.5 text-xs font-semibold text-zinc-900 dark:text-sky-50"
          >
            {snapshot.gregorianDate}
          </p>
          <p className="mt-0.5 font-mono text-[10px] text-zinc-500 dark:text-slate-400">
            Day {snapshot.dayOfYear} · Week {snapshot.weekOfYear} · {snapshot.daysRemainingInYear}d left
          </p>
        </div>

        <div className="rounded-xl border border-zinc-200/80 dark:border-slate-800 bg-zinc-50 dark:bg-[#08101E] px-3 py-2.5">
          <p className="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-zinc-500 dark:text-slate-400">
            <Moon className="h-3 w-3 text-amber-400" />
            <span>Islamic / Hijri Date</span>
          </p>
          <p
            data-testid="time-hijri-date"
            className="mt-0.5 text-xs font-semibold text-zinc-900 dark:text-sky-50"
          >
            {snapshot.hijriDate}
          </p>
          <p className="mt-0.5 font-mono text-[10px] text-zinc-500 dark:text-slate-400 truncate">
            {snapshot.timeZoneName}
          </p>
        </div>
      </div>

      {/* World Clocks Strip */}
      <div className="space-y-1.5">
        <p className="flex items-center gap-1.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-zinc-500 dark:text-slate-400">
          <Globe className="h-3 w-3 text-cyan-400" />
          <span>World Clocks</span>
        </p>
        <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
          {snapshot.worldClocks.map((wc) => (
            <button
              key={wc.city}
              type="button"
              onClick={() => onRequestCity?.(wc.city)}
              className="flex flex-col items-start rounded-xl border border-zinc-200/80 dark:border-slate-800 bg-zinc-50/90 dark:bg-[#08101E] px-2.5 py-2 text-left hover:border-cyan-500/50 transition-colors cursor-pointer"
            >
              <span className="text-[11px] font-medium text-zinc-600 dark:text-slate-300 truncate w-full">
                {wc.city} · {wc.dayShort}
              </span>
              <span className="mt-0.5 font-mono text-xs font-bold tabular-nums text-zinc-900 dark:text-sky-50">
                {wc.time12}
              </span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
};



