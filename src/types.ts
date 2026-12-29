export type LanguageMode =
  | 'roman-urdu'
  | 'urdu'
  | 'hindi'
  | 'punjabi'
  | 'english';

export type WakeSensitivity = 'low' | 'balanced' | 'high';

export type ConversationMode = 'sleep' | 'active';

export type LaunchBehavior = 'instant' | 'countdown' | 'manual';

export type GeminiVoiceName = 'Charon' | 'Fenrir' | 'Puck' | 'Zephyr' | 'Kore';

export type JarvisMood =
  | 'standby'
  | 'active'
  | 'listening'
  | 'thinking'
  | 'speaking';

export interface ApiHealthStatus {
  status: 'checking' | 'connected' | 'unconfigured' | 'offline' | 'error';
  geminiConfigured: boolean;
  primaryModel: string;
  fallbackModel?: string;
  latencyMs: number | null;
  checkedAt: number | null;
  error?: string;
}

export interface UserProfile {
  userName: string;
  userAge: string;
  userClass: string;
  assistantName: string;
  wakeWord: string;
  useGeminiVoice: boolean;
  geminiVoice: GeminiVoiceName;
}

export interface MemoryFact {
  id: string;
  fact: string;
  category: 'personal' | 'preference' | 'event' | 'contact' | 'general';
  createdAt: string;
  timestampMs: number;
}

export interface WebSource {
  url: string;
  title?: string;
}

export interface Contact {
  id: string;
  name: string;
  aliases: string[];
  phone: string;
  relation?: string;
}

export type AppLaunchTarget =
  | 'youtube'
  | 'maps'
  | 'google'
  | 'email'
  | 'whatsapp'
  | 'instagram'
  | 'facebook'
  | 'tiktok'
  | 'spotify'
  | 'dialer'
  | 'calculator'
  | 'chrome'
  | 'twitter'
  | 'linkedin'
  | 'telegram'
  | 'snapchat'
  | 'netflix'
  | 'amazon'
  | 'daraz';

export interface AssistantAction {
  type:
    | 'toggle_flashlight'
    | 'open_camera'
    | 'make_phone_call'
    | 'send_whatsapp_message'
    | 'send_sms'
    | 'toggle_pocket_mode'
    | 'set_timer'
    | 'manage_timer'
    | 'set_alarm'
    | 'manage_alarm'
    | 'manage_task'
    | 'save_note'
    | 'remember_fact'
    | 'vibrate_phone'
    | 'open_app_or_search'
    | 'play_song'
    | 'stop_song'
    | 'media_control'
    | 'open_media_library'
    | 'play_local_media'
    | 'run_routine'
    | 'translate_text'
    | 'show_calculation'
    | 'set_theme'
    | 'control_display'
    | 'device_system_control'
    | 'sleep_assistant'
    | 'open_workspace_cloud'
    | 'get_weather_info'
    | 'get_time_info'
    | 'navigate_app_section';
  params: Record<string, unknown>;
  status?: 'executed' | 'ready' | 'failed' | 'unsupported';
  detail?: string;
  launchUrl?: string;
  launchBlocked?: boolean;
}

export type WeatherFocus =
  | 'current'
  | 'forecast'
  | 'rain'
  | 'aqi'
  | 'sun'
  | 'hourly';

export interface HourlyForecastItem {
  timeLabel: string;
  tempC: number;
  condition: string;
  rainChance: number;
  isDaytime?: boolean;
}

export interface DailyForecastItem {
  dayLabel: string;
  dateIso: string;
  condition: string;
  maxTempC: number;
  minTempC: number;
  rainChance: number;
  sunrise?: string;
  sunset?: string;
}

export interface WeatherPayload {
  locationName: string;
  region?: string;
  lat: number;
  lon: number;
  timeZone: string;
  observedAt: string;
  source: 'google-maps-platform' | 'open-meteo';
  current: {
    tempC: number;
    feelsLikeC: number;
    condition: string;
    conditionType: string;
    isDaytime: boolean;
    humidity: number;
    windKph: number;
    windDirection?: string;
    uvIndex: number | null;
    rainChance: number;
    visibilityKm?: number | null;
    pressureMb?: number | null;
    cloudCover?: number | null;
  };
  airQuality?: {
    aqi: number;
    category: string;
    dominantPollutant?: string;
    healthAdvice?: string;
  } | null;
  astronomy?: {
    sunrise?: string;
    sunset?: string;
    moonPhase?: string;
  };
  hourly: HourlyForecastItem[];
  daily: DailyForecastItem[];
}

export interface WorldClockEntry {
  city: string;
  country: string;
  timeZone: string;
  time12: string;
  time24: string;
  dayShort: string;
  utcOffset: string;
}

export interface TimeSnapshot {
  targetCity?: string;
  timeZone: string;
  timeZoneName: string;
  utcOffset: string;
  time12: string;
  time24: string;
  seconds: string;
  weekday: string;
  gregorianDate: string;
  hijriDate: string;
  dayOfYear: number;
  weekOfYear: number;
  daysRemainingInYear: number;
  isoTimestamp: string;
  worldClocks: WorldClockEntry[];
}

export type MediaControlOp =
  | 'pause'
  | 'resume'
  | 'replay'
  | 'next'
  | 'previous'
  | 'stop'
  | 'mute'
  | 'unmute'
  | 'volume_up'
  | 'volume_down';

export interface MediaControlSignal {
  op: MediaControlOp;
  seq: number;
}

export interface SongTrackItem {
  videoId: string;
  title: string;
  channel: string;
  embedUrl: string;
  watchUrl: string;
  thumbnailUrl?: string;
}

export interface ActiveSong extends SongTrackItem {
  query: string;
  startedAt: number;
  queue: SongTrackItem[];
  queueIndex: number;
}

export type LocalMediaKind = 'audio' | 'video' | 'image';

export interface LocalMediaItem {
  id: string;
  name: string;
  title: string;
  kind: LocalMediaKind;
  url: string;
  mimeType: string;
  size: number;
  folder?: string;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant' | 'error';
  text: string;
  timestamp: string;
  timestampMs?: number;
  imagePreview?: string;
  actions?: AssistantAction[];
  sources?: WebSource[];
}

export interface ActiveTimer {
  id: string;
  label: string;
  totalSeconds: number;
  remainingSeconds: number;
  running: boolean;
  finished: boolean;
}

export interface AlarmItem {
  id: string;
  time24: string; // HH:MM
  label: string;
  enabled: boolean;
  ringing?: boolean;
  lastTriggeredDate?: string;
}

export interface TaskItem {
  id: string;
  title: string;
  done: boolean;
  createdAt: string;
}

export interface SavedNote {
  id: string;
  content: string;
  createdAt: string;
}

export interface Routine {
  id: string;
  name: string;
  triggerPhrase: string;
  description: string;
  actions: AssistantAction[];
}

export interface DeviceStatus {
  flashlightOn: boolean;
  flashlightMode: 'hardware' | 'screen' | 'idle';
  pocketModeOn: boolean;
  wakeLockActive: boolean;
  batteryLevel: number | null;
  batteryCharging: boolean | null;
  speechSupported: boolean;
}
