import React, {useCallback, useEffect, useRef, useState} from 'react';
import {
  Activity,
  AlarmClock,
  AudioLines,
  Brain,
  Camera,
  Check,
  Cloud,
  Copy,
  Cpu,
  ExternalLink,
  Fingerprint,
  FolderOpen,
  ImagePlus,
  Lock,
  Mic,
  MicOff,
  Moon,
  MoreVertical,
  Send,
  ShieldCheck,
  Sliders,
  Smartphone,
  Sparkles,
  Square,
  Sun,
  Users,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  ActiveSong,
  ActiveTimer,
  AlarmItem,
  ApiHealthStatus,
  AppLaunchTarget,
  AssistantAction,
  ChatMessage,
  Contact,
  DeviceStatus,
  GeminiVoiceName,
  JarvisMood,
  LanguageMode,
  LaunchBehavior,
  LocalMediaItem,
  LocalMediaKind,
  MediaControlOp,
  MediaControlSignal,
  MemoryFact,
  Routine,
  SavedNote,
  SongTrackItem,
  TaskItem,
  UserProfile,
  WakeSensitivity,
  WeatherFocus,
  WeatherPayload,
  WebSource,
} from './types';
import {
  DEFAULT_CONTACTS,
  DEFAULT_ROUTINES,
  DEFAULT_TASKS,
  DEFAULT_USER_PROFILE,
} from './data/defaults';
import {
  buildExternalServiceUrl,
  buildSmsUrl,
  buildTelUrl,
  buildWhatsAppUrl,
  hardware,
  normalizePhoneForWhatsApp,
  triggerLinkNavigation,
} from './services/deviceHardware';
import {validateBridgeWebhookUrl} from './utils/bridgeValidator';
import {
  classifyLocalMediaFile,
  cleanMediaTitle,
  findMatchingLocalMedia,
} from './utils/localMediaHelpers';
import {
  extractMemoriesFromUtterance,
  mergeMemories,
  retrieveRelevantContext,
  sanitizeMessagesForLocalStorage,
  sanitizeMessagesForStorage,
  tryLocalMemoryRecall,
} from './utils/memoryEngine';
import {
  getVaultStorageStats,
  loadFullVaultSnapshot,
  saveFullVaultSnapshot,
  saveVaultKey,
  VaultStorageStats,
} from './services/memoryVaultDb';
import {
  subscribeWorkspaceAuth,
  WorkspaceAuthUser,
} from './services/googleWorkspaceAuth';
import {
  buildJarvisBackupBundle,
  JarvisBackupBundle,
} from './utils/workspaceHelpers';
import {
  buildOfflineFallbackReply,
  routeFastLocalCommand,
} from './utils/fastCommandRouter';
import {
  combineMultiCommandReplies,
  splitCompoundCommands,
} from './utils/multiCommandParser';
import {
  computeSnoozeTime24,
  formatTime12h,
} from './utils/alarmCallSmsEngine';
import {
  buildTimeSnapshot,
  formatTimeSpokenReply,
  formatWeatherSpokenReply,
  TimeQueryFocus,
} from './utils/timeWeatherEngine';
import {
  applyDisplayOperation,
  DEFAULT_DISPLAY_SETTINGS,
  DisplayOperation,
  DisplaySettings,
  fontScaleToPercent,
} from './utils/displayControl';
import {parseSseEventBlock} from './utils/assistantHelpers';
import {getAssistantTimeouts, isSlowNetwork} from './utils/networkSpeed';
import {humanVoicePlayer} from './services/humanVoicePlayer';
import {useVoiceAssistant} from './hooks/useVoiceAssistant';
import {useDevicePermissions} from './hooks/useDevicePermissions';
import {
  isValidOwnerVoiceProfile,
  OwnerVoiceProfile,
  VoiceLockStrictness,
} from './utils/voiceBiometrics';
import {buildDailyBriefingReply} from './utils/personalAssistantTools';
import {JarvisFace} from './components/JarvisFace';
import {CameraModal, CameraVoiceCommandSignal} from './components/CameraModal';
import {MemoryVaultView} from './components/MemoryVaultView';
import {WorkspaceCloudView} from './components/WorkspaceCloudView';
import {ActionCard} from './components/ActionCard';
import {PocketBlackoutOverlay} from './components/PocketBlackoutOverlay';
import {ScreenTorchOverlay} from './components/ScreenTorchOverlay';
import {ContactsView} from './components/ContactsView';
import {ControlsView} from './components/ControlsView';
import {AndroidBridgeView} from './components/AndroidBridgeView';
import {OfflineIndicator, PWAInstallButton} from './components/PWAInstallButton';
import {PermissionsModal} from './components/PermissionsModal';
import {PermissionsAccessDashboard} from './components/PermissionsAccessDashboard';
import {FloatingJarvisPanel} from './components/FloatingJarvisPanel';
import type {JarvisNativeAndroidBridge} from './hooks/useAndroidPermissions';
import {
  INITIAL_WHATSAPP_WORKFLOW,
  matchAndroidOperatorCommand,
  type WhatsAppWorkflowState,
} from './utils/androidOperatorEngine';
import {SongPlayerBar} from './components/SongPlayerBar';
import {LocalMediaPlayer} from './components/LocalMediaPlayer';
import {MediaLibraryView} from './components/MediaLibraryView';
import {LifeWellnessView} from './components/LifeWellnessView';
import {ProductivityStudioView} from './components/ProductivityStudioView';
import {DiagnosticsSecurityView} from './components/DiagnosticsSecurityView';
import {
  AssistantPersonalityId,
  isValidPersonality,
  isValidResponseStyle,
  ResponseStyleMode,
} from './utils/personalityEngine';
import {
  CalendarEventItem,
  checkInHabitOrGoal,
  CommandHistoryEntry,
  createDefaultWellnessState,
  DEFAULT_SMART_AUTOMATIONS,
  evaluateScheduledAutomations,
  getLocalDateIso,
  getUpcomingEventsAndBirthdays,
  HabitGoalItem,
  logSteps,
  logWaterGlasses,
  SearchHistoryEntry,
  ShoppingItem,
  SmartAutomationRule,
  WellnessState,
} from './utils/lifeWellnessEngine';
import {
  appendAuditLog,
  hashPin,
  isWithinQuietHours,
  PinLockRecord,
  QuietHoursConfig,
  SecurityAuditEntry,
  verifyPin,
} from './utils/securityEngine';
import {
  DEFAULT_PC_BRIDGE_CONFIG,
  PcBridgeConfig,
} from './utils/pcBridgeEngine';
import {CORE_JARVIS_PLUGINS} from './plugins/featureRegistry';

type DrawerTab =
  | 'memory'
  | 'cloud'
  | 'media'
  | 'tools'
  | 'permissions'
  | 'contacts'
  | 'bridge'
  | 'life'
  | 'studio'
  | 'system';

const STORAGE_KEYS = {
  profile: 'jarvis_profile_v2',
  legacyProfileV1: 'jarvis_profile_v1',
  messages: 'jarvis_chat_history_v1',
  memories: 'jarvis_permanent_memories_v1',
  contacts: 'nida_contacts_v1',
  notes: 'nida_notes_v1',
  tasks: 'aris_tasks_v1',
  alarms: 'aris_alarms_v1',
  routines: 'nida_routines_v2',
  language: 'nida_lang_v1',
  theme: 'nida_theme_v1',
  voiceReply: 'nida_voice_reply_v1',
  launchBehavior: 'jarvis_launch_behavior_v1',
  pocketDirectListen: 'jarvis_pocket_direct_v1',
  alwaysListen: 'jarvis_always_listen_v1',
  wakeSensitivity: 'jarvis_wake_sensitivity_v1',
  noiseShield: 'jarvis_noise_shield_v1',
  ownerVoiceProfile: 'jarvis_owner_voiceprint_v1',
  ownerVoiceLockEnabled: 'jarvis_owner_voice_lock_v1',
  voiceLockStrictness: 'jarvis_voice_lock_strictness_v1',
  bridgeWebhook: 'jarvis_bridge_webhook_v1',
  display: 'jarvis_display_settings_v1',
  personality: 'jarvis_personality_v1',
  responseStyle: 'jarvis_response_style_v1',
  calendarEvents: 'jarvis_calendar_events_v1',
  shoppingList: 'jarvis_shopping_list_v1',
  habits: 'jarvis_habits_v1',
  wellness: 'jarvis_wellness_v1',
  smartAutomations: 'jarvis_smart_automations_v1',
  pinLock: 'jarvis_pin_lock_v1',
  quietHours: 'jarvis_quiet_hours_v1',
  auditLog: 'jarvis_audit_log_v1',
  commandHistory: 'jarvis_command_history_v1',
  searchHistory: 'jarvis_search_history_v1',
  pcBridge: 'jarvis_pc_bridge_v1',
  plugins: 'jarvis_plugins_v1',
};

function brightnessToDimmerClass(brightness: number): string {
  if (brightness <= 25) return 'opacity-75';
  if (brightness <= 30) return 'opacity-70';
  if (brightness <= 35) return 'opacity-65';
  if (brightness <= 40) return 'opacity-60';
  if (brightness <= 45) return 'opacity-55';
  if (brightness <= 50) return 'opacity-50';
  if (brightness <= 55) return 'opacity-45';
  if (brightness <= 60) return 'opacity-40';
  if (brightness <= 65) return 'opacity-35';
  if (brightness <= 70) return 'opacity-30';
  if (brightness <= 75) return 'opacity-25';
  if (brightness <= 80) return 'opacity-20';
  if (brightness <= 85) return 'opacity-15';
  if (brightness <= 90) return 'opacity-10';
  if (brightness <= 95) return 'opacity-5';
  return 'opacity-0';
}

function loadJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function nowTimeLabel(): string {
  return new Date().toLocaleTimeString([], {hour: '2-digit', minute: '2-digit'});
}

function loadInitialProfile(): UserProfile {
  const saved = loadJson<UserProfile | null>(STORAGE_KEYS.profile, null);
  if (saved) {
    const cleanName =
      saved.userName && saved.userName.trim().toLowerCase() !== 'dost'
        ? saved.userName
        : '';
    const cleanClass =
      saved.userClass && saved.userClass.trim().toLowerCase() !== 'class 8'
        ? saved.userClass
        : '';
    return {
      ...DEFAULT_USER_PROFILE,
      ...saved,
      userName: cleanName,
      userClass: cleanClass,
      assistantName: saved.assistantName || 'Jarvis',
      wakeWord: saved.wakeWord || 'Jarvis',
      useGeminiVoice: true,
      geminiVoice: 'Charon',
    };
  }
  const legacyV1 = loadJson<UserProfile | null>(
    STORAGE_KEYS.legacyProfileV1,
    null
  );
  if (legacyV1) {
    const cleanName =
      legacyV1.userName && legacyV1.userName.trim().toLowerCase() !== 'dost'
        ? legacyV1.userName
        : '';
    const cleanClass =
      legacyV1.userClass && legacyV1.userClass.trim().toLowerCase() !== 'class 8'
        ? legacyV1.userClass
        : '';
    return {
      ...DEFAULT_USER_PROFILE,
      ...legacyV1,
      userName: cleanName,
      userClass: cleanClass,
      assistantName: legacyV1.assistantName || 'Jarvis',
      wakeWord: legacyV1.wakeWord || 'Jarvis',
      useGeminiVoice: true,
      geminiVoice: 'Charon',
    };
  }
  return DEFAULT_USER_PROFILE;
}

export default function App() {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerTab, setDrawerTab] = useState<DrawerTab>('memory');
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    const saved = localStorage.getItem(STORAGE_KEYS.theme);
    return saved ? saved === 'dark' : true;
  });

  const [userProfile, setUserProfile] = useState<UserProfile>(loadInitialProfile);
  const [language, setLanguage] = useState<LanguageMode>(() => {
    const saved = localStorage.getItem(STORAGE_KEYS.language);
    if (
      saved === 'urdu' ||
      saved === 'english' ||
      saved === 'roman-urdu' ||
      saved === 'punjabi' ||
      saved === 'hindi'
    ) {
      return saved;
    }
    return 'roman-urdu';
  });

  // Persistent Memory Vault & Full Conversation Archive
  const [memories, setMemories] = useState<MemoryFact[]>(() =>
    loadJson<MemoryFact[]>(STORAGE_KEYS.memories, [])
  );
  const [messages, setMessages] = useState<ChatMessage[]>(() =>
    loadJson<ChatMessage[]>(STORAGE_KEYS.messages, [])
  );

  const [contacts, setContacts] = useState<Contact[]>(() =>
    loadJson<Contact[]>(STORAGE_KEYS.contacts, DEFAULT_CONTACTS)
  );
  const [notes, setNotes] = useState<SavedNote[]>(() =>
    loadJson<SavedNote[]>(STORAGE_KEYS.notes, [])
  );
  const [tasks, setTasks] = useState<TaskItem[]>(() =>
    loadJson<TaskItem[]>(STORAGE_KEYS.tasks, DEFAULT_TASKS)
  );
  const [alarms, setAlarms] = useState<AlarmItem[]>(() =>
    loadJson<AlarmItem[]>(STORAGE_KEYS.alarms, [])
  );
  const alarmsRef = useRef<AlarmItem[]>(alarms);
  alarmsRef.current = alarms;
  const [routines, setRoutines] = useState<Routine[]>(() =>
    loadJson<Routine[]>(STORAGE_KEYS.routines, DEFAULT_ROUTINES)
  );
  const [timers, setTimers] = useState<ActiveTimer[]>([]);

  const [voiceReplyEnabled, setVoiceReplyEnabled] = useState<boolean>(() =>
    loadJson<boolean>(STORAGE_KEYS.voiceReply, true)
  );
  // Instant app/link launch by default so YouTube, WhatsApp, Calls actually open immediately!
  const [launchBehavior, setLaunchBehavior] = useState<LaunchBehavior>(() =>
    loadJson<LaunchBehavior>(STORAGE_KEYS.launchBehavior, 'instant')
  );
  // Always-on hands-free "Jarvis" wake word & Noise Shield (Shor Filter) enabled by default
  const [alwaysListen, setAlwaysListen] = useState<boolean>(() =>
    loadJson<boolean>(STORAGE_KEYS.alwaysListen, true)
  );
  const [wakeSensitivity, setWakeSensitivity] = useState<WakeSensitivity>(() => {
    const saved = localStorage.getItem(STORAGE_KEYS.wakeSensitivity);
    if (saved === 'low' || saved === 'balanced' || saved === 'high') {
      return saved;
    }
    return 'balanced';
  });
  const [noiseShield, setNoiseShield] = useState<boolean>(() =>
    loadJson<boolean>(STORAGE_KEYS.noiseShield, true)
  );
  const [ownerVoiceProfile, setOwnerVoiceProfile] =
    useState<OwnerVoiceProfile | null>(() => {
      const saved = loadJson<unknown>(STORAGE_KEYS.ownerVoiceProfile, null);
      return isValidOwnerVoiceProfile(saved) ? saved : null;
    });
  const [ownerVoiceLockEnabled, setOwnerVoiceLockEnabled] = useState<boolean>(
    () => loadJson<boolean>(STORAGE_KEYS.ownerVoiceLockEnabled, false)
  );
  const [voiceLockStrictness, setVoiceLockStrictness] =
    useState<VoiceLockStrictness>(() => {
      const saved = localStorage.getItem(STORAGE_KEYS.voiceLockStrictness);
      if (saved === 'relaxed' || saved === 'balanced' || saved === 'strict') {
        return saved;
      }
      return 'strict';
    });
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator === 'undefined' ? true : navigator.onLine !== false
  );
  const [apiHealth, setApiHealth] = useState<ApiHealthStatus>({
    status: 'checking',
    geminiConfigured: false,
    primaryModel: 'gemini-3.5-flash-lite',
    latencyMs: null,
    checkedAt: null,
  });
  const [pocketDirectListen, setPocketDirectListen] = useState<boolean>(() =>
    loadJson<boolean>(STORAGE_KEYS.pocketDirectListen, false)
  );
  const [permissionsOpen, setPermissionsOpen] = useState<boolean>(false);
  const permissions = useDevicePermissions();

  // Android Operator, Floating Home Screen Mode & Multi-Step WhatsApp Workflow State
  const [floatingPanelOpen, setFloatingPanelOpen] = useState<boolean>(false);
  const [floatingPanelMinimized, setFloatingPanelMinimized] = useState<boolean>(false);
  const [micMuted, setMicMuted] = useState<boolean>(false);
  const [screenAnalysisActive, setScreenAnalysisActive] = useState<boolean>(false);
  const [activeAppLabel, setActiveAppLabel] = useState<string>('J.A.R.V.I.S.');
  const [lastCommandDisplay, setLastCommandDisplay] = useState<string>('');
  const [whatsappWorkflow, setWhatsappWorkflow] = useState<WhatsAppWorkflowState>(
    INITIAL_WHATSAPP_WORKFLOW
  );
  const whatsappWorkflowRef = useRef<WhatsAppWorkflowState>(whatsappWorkflow);
  useEffect(() => {
    whatsappWorkflowRef.current = whatsappWorkflow;
  }, [whatsappWorkflow]);

  const getNativeAndroidBridge = (): JarvisNativeAndroidBridge | null => {
    if (typeof window === 'undefined') return null;
    return (window as unknown as {JarvisAndroidBridge?: JarvisNativeAndroidBridge})
      .JarvisAndroidBridge ?? null;
  };

  // Live Phone Camera Vision Modal
  const [cameraModalOpen, setCameraModalOpen] = useState(false);
  const [cameraFacing, setCameraFacing] = useState<'environment' | 'user'>(
    'environment'
  );
  const [cameraInitialQuestion, setCameraInitialQuestion] = useState('');
  const [cameraCommandSignal, setCameraCommandSignal] =
    useState<CameraVoiceCommandSignal | null>(null);
  const cameraModalOpenRef = useRef(cameraModalOpen);
  useEffect(() => {
    cameraModalOpenRef.current = cameraModalOpen;
  }, [cameraModalOpen]);

  // High-Capacity IndexedDB Vault & Google Workspace Cloud Auth State
  const [vaultHydrated, setVaultHydrated] = useState(false);
  const [vaultStats, setVaultStats] = useState<VaultStorageStats | null>(null);
  const [workspaceUser, setWorkspaceUser] = useState<WorkspaceAuthUser | null>(
    null
  );
  const [hasWorkspaceToken, setHasWorkspaceToken] = useState(false);
  const [gmpQuotaExceeded, setGmpQuotaExceeded] = useState(false);

  useEffect(() => {
    const onQuotaExceeded = () => setGmpQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', onQuotaExceeded);
    return () =>
      window.removeEventListener('gmp-quota-exceeded', onQuotaExceeded);
  }, []);

  // Photo Vision Attachment
  const [attachedImage, setAttachedImage] = useState<{
    previewUrl: string;
    base64: string;
    mimeType: string;
  } | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [deviceStatus, setDeviceStatus] = useState<DeviceStatus>({
    flashlightOn: false,
    flashlightMode: 'idle',
    pocketModeOn: false,
    wakeLockActive: false,
    batteryLevel: null,
    batteryCharging: null,
    speechSupported: true,
  });

  const [displaySettings, setDisplaySettings] = useState<DisplaySettings>(() => {
    const saved = loadJson<Partial<DisplaySettings> | null>(
      STORAGE_KEYS.display,
      null
    );
    return saved
      ? {...DEFAULT_DISPLAY_SETTINGS, ...saved}
      : DEFAULT_DISPLAY_SETTINGS;
  });
  const displaySettingsRef = useRef(displaySettings);

  const [inputText, setInputText] = useState('');
  const [isProcessing, setIsProcessing] = useState(false);
  const [latestReply, setLatestReply] = useState<string>('');
  const [latestActions, setLatestActions] = useState<AssistantAction[]>([]);
  const [latestSources, setLatestSources] = useState<WebSource[]>([]);
  const [latestError, setLatestError] = useState<string | null>(null);
  const [replyCopied, setReplyCopied] = useState(false);
  const [pendingLaunch, setPendingLaunch] = useState<{
    label: string;
    url: string;
    newTab: boolean;
  } | null>(null);
  const pendingLaunchTimerRef = useRef<number | null>(null);
  const [activeSong, setActiveSong] = useState<ActiveSong | null>(null);
  const [localMedia, setLocalMedia] = useState<LocalMediaItem[]>([]);
  const [activeLocalMediaId, setActiveLocalMediaId] = useState<string | null>(
    null
  );
  const [mediaLibraryFilter, setMediaLibraryFilter] = useState<
    'all' | LocalMediaKind
  >('all');
  const [mediaControlSignal, setMediaControlSignal] =
    useState<MediaControlSignal | null>(null);
  const [mediaActuallyPlaying, setMediaActuallyPlaying] = useState(false);

  useEffect(() => {
    if (!activeSong && !activeLocalMediaId) {
      setMediaActuallyPlaying(false);
    } else {
      setMediaActuallyPlaying(true);
    }
  }, [activeSong, activeLocalMediaId]);

  const [bridgeWebhookUrl, setBridgeWebhookUrl] = useState<string>(() => {
    try {
      return localStorage.getItem(STORAGE_KEYS.bridgeWebhook) || '';
    } catch {
      return '';
    }
  });
  const bridgeWebhookRef = useRef(bridgeWebhookUrl);

  useEffect(() => {
    bridgeWebhookRef.current = bridgeWebhookUrl;
    try {
      localStorage.setItem(STORAGE_KEYS.bridgeWebhook, bridgeWebhookUrl);
    } catch {
      // Ignore storage error
    }
  }, [bridgeWebhookUrl]);

  const deepLinkHandledRef = useRef(false);
  const messagesRef = useRef(messages);
  const memoriesRef = useRef(memories);
  const contactsRef = useRef(contacts);
  const tasksRef = useRef(tasks);
  const notesRef = useRef(notes);
  const timersRef = useRef(timers);
  const routinesRef = useRef(routines);
  const ownerVoiceProfileRef = useRef(ownerVoiceProfile);
  const deviceStatusRef = useRef(deviceStatus);
  const launchBehaviorRef = useRef(launchBehavior);
  const profileRef = useRef(userProfile);
  const localMediaRef = useRef(localMedia);
  const activeLocalMediaIdRef = useRef(activeLocalMediaId);
  const activeSongRef = useRef(activeSong);
  const lastSongRef = useRef<ActiveSong | null>(null);
  const clientSongCacheRef = useRef<Map<string, SongTrackItem[]>>(new Map());

  // Upgraded Modular States: AI Personalities, Life/Wellness, Automations, Security PIN, PC Bridge & Plugins
  const [personality, setPersonality] = useState<AssistantPersonalityId>(() => {
    const saved = localStorage.getItem(STORAGE_KEYS.personality);
    return isValidPersonality(saved) ? saved : 'professional';
  });
  const [responseStyle, setResponseStyle] = useState<ResponseStyleMode>(() => {
    const saved = localStorage.getItem(STORAGE_KEYS.responseStyle);
    return isValidResponseStyle(saved) ? saved : 'normal';
  });
  const [calendarEvents, setCalendarEvents] = useState<CalendarEventItem[]>(() =>
    loadJson<CalendarEventItem[]>(STORAGE_KEYS.calendarEvents, [])
  );
  const [shoppingList, setShoppingList] = useState<ShoppingItem[]>(() =>
    loadJson<ShoppingItem[]>(STORAGE_KEYS.shoppingList, [])
  );
  const [habits, setHabits] = useState<HabitGoalItem[]>(() =>
    loadJson<HabitGoalItem[]>(STORAGE_KEYS.habits, [])
  );
  const [wellness, setWellness] = useState<WellnessState>(() =>
    loadJson<WellnessState>(STORAGE_KEYS.wellness, createDefaultWellnessState())
  );
  const [smartAutomations, setSmartAutomations] = useState<SmartAutomationRule[]>(() =>
    loadJson<SmartAutomationRule[]>(STORAGE_KEYS.smartAutomations, DEFAULT_SMART_AUTOMATIONS)
  );
  const [pinLockRecord, setPinLockRecord] = useState<PinLockRecord | null>(() =>
    loadJson<PinLockRecord | null>(STORAGE_KEYS.pinLock, null)
  );
  const [isPinLocked, setIsPinLocked] = useState<boolean>(() =>
    Boolean(loadJson<PinLockRecord | null>(STORAGE_KEYS.pinLock, null))
  );
  const [pinEntry, setPinEntry] = useState('');
  const [pinError, setPinError] = useState<string | null>(null);
  const [quietHours, setQuietHours] = useState<QuietHoursConfig>(() =>
    loadJson<QuietHoursConfig>(STORAGE_KEYS.quietHours, {
      enabled: false,
      startHour: 23,
      endHour: 7,
    })
  );
  const [auditLog, setAuditLog] = useState<SecurityAuditEntry[]>(() =>
    loadJson<SecurityAuditEntry[]>(STORAGE_KEYS.auditLog, [])
  );
  const [commandHistory, setCommandHistory] = useState<CommandHistoryEntry[]>(() =>
    loadJson<CommandHistoryEntry[]>(STORAGE_KEYS.commandHistory, [])
  );
  const [searchHistory, setSearchHistory] = useState<SearchHistoryEntry[]>(() =>
    loadJson<SearchHistoryEntry[]>(STORAGE_KEYS.searchHistory, [])
  );
  const [pcBridge, setPcBridge] = useState<PcBridgeConfig>(() =>
    loadJson<PcBridgeConfig>(STORAGE_KEYS.pcBridge, DEFAULT_PC_BRIDGE_CONFIG)
  );
  const [pluginEnabledMap, setPluginEnabledMap] = useState<Record<string, boolean>>(() => {
    const defaults: Record<string, boolean> = {};
    for (const pl of CORE_JARVIS_PLUGINS) defaults[pl.id] = pl.defaultEnabled;
    return {...defaults, ...loadJson<Record<string, boolean>>(STORAGE_KEYS.plugins, {})};
  });

  const personalityRef = useRef(personality);
  const responseStyleRef = useRef(responseStyle);
  const calendarEventsRef = useRef(calendarEvents);
  const shoppingListRef = useRef(shoppingList);
  const wellnessRef = useRef(wellness);
  const smartAutomationsRef = useRef(smartAutomations);
  const pinLockRecordRef = useRef(pinLockRecord);
  const quietHoursRef = useRef(quietHours);
  const latestReplyRef = useRef(latestReply);
  const firedAutomationKeysRef = useRef<Set<string>>(new Set());

  personalityRef.current = personality;
  responseStyleRef.current = responseStyle;
  calendarEventsRef.current = calendarEvents;
  shoppingListRef.current = shoppingList;
  wellnessRef.current = wellness;
  smartAutomationsRef.current = smartAutomations;
  pinLockRecordRef.current = pinLockRecord;
  quietHoursRef.current = quietHours;
  latestReplyRef.current = latestReply;

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.personality, personality);
      localStorage.setItem(STORAGE_KEYS.responseStyle, responseStyle);
    } catch {
      // Ignore storage quota
    }
  }, [personality, responseStyle]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.calendarEvents, JSON.stringify(calendarEvents));
    } catch {
      // Ignore
    }
  }, [calendarEvents]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.shoppingList, JSON.stringify(shoppingList));
    } catch {
      // Ignore
    }
  }, [shoppingList]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.habits, JSON.stringify(habits));
    } catch {
      // Ignore
    }
  }, [habits]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.wellness, JSON.stringify(wellness));
    } catch {
      // Ignore
    }
  }, [wellness]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.smartAutomations, JSON.stringify(smartAutomations));
    } catch {
      // Ignore
    }
  }, [smartAutomations]);

  useEffect(() => {
    try {
      if (pinLockRecord) {
        localStorage.setItem(STORAGE_KEYS.pinLock, JSON.stringify(pinLockRecord));
      } else {
        localStorage.removeItem(STORAGE_KEYS.pinLock);
      }
    } catch {
      // Ignore
    }
  }, [pinLockRecord]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.quietHours, JSON.stringify(quietHours));
    } catch {
      // Ignore
    }
  }, [quietHours]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.auditLog, JSON.stringify(auditLog.slice(0, 100)));
    } catch {
      // Ignore
    }
  }, [auditLog]);

  useEffect(() => {
    try {
      localStorage.setItem(
        STORAGE_KEYS.commandHistory,
        JSON.stringify(commandHistory.slice(0, 80))
      );
    } catch {
      // Ignore
    }
  }, [commandHistory]);

  useEffect(() => {
    try {
      localStorage.setItem(
        STORAGE_KEYS.searchHistory,
        JSON.stringify(searchHistory.slice(0, 60))
      );
    } catch {
      // Ignore
    }
  }, [searchHistory]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.pcBridge, JSON.stringify(pcBridge));
    } catch {
      // Ignore
    }
  }, [pcBridge]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.plugins, JSON.stringify(pluginEnabledMap));
    } catch {
      // Ignore
    }
  }, [pluginEnabledMap]);

  useEffect(() => {
    localMediaRef.current = localMedia;
  }, [localMedia]);

  useEffect(() => {
    ownerVoiceProfileRef.current = ownerVoiceProfile;
  }, [ownerVoiceProfile]);

  useEffect(() => {
    activeLocalMediaIdRef.current = activeLocalMediaId;
  }, [activeLocalMediaId]);

  useEffect(() => {
    activeSongRef.current = activeSong;
    if (activeSong) {
      lastSongRef.current = activeSong;
    }
  }, [activeSong]);

  // Revoke local object URLs on unmount to keep mobile memory clean
  useEffect(() => {
    return () => {
      for (const item of localMediaRef.current) {
        try {
          URL.revokeObjectURL(item.url);
        } catch {
          // Ignore revoke error
        }
      }
    };
  }, []);

  // Hydrate High-Capacity IndexedDB Vault on mount (auto-migrates localStorage if IndexedDB is fresh)
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const snapshot = await loadFullVaultSnapshot();
        if (!active) return;
        if (snapshot) {
          const hasIdbData =
            (snapshot.memories && snapshot.memories.length > 0) ||
            (snapshot.messages && snapshot.messages.length > 0) ||
            (snapshot.notes && snapshot.notes.length > 0);
          if (hasIdbData) {
            if (Array.isArray(snapshot.memories)) setMemories(snapshot.memories);
            if (Array.isArray(snapshot.messages)) setMessages(snapshot.messages);
            if (Array.isArray(snapshot.contacts) && snapshot.contacts.length > 0) {
              setContacts(snapshot.contacts);
            }
            if (Array.isArray(snapshot.notes)) setNotes(snapshot.notes);
            if (Array.isArray(snapshot.tasks)) setTasks(snapshot.tasks);
            if (Array.isArray(snapshot.alarms)) setAlarms(snapshot.alarms);
            if (Array.isArray(snapshot.routines) && snapshot.routines.length > 0) {
              setRoutines(snapshot.routines);
            }
          } else {
            await saveFullVaultSnapshot({
              memories: memoriesRef.current,
              messages: sanitizeMessagesForStorage(messagesRef.current),
              contacts: contactsRef.current,
              notes,
              tasks: tasksRef.current,
              alarms,
              routines: routinesRef.current,
              profile: profileRef.current,
            });
          }
        }
      } catch {
        // Fallback gracefully to localStorage
      } finally {
        if (active) setVaultHydrated(true);
      }
    })();
    return () => {
      active = false;
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Subscribe to Firebase Google Workspace Auth state
  useEffect(() => {
    try {
      return subscribeWorkspaceAuth((user, hasToken) => {
        setWorkspaceUser(user);
        setHasWorkspaceToken(hasToken);
      });
    } catch {
      return undefined;
    }
  }, []);

  // Recompute high-capacity vault storage metrics whenever data changes
  useEffect(() => {
    let cancelled = false;
    getVaultStorageStats({
      memories,
      messages: sanitizeMessagesForStorage(messages),
      contacts,
      notes,
      tasks,
      alarms,
      routines,
      profile: userProfile,
    })
      .then((stats) => {
        if (!cancelled) setVaultStats(stats);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [memories, messages, contacts, notes, tasks, alarms, routines, userProfile]);

  useEffect(() => {
    messagesRef.current = messages;
    const sanitizedFull = sanitizeMessagesForStorage(messages);
    if (vaultHydrated) {
      void saveVaultKey('messages', sanitizedFull);
    }
    try {
      localStorage.setItem(
        STORAGE_KEYS.messages,
        JSON.stringify(sanitizeMessagesForLocalStorage(messages))
      );
    } catch {
      // Ignore localStorage quota overflow — full archive is safely stored in IndexedDB
    }
  }, [messages, vaultHydrated]);

  useEffect(() => {
    memoriesRef.current = memories;
    if (vaultHydrated) {
      void saveVaultKey('memories', memories);
    }
    try {
      localStorage.setItem(
        STORAGE_KEYS.memories,
        JSON.stringify(memories.slice(0, 250))
      );
    } catch {
      // Full 10,000-fact memory vault is stored in IndexedDB
    }
  }, [memories, vaultHydrated]);

  useEffect(() => {
    contactsRef.current = contacts;
    if (vaultHydrated) void saveVaultKey('contacts', contacts);
    try {
      localStorage.setItem(STORAGE_KEYS.contacts, JSON.stringify(contacts));
    } catch {
      // Ignore
    }
  }, [contacts, vaultHydrated]);

  useEffect(() => {
    tasksRef.current = tasks;
    if (vaultHydrated) void saveVaultKey('tasks', tasks);
    try {
      localStorage.setItem(STORAGE_KEYS.tasks, JSON.stringify(tasks));
    } catch {
      // Ignore
    }
  }, [tasks, vaultHydrated]);

  useEffect(() => {
    notesRef.current = notes;
    if (vaultHydrated) void saveVaultKey('notes', notes);
    try {
      localStorage.setItem(STORAGE_KEYS.notes, JSON.stringify(notes));
    } catch {
      // Ignore
    }
  }, [notes, vaultHydrated]);

  useEffect(() => {
    timersRef.current = timers;
  }, [timers]);

  useEffect(() => {
    if (vaultHydrated) void saveVaultKey('alarms', alarms);
    try {
      localStorage.setItem(STORAGE_KEYS.alarms, JSON.stringify(alarms));
    } catch {
      // Ignore
    }
  }, [alarms, vaultHydrated]);

  useEffect(() => {
    routinesRef.current = routines;
    if (vaultHydrated) void saveVaultKey('routines', routines);
    try {
      localStorage.setItem(STORAGE_KEYS.routines, JSON.stringify(routines));
    } catch {
      // Ignore
    }
  }, [routines, vaultHydrated]);

  useEffect(() => {
    deviceStatusRef.current = deviceStatus;
  }, [deviceStatus]);

  useEffect(() => {
    launchBehaviorRef.current = launchBehavior;
    localStorage.setItem(
      STORAGE_KEYS.launchBehavior,
      JSON.stringify(launchBehavior)
    );
  }, [launchBehavior]);

  useEffect(() => {
    profileRef.current = userProfile;
    localStorage.setItem(STORAGE_KEYS.profile, JSON.stringify(userProfile));
  }, [userProfile]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.language, language);
  }, [language]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.wakeSensitivity, wakeSensitivity);
    } catch {
      // Ignore storage error
    }
  }, [wakeSensitivity]);

  const refreshApiHealth = useCallback(async (): Promise<ApiHealthStatus> => {
    const online =
      typeof navigator === 'undefined' ? true : navigator.onLine !== false;
    setIsOnline(online);
    if (!online) {
      const offlineState: ApiHealthStatus = {
        status: 'offline',
        geminiConfigured: false,
        primaryModel: 'gemini-3.5-flash-lite',
        latencyMs: null,
        checkedAt: Date.now(),
      };
      setApiHealth(offlineState);
      return offlineState;
    }
    const started = performance.now();
    try {
      const ctrl = new AbortController();
      const timer = window.setTimeout(() => ctrl.abort(), 5000);
      let resp: Response;
      try {
        resp = await fetch('/api/health', {signal: ctrl.signal});
      } finally {
        window.clearTimeout(timer);
      }
      const latencyMs = Math.max(1, Math.round(performance.now() - started));
      if (!resp.ok) {
        const failedState: ApiHealthStatus = {
          status: 'error',
          geminiConfigured: false,
          primaryModel: 'gemini-3.5-flash-lite',
          latencyMs,
          checkedAt: Date.now(),
        };
        setApiHealth(failedState);
        return failedState;
      }
      const data = (await resp.json()) as {
        ok?: boolean;
        geminiConfigured?: boolean;
        primaryModel?: string;
      };
      const nextState: ApiHealthStatus = {
        status: data.geminiConfigured ? 'connected' : 'unconfigured',
        geminiConfigured: Boolean(data.geminiConfigured),
        primaryModel: data.primaryModel || 'gemini-3.5-flash-lite',
        latencyMs,
        checkedAt: Date.now(),
      };
      setApiHealth(nextState);
      return nextState;
    } catch {
      const errState: ApiHealthStatus = {
        status: 'error',
        geminiConfigured: false,
        primaryModel: 'gemini-3.5-flash-lite',
        latencyMs: null,
        checkedAt: Date.now(),
      };
      setApiHealth(errState);
      return errState;
    }
  }, []);

  useEffect(() => {
    void refreshApiHealth();
    const handleOnline = () => {
      setIsOnline(true);
      void refreshApiHealth();
    };
    const handleOffline = () => {
      setIsOnline(false);
      setApiHealth((prev) => ({
        ...prev,
        status: 'offline',
        latencyMs: null,
        checkedAt: Date.now(),
      }));
    };
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [refreshApiHealth]);

  const enterSleepModeRef = useRef<(announce?: boolean) => void>(() => {});
  const announcedTimerIdsRef = useRef<Set<string>>(new Set());
  const announcedAlarmKeysRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    localStorage.setItem(
      STORAGE_KEYS.voiceReply,
      JSON.stringify(voiceReplyEnabled)
    );
  }, [voiceReplyEnabled]);

  useEffect(() => {
    localStorage.setItem(
      STORAGE_KEYS.pocketDirectListen,
      JSON.stringify(pocketDirectListen)
    );
  }, [pocketDirectListen]);

  useEffect(() => {
    localStorage.setItem(
      STORAGE_KEYS.alwaysListen,
      JSON.stringify(alwaysListen)
    );
  }, [alwaysListen]);

  useEffect(() => {
    localStorage.setItem(
      STORAGE_KEYS.noiseShield,
      JSON.stringify(noiseShield)
    );
  }, [noiseShield]);

  useEffect(() => {
    if (ownerVoiceProfile) {
      localStorage.setItem(
        STORAGE_KEYS.ownerVoiceProfile,
        JSON.stringify(ownerVoiceProfile)
      );
    } else {
      localStorage.removeItem(STORAGE_KEYS.ownerVoiceProfile);
    }
  }, [ownerVoiceProfile]);

  useEffect(() => {
    localStorage.setItem(
      STORAGE_KEYS.ownerVoiceLockEnabled,
      JSON.stringify(ownerVoiceLockEnabled)
    );
  }, [ownerVoiceLockEnabled]);

  useEffect(() => {
    localStorage.setItem(
      STORAGE_KEYS.voiceLockStrictness,
      voiceLockStrictness
    );
  }, [voiceLockStrictness]);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
    localStorage.setItem(STORAGE_KEYS.theme, darkMode ? 'dark' : 'light');
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute('content', darkMode ? '#05080F' : '#F3F6FA');
    }
  }, [darkMode]);

  // Battery status reader
  useEffect(() => {
    const nav = navigator as unknown as {
      getBattery?: () => Promise<{
        level: number;
        charging: boolean;
        addEventListener: (e: string, fn: () => void) => void;
        removeEventListener: (e: string, fn: () => void) => void;
      }>;
    };
    if (!nav.getBattery) return;
    let batObj: Awaited<ReturnType<NonNullable<typeof nav.getBattery>>> | null =
      null;
    const sync = () => {
      if (!batObj) return;
      setDeviceStatus((p) => ({
        ...p,
        batteryLevel: batObj!.level,
        batteryCharging: batObj!.charging,
      }));
    };
    nav
      .getBattery()
      .then((b) => {
        batObj = b;
        sync();
        b.addEventListener('levelchange', sync);
        b.addEventListener('chargingchange', sync);
      })
      .catch(() => {});
    return () => {
      if (batObj) {
        batObj.removeEventListener('levelchange', sync);
        batObj.removeEventListener('chargingchange', sync);
      }
    };
  }, []);

  // Sync persisted display settings, root text scale, and screen keep-awake lock
  useEffect(() => {
    displaySettingsRef.current = displaySettings;
    try {
      localStorage.setItem(
        STORAGE_KEYS.display,
        JSON.stringify(displaySettings)
      );
    } catch {
      // Ignore storage error
    }
    const pct = fontScaleToPercent(displaySettings.fontScale);
    document.documentElement.style.fontSize = `${pct}%`;
  }, [displaySettings]);

  useEffect(() => {
    return () => {
      document.documentElement.style.fontSize = '';
    };
  }, []);

  useEffect(() => {
    if (displaySettings.keepAwake) {
      hardware.requestWakeLock().then((locked) => {
        setDeviceStatus((prev) => ({...prev, wakeLockActive: locked}));
      });
    } else if (!deviceStatusRef.current.pocketModeOn) {
      hardware.releaseWakeLock().then(() => {
        setDeviceStatus((prev) => ({...prev, wakeLockActive: false}));
      });
    }
  }, [displaySettings.keepAwake]);

  // Re-acquire Wake Lock automatically when returning to tab in Pocket Mode or Keep-Awake Mode
  useEffect(() => {
    const onVisibility = async () => {
      if (
        document.visibilityState === 'visible' &&
        (deviceStatusRef.current.pocketModeOn ||
          displaySettingsRef.current.keepAwake)
      ) {
        const locked = await hardware.requestWakeLock();
        setDeviceStatus((prev) => ({...prev, wakeLockActive: locked}));
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, []);

  useEffect(() => {
    return () => {
      if (pendingLaunchTimerRef.current !== null) {
        window.clearTimeout(pendingLaunchTimerRef.current);
      }
      hardware.releaseTorchStream();
      hardware.releaseWakeLock();
      hardware.stopBackgroundKeepAlive();
    };
  }, []);

  const applyFlashlight = useCallback(
    async (desired: 'on' | 'off' | 'toggle'): Promise<string> => {
      const targetOn =
        desired === 'toggle'
          ? !deviceStatusRef.current.flashlightOn
          : desired === 'on';
      const result = await hardware.setFlashlight(targetOn);
      setDeviceStatus((prev) => ({
        ...prev,
        flashlightOn: result.on,
        flashlightMode: result.mode,
      }));
      return result.detail;
    },
    []
  );

  const applyPocketMode = useCallback(async (enabled: boolean) => {
    if (enabled) {
      const locked = await hardware.requestWakeLock();
      hardware.startBackgroundKeepAlive();
      try {
        if (
          document.documentElement.requestFullscreen &&
          !document.fullscreenElement
        ) {
          await document.documentElement.requestFullscreen();
        }
      } catch {
        // Optional in iframe
      }
      setAlwaysListen(true);
      setDeviceStatus((prev) => ({
        ...prev,
        pocketModeOn: true,
        wakeLockActive: locked,
      }));
      hardware.vibrate('short');
    } else {
      await hardware.releaseWakeLock();
      hardware.stopBackgroundKeepAlive();
      try {
        if (document.fullscreenElement && document.exitFullscreen) {
          await document.exitFullscreen();
        }
      } catch {
        // Ignore
      }
      setDeviceStatus((prev) => ({
        ...prev,
        pocketModeOn: false,
        wakeLockActive: false,
      }));
    }
  }, []);

  const handleDisplayControl = useCallback(
    (operation: DisplayOperation, value?: number): string => {
      if (operation === 'fullscreen_on') {
        if (
          document.documentElement.requestFullscreen &&
          !document.fullscreenElement
        ) {
          document.documentElement.requestFullscreen().catch(() => {});
        }
        return 'Full screen activated';
      }
      if (operation === 'fullscreen_off') {
        if (document.fullscreenElement && document.exitFullscreen) {
          document.exitFullscreen().catch(() => {});
        }
        return 'Exited full screen';
      }
      if (
        operation === 'scroll_down' ||
        operation === 'scroll_up' ||
        operation === 'scroll_top'
      ) {
        const drawerEl = document.querySelector<HTMLElement>(
          '[data-jarvis-scroll="true"]'
        );
        if (operation === 'scroll_top') {
          if (drawerEl) drawerEl.scrollTo({top: 0, behavior: 'smooth'});
          window.scrollTo({top: 0, behavior: 'smooth'});
          return 'Scrolled to top';
        }
        const delta = operation === 'scroll_down' ? 420 : -420;
        if (drawerEl) drawerEl.scrollBy({top: delta, behavior: 'smooth'});
        window.scrollBy({top: delta, behavior: 'smooth'});
        return operation === 'scroll_down' ? 'Scrolled down' : 'Scrolled up';
      }
      if (operation === 'reset_all') {
        if (document.fullscreenElement && document.exitFullscreen) {
          document.exitFullscreen().catch(() => {});
        }
        setDisplaySettings({...DEFAULT_DISPLAY_SETTINGS});
        return 'Display reset to normal';
      }
      let nextState = displaySettingsRef.current;
      setDisplaySettings((prev) => {
        nextState = applyDisplayOperation(prev, operation, value);
        return nextState;
      });
      if (
        operation === 'brightness_set' ||
        operation === 'brightness_up' ||
        operation === 'brightness_down'
      ) {
        const preview = applyDisplayOperation(
          displaySettingsRef.current,
          operation,
          value
        );
        return `Brightness ${preview.brightness}%`;
      }
      if (operation === 'eye_comfort_on') return 'Eye Comfort ON';
      if (operation === 'eye_comfort_off') return 'Eye Comfort OFF';
      if (operation === 'keep_awake_on') return 'Keep Screen Awake ON';
      if (operation === 'keep_awake_off') return 'Auto-sleep restored';
      if (operation === 'font_up' || operation === 'font_down' || operation === 'font_reset') {
        const preview = applyDisplayOperation(
          displaySettingsRef.current,
          operation,
          value
        );
        return `Text size ${fontScaleToPercent(preview.fontScale)}%`;
      }
      return 'Display updated';
    },
    []
  );

  const addTimer = useCallback((durationSeconds: number, label: string) => {
    const clamped = Math.max(5, Math.min(86400, Math.round(durationSeconds)));
    setTimers((prev) => [
      {
        id: `timer-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        label: label || 'Timer',
        totalSeconds: clamped,
        remainingSeconds: clamped,
        running: true,
        finished: false,
      },
      ...prev,
    ]);
  }, []);

  const addAlarm = useCallback((time24: string, label: string): AlarmItem => {
    const clean = /^\d{2}:\d{2}$/.test(time24) ? time24 : '07:00';
    const cleanLabel = (label || 'Alarm').trim() || 'Alarm';
    const existing = alarmsRef.current.find(
      (a) =>
        a.time24 === clean &&
        a.label.toLowerCase() === cleanLabel.toLowerCase()
    );
    if (existing) {
      const updated: AlarmItem = {
        ...existing,
        enabled: true,
        ringing: false,
        lastTriggeredDate: undefined,
      };
      setAlarms((prev) => prev.map((a) => (a.id === existing.id ? updated : a)));
      return updated;
    }
    const created: AlarmItem = {
      id: `alarm-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      time24: clean,
      label: cleanLabel,
      enabled: true,
      ringing: false,
    };
    setAlarms((prev) => [created, ...prev]);
    return created;
  }, []);

  const toggleAlarmById = useCallback((id: string) => {
    setAlarms((prev) =>
      prev.map((a) =>
        a.id === id
          ? {
              ...a,
              enabled: !a.enabled,
              ringing: false,
              lastTriggeredDate: !a.enabled ? undefined : a.lastTriggeredDate,
            }
          : a
      )
    );
  }, []);

  const deleteAlarmById = useCallback((id: string) => {
    setAlarms((prev) => prev.filter((a) => a.id !== id));
  }, []);

  const stopAlarmById = useCallback((id?: string) => {
    hardware.stopAlarmRingtone();
    setAlarms((prev) =>
      prev.map((a) =>
        !id || a.id === id ? {...a, ringing: false} : a
      )
    );
  }, []);

  const snoozeAlarmById = useCallback((id?: string, minutes = 5): string => {
    hardware.stopAlarmRingtone();
    const targetTime = computeSnoozeTime24(new Date(), minutes);
    setAlarms((prev) => {
      const targetAlarm = id
        ? prev.find((a) => a.id === id)
        : prev.find((a) => a.ringing) || prev[0];
      if (!targetAlarm) return prev;
      return prev.map((a) =>
        a.id === targetAlarm.id
          ? {
              ...a,
              time24: targetTime,
              enabled: true,
              ringing: false,
              lastTriggeredDate: undefined,
              label: a.label.includes('(Snoozed)')
                ? a.label
                : `${a.label} (Snoozed)`,
            }
          : a
      );
    });
    return targetTime;
  }, []);

  const testRingAlarmById = useCallback((id: string) => {
    setAlarms((prev) =>
      prev.map((a) => (a.id === id ? {...a, enabled: true, ringing: true} : a))
    );
  }, []);

  const addTask = useCallback((title: string) => {
    setTasks((prev) => [
      {
        id: `task-${Date.now()}`,
        title,
        done: false,
        createdAt: nowTimeLabel(),
      },
      ...prev,
    ]);
  }, []);

  const completeTaskByTitle = useCallback((titleQuery: string) => {
    const q = titleQuery.toLowerCase();
    setTasks((prev) =>
      prev.map((t) =>
        t.title.toLowerCase().includes(q) || q.includes(t.title.toLowerCase())
          ? {...t, done: true}
          : t
      )
    );
  }, []);

  const addNote = useCallback((content: string) => {
    setNotes((prev) => [
      {id: `note-${Date.now()}`, content, createdAt: nowTimeLabel()},
      ...prev,
    ]);
  }, []);

  const savePermanentFact = useCallback(
    (fact: string, category: MemoryFact['category'] = 'general') => {
      if (!fact.trim()) return;
      setMemories((prev) =>
        mergeMemories(prev, [{fact: fact.trim(), category}], nowTimeLabel())
      );
    },
    []
  );

  const openCameraNow = useCallback(
    (facing: 'environment' | 'user', initialQuestion = '') => {
      setCameraFacing(facing);
      setCameraInitialQuestion(initialQuestion);
      setCameraModalOpen(true);
    },
    []
  );

  const buildBackupBundle = useCallback((): JarvisBackupBundle => {
    return buildJarvisBackupBundle({
      profile: profileRef.current,
      memories: memoriesRef.current,
      messages: messagesRef.current,
      contacts: contactsRef.current,
      notes,
      tasks: tasksRef.current,
      alarms,
      routines: routinesRef.current,
    });
  }, [alarms, notes]);

  const handleRestoreBackupBundle = useCallback(
    async (bundle: JarvisBackupBundle): Promise<void> => {
      setMemories(bundle.memories);
      setMessages(bundle.messages);
      if (bundle.contacts.length > 0) setContacts(bundle.contacts);
      setNotes(bundle.notes);
      setTasks(bundle.tasks);
      setAlarms(bundle.alarms);
      if (bundle.routines.length > 0) setRoutines(bundle.routines);
      if (bundle.profile) {
        setUserProfile((prev) => ({...prev, ...bundle.profile}));
      }
      await saveFullVaultSnapshot({
        memories: bundle.memories,
        messages: bundle.messages,
        contacts: bundle.contacts.length > 0 ? bundle.contacts : contactsRef.current,
        notes: bundle.notes,
        tasks: bundle.tasks,
        alarms: bundle.alarms,
        routines: bundle.routines.length > 0 ? bundle.routines : routinesRef.current,
        profile: bundle.profile
          ? {...profileRef.current, ...bundle.profile}
          : profileRef.current,
      });
    },
    []
  );

  const cancelPendingLaunch = useCallback(() => {
    if (pendingLaunchTimerRef.current !== null) {
      window.clearTimeout(pendingLaunchTimerRef.current);
      pendingLaunchTimerRef.current = null;
    }
    setPendingLaunch(null);
  }, []);

  const dispatchExternalLink = useCallback(
    (url: string, newTab: boolean, label: string) => {
      const mode = launchBehaviorRef.current;
      if (mode === 'manual') return;
      if (mode === 'countdown') {
        cancelPendingLaunch();
        setPendingLaunch({label, url, newTab});
        pendingLaunchTimerRef.current = window.setTimeout(() => {
          pendingLaunchTimerRef.current = null;
          setPendingLaunch(null);
          triggerLinkNavigation(url, newTab);
        }, 3000);
        return;
      }
      triggerLinkNavigation(url, newTab);
    },
    [cancelPendingLaunch]
  );

  const handleImportLocalFiles = useCallback(
    (files: FileList | File[], folderName?: string): number => {
      const list = Array.from(files);
      const addedItems: LocalMediaItem[] = [];
      for (const file of list) {
        const kind = classifyLocalMediaFile({name: file.name, type: file.type});
        if (!kind) continue;
        const url = URL.createObjectURL(file);
        const relPath =
          (file as File & {webkitRelativePath?: string}).webkitRelativePath ||
          '';
        const derivedFolder =
          folderName ||
          (relPath.includes('/') ? relPath.split('/')[0] : undefined);
        addedItems.push({
          id: `lm-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          name: file.name,
          title: cleanMediaTitle(file.name),
          kind,
          mimeType: file.type || '',
          size: file.size || 0,
          url,
          folder: derivedFolder,
        });
      }
      if (addedItems.length > 0) {
        setLocalMedia((prev) => [...addedItems, ...prev]);
      }
      return addedItems.length;
    },
    []
  );

  const handlePickPhoneFolder = useCallback(async (): Promise<{
    added: number;
    error?: string;
  }> => {
    const win = window as Window & {
      showDirectoryPicker?: (opts?: {mode?: 'read'}) => Promise<{
        name: string;
        values: () => AsyncIterable<{
          kind: 'file' | 'directory';
          name: string;
          getFile?: () => Promise<File>;
          values?: () => AsyncIterable<unknown>;
        }>;
      }>;
    };
    if (!win.showDirectoryPicker) {
      return {added: 0, error: 'Folder picker not available on this browser.'};
    }
    try {
      const dirHandle = await win.showDirectoryPicker({mode: 'read'});
      const collected: File[] = [];
      const MAX_FILES = 250;

      const walk = async (
        handle: {
          values: () => AsyncIterable<{
            kind: 'file' | 'directory';
            name: string;
            getFile?: () => Promise<File>;
            values?: () => AsyncIterable<unknown>;
          }>;
        },
        depth: number
      ) => {
        if (depth > 3 || collected.length >= MAX_FILES) return;
        for await (const entry of handle.values()) {
          if (collected.length >= MAX_FILES) break;
          if (entry.kind === 'file' && entry.getFile) {
            try {
              const f = await entry.getFile();
              if (classifyLocalMediaFile({name: f.name, type: f.type})) {
                collected.push(f);
              }
            } catch {
              // Skip unreadable file
            }
          } else if (entry.kind === 'directory' && entry.values) {
            await walk(
              entry as {
                values: () => AsyncIterable<{
                  kind: 'file' | 'directory';
                  name: string;
                  getFile?: () => Promise<File>;
                  values?: () => AsyncIterable<unknown>;
                }>;
              },
              depth + 1
            );
          }
        }
      };

      await walk(dirHandle, 0);
      const added = handleImportLocalFiles(collected, dirHandle.name);
      return {
        added,
        error:
          added === 0
            ? 'Is folder mein koi MP3, movie ya photo nahi mili.'
            : undefined,
      };
    } catch (err: unknown) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return {added: 0};
      }
      return {
        added: 0,
        error: 'Folder access open nahi ho saka. Direct file select button use karein.',
      };
    }
  }, [handleImportLocalFiles]);

  const handlePlayLocalItem = useCallback((item: LocalMediaItem) => {
    humanVoicePlayer.stop();
    setActiveSong(null);
    setActiveLocalMediaId(item.id);
    setDrawerOpen(false);
  }, []);

  const handleRemoveLocalItem = useCallback((id: string) => {
    setLocalMedia((prev) => {
      const target = prev.find((item) => item.id === id);
      if (target) {
        try {
          URL.revokeObjectURL(target.url);
        } catch {
          // Ignore
        }
      }
      return prev.filter((item) => item.id !== id);
    });
    setActiveLocalMediaId((curr) => (curr === id ? null : curr));
  }, []);

  const handleClearAllLocalMedia = useCallback(() => {
    for (const item of localMediaRef.current) {
      try {
        URL.revokeObjectURL(item.url);
      } catch {
        // Ignore
      }
    }
    setLocalMedia([]);
    setActiveLocalMediaId(null);
  }, []);

  const handleNextMedia = useCallback((): string | null => {
    const currLocalId = activeLocalMediaIdRef.current;
    if (currLocalId) {
      const items = localMediaRef.current;
      const current = items.find((i) => i.id === currLocalId);
      if (current) {
        const sameKind = items.filter((i) => i.kind === current.kind);
        if (sameKind.length > 1) {
          const idx = sameKind.findIndex((i) => i.id === currLocalId);
          const next = sameKind[(idx + 1) % sameKind.length];
          setActiveLocalMediaId(next.id);
          return next.title;
        }
      }
      return null;
    }

    const currSong = activeSongRef.current;
    if (currSong && currSong.queue && currSong.queue.length > 1) {
      const nextIdx = (currSong.queueIndex + 1) % currSong.queue.length;
      const nextTrack = currSong.queue[nextIdx];
      setActiveSong({
        ...currSong,
        ...nextTrack,
        queueIndex: nextIdx,
        startedAt: Date.now(),
      });
      return nextTrack.title;
    }
    return null;
  }, []);

  const handlePrevMedia = useCallback((): string | null => {
    const currLocalId = activeLocalMediaIdRef.current;
    if (currLocalId) {
      const items = localMediaRef.current;
      const current = items.find((i) => i.id === currLocalId);
      if (current) {
        const sameKind = items.filter((i) => i.kind === current.kind);
        if (sameKind.length > 1) {
          const idx = sameKind.findIndex((i) => i.id === currLocalId);
          const prev = sameKind[(idx - 1 + sameKind.length) % sameKind.length];
          setActiveLocalMediaId(prev.id);
          return prev.title;
        }
      }
      return null;
    }

    const currSong = activeSongRef.current;
    if (currSong && currSong.queue && currSong.queue.length > 1) {
      const prevIdx =
        (currSong.queueIndex - 1 + currSong.queue.length) % currSong.queue.length;
      const prevTrack = currSong.queue[prevIdx];
      setActiveSong({
        ...currSong,
        ...prevTrack,
        queueIndex: prevIdx,
        startedAt: Date.now(),
      });
      return prevTrack.title;
    }
    return null;
  }, []);

  const applyMediaControl = useCallback(
    (op: MediaControlOp): string => {
      if (op === 'stop') {
        setActiveSong(null);
        setActiveLocalMediaId(null);
        return 'Playback stopped';
      }
      if (op === 'next') {
        const title = handleNextMedia();
        return title ? `Playing next: ${title}` : 'Next track unavailable';
      }
      if (op === 'previous') {
        const title = handlePrevMedia();
        return title ? `Playing previous: ${title}` : 'Previous track unavailable';
      }
      // If user closed/stopped a song and says "yahi song dubara say play kar do" or "play kar do",
      // automatically restore and replay their last played song!
      if (
        (op === 'replay' || op === 'resume') &&
        !activeSongRef.current &&
        !activeLocalMediaIdRef.current &&
        lastSongRef.current
      ) {
        humanVoicePlayer.stop();
        const restored: ActiveSong = {
          ...lastSongRef.current,
          startedAt: Date.now(),
        };
        setActiveSong(restored);
        return `Replaying: ${restored.title}`;
      }
      if (!activeSongRef.current && !activeLocalMediaIdRef.current) {
        return 'No song currently playing';
      }
      if (op === 'resume' || op === 'replay') {
        humanVoicePlayer.stop();
      }
      setMediaControlSignal({op, seq: Date.now() + Math.random()});
      return `Media ${op}`;
    },
    [handleNextMedia, handlePrevMedia]
  );

  const playDirectSong = useCallback(
    async (
      query: string
    ): Promise<{
      playedInApp: boolean;
      playedLocally?: boolean;
      title: string;
      watchUrl: string;
    }> => {
      const cleanQuery = query.trim() || 'Pasoori Coke Studio official song';

      // 1) If user has a matching MP3 in their loaded phone library, play it locally with zero lag!
      const localMatch = findMatchingLocalMedia(
        localMediaRef.current,
        cleanQuery,
        'audio'
      );
      if (localMatch && cleanQuery.length > 1) {
        hardware.stopBackgroundKeepAlive();
        humanVoicePlayer.stop();
        setActiveSong(null);
        setActiveLocalMediaId(localMatch.id);
        return {
          playedInApp: true,
          playedLocally: true,
          title: localMatch.title,
          watchUrl: '',
        };
      }

      // Offline safeguard: if offline, play any available phone MP3 or open Phone Media Library instead of failing YouTube fetch
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        const anyLocalAudio = findMatchingLocalMedia(
          localMediaRef.current,
          '',
          'audio'
        );
        if (anyLocalAudio) {
          hardware.stopBackgroundKeepAlive();
          humanVoicePlayer.stop();
          setActiveSong(null);
          setActiveLocalMediaId(anyLocalAudio.id);
          return {
            playedInApp: true,
            playedLocally: true,
            title: anyLocalAudio.title,
            watchUrl: '',
          };
        }
        setMediaLibraryFilter('audio');
        setDrawerTab('media');
        setDrawerOpen(true);
        return {
          playedInApp: false,
          playedLocally: false,
          title: cleanQuery,
          watchUrl: '',
        };
      }

      // 2) Check instant 0ms client song cache (works seamlessly even on slow 2G/3G!)
      const songCacheKey = cleanQuery.toLowerCase();
      const cachedTracks = clientSongCacheRef.current.get(songCacheKey);
      if (cachedTracks && cachedTracks.length > 0 && cachedTracks[0]?.videoId) {
        const first = cachedTracks[0];
        hardware.stopBackgroundKeepAlive();
        humanVoicePlayer.stop();
        setActiveLocalMediaId(null);
        setActiveSong({
          videoId: first.videoId,
          title: first.title || cleanQuery,
          channel: first.channel || 'YouTube',
          query: cleanQuery,
          embedUrl: first.embedUrl,
          watchUrl: first.watchUrl,
          thumbnailUrl: first.thumbnailUrl,
          startedAt: Date.now(),
          queue: cachedTracks,
          queueIndex: 0,
        });
        return {
          playedInApp: true,
          title: first.title || cleanQuery,
          watchUrl: first.watchUrl,
        };
      }

      // 3) Otherwise search YouTube and load top playable queue (so Next/Prev works via voice & Bluetooth!)
      const fallbackUrl = buildExternalServiceUrl('youtube', cleanQuery);
      try {
        const controller = new AbortController();
        const {mediaSearchMs} = getAssistantTimeouts();
        const searchTimer = window.setTimeout(
          () => controller.abort(),
          mediaSearchMs
        );
        let res: Response;
        try {
          res = await fetch(
            `/api/media/search?q=${encodeURIComponent(cleanQuery)}`,
            {signal: controller.signal}
          );
        } finally {
          window.clearTimeout(searchTimer);
        }
        if (res.ok) {
          const data = (await res.json()) as {
            found?: boolean;
            track?: SongTrackItem | null;
            tracks?: SongTrackItem[];
          };
          const tracks =
            Array.isArray(data.tracks) && data.tracks.length > 0
              ? data.tracks
              : data.track?.videoId
                ? [data.track]
                : [];
          const first = tracks[0];
          if (data.found && first?.videoId) {
            if (clientSongCacheRef.current.size >= 40) {
              const oldestKey = clientSongCacheRef.current.keys().next().value;
              if (oldestKey) clientSongCacheRef.current.delete(oldestKey);
            }
            clientSongCacheRef.current.set(songCacheKey, tracks);
            hardware.stopBackgroundKeepAlive();
            humanVoicePlayer.stop();
            setActiveLocalMediaId(null);
            setActiveSong({
              videoId: first.videoId,
              title: first.title || cleanQuery,
              channel: first.channel || 'YouTube',
              query: cleanQuery,
              embedUrl: first.embedUrl,
              watchUrl: first.watchUrl,
              thumbnailUrl: first.thumbnailUrl,
              startedAt: Date.now(),
              queue: tracks,
              queueIndex: 0,
            });
            return {
              playedInApp: true,
              title: first.title || cleanQuery,
              watchUrl: first.watchUrl,
            };
          }
        }
      } catch {
        // Fallback to direct YouTube launch if media search fails
      }
      dispatchExternalLink(fallbackUrl, true, `YouTube · ${cleanQuery}`);
      return {
        playedInApp: false,
        title: cleanQuery,
        watchUrl: fallbackUrl,
      };
    },
    [dispatchExternalLink]
  );

  const triggerZeroTapBridge = useCallback(
    async (payload: {
      action:
        | 'call'
        | 'sms'
        | 'alarm'
        | 'whatsapp'
        | 'test'
        | 'silent'
        | 'ring'
        | 'settings'
        | 'screenshot';
      phone?: string;
      contactName?: string;
      message?: string;
    }): Promise<{ok: boolean; error?: string}> => {
      const hookUrl = bridgeWebhookRef.current.trim();
      if (!hookUrl) return {ok: false, error: 'Bridge webhook not configured.'};
      const check = validateBridgeWebhookUrl(hookUrl);
      if (!check.valid || !check.normalizedUrl) {
        return {ok: false, error: check.reason};
      }
      try {
        const resp = await fetch('/api/bridge/trigger', {
          method: 'POST',
          headers: {'Content-Type': 'application/json'},
          body: JSON.stringify({
            webhookUrl: check.normalizedUrl,
            ...payload,
          }),
        });
        const data = (await resp.json()) as {ok?: boolean; error?: string};
        return {ok: Boolean(resp.ok && data.ok), error: data.error};
      } catch {
        return {ok: false, error: 'Network error triggering Android bridge.'};
      }
    },
    []
  );

  const executeSingleAction = useCallback(
    async (action: AssistantAction): Promise<AssistantAction> => {
      const p = action.params || {};

      switch (action.type) {
        case 'open_camera': {
          const camAction = String(p.action || 'open');
          const facing = (p.facing === 'user' ? 'user' : 'environment') as
            | 'environment'
            | 'user';
          const q = typeof p.question === 'string' ? p.question : '';
          if (camAction === 'close') {
            setCameraModalOpen(false);
            setCameraInitialQuestion('');
            return {
              ...action,
              status: 'executed',
              detail: 'Camera closed',
            };
          }
          if (camAction === 'flip') {
            if (cameraModalOpenRef.current) {
              setCameraCommandSignal((prev) => ({
                action: 'flip',
                seq: (prev?.seq || 0) + 1,
              }));
            } else {
              openCameraNow(facing, q);
            }
            return {
              ...action,
              status: 'executed',
              detail: 'Switched camera lens',
            };
          }
          if (camAction === 'capture' && cameraModalOpenRef.current) {
            setCameraCommandSignal((prev) => ({
              action: 'capture',
              seq: (prev?.seq || 0) + 1,
            }));
            return {
              ...action,
              status: 'executed',
              detail: 'Captured camera frame',
            };
          }
          if (camAction === 'scan_now' && cameraModalOpenRef.current) {
            setCameraCommandSignal((prev) => ({
              action: 'scan_now',
              seq: (prev?.seq || 0) + 1,
            }));
            return {
              ...action,
              status: 'executed',
              detail: 'Live object scan triggered',
            };
          }
          openCameraNow(facing, q);
          return {
            ...action,
            status: 'executed',
            detail: q
              ? 'Live Vision HUD opened with your question'
              : 'Live Vision HUD opened (auto object labels active)',
          };
        }
        case 'open_workspace_cloud': {
          setDrawerTab('cloud');
          setDrawerOpen(true);
          return {
            ...action,
            status: 'executed',
            detail:
              p.section === 'drive'
                ? 'Google Drive Backup panel ready'
                : 'Gmail & Cloud panel ready',
          };
        }
        case 'remember_fact': {
          const fact = String(p.fact || '').trim();
          const cat = (p.category as MemoryFact['category']) || 'general';
          if (fact) savePermanentFact(fact, cat);
          return {
            ...action,
            status: 'executed',
            detail: 'Saved permanently',
          };
        }
        case 'open_app_or_search': {
          const target = String(p.target || 'google') as AppLaunchTarget;
          const query = String(p.query || '');
          const url = buildExternalServiceUrl(target, query);
          dispatchExternalLink(url, target !== 'dialer', target);
          return {
            ...action,
            status: 'executed',
            launchUrl: url,
            detail: `Opened ${target}`,
          };
        }
        case 'play_song': {
          const query = String(p.query || '').trim() || 'Pasoori official song';
          const result = await playDirectSong(query);
          return {
            ...action,
            params: {
              ...p,
              query,
              resolvedTitle: result.title,
              playedInApp: result.playedInApp,
              playedLocally: Boolean(result.playedLocally),
            },
            status: 'executed',
            launchUrl: result.watchUrl,
            detail: result.playedLocally
              ? `Playing phone MP3: ${result.title}`
              : result.playedInApp
                ? `Playing directly: ${result.title}`
                : `Opened on YouTube`,
          };
        }
        case 'stop_song': {
          applyMediaControl('stop');
          return {
            ...action,
            status: 'executed',
            detail: 'Music stopped',
          };
        }
        case 'media_control': {
          const op = String(p.operation || 'pause') as MediaControlOp;
          const detail = applyMediaControl(op);
          return {
            ...action,
            status: 'executed',
            detail,
          };
        }
        case 'open_media_library': {
          const filter = String(p.filter || 'all') as 'all' | LocalMediaKind;
          setMediaLibraryFilter(filter);
          setDrawerTab('media');
          setDrawerOpen(true);
          return {
            ...action,
            status: 'executed',
            detail: `Opened phone ${filter === 'all' ? 'media library' : filter}`,
          };
        }
        case 'play_local_media': {
          const query = String(p.query || '').trim();
          const rawKind = String(p.kind || 'all');
          const kind: 'all' | LocalMediaKind =
            rawKind === 'audio' || rawKind === 'video' || rawKind === 'image'
              ? rawKind
              : 'all';
          const match = findMatchingLocalMedia(
            localMediaRef.current,
            query,
            kind === 'all' ? undefined : kind
          );
          if (match) {
            humanVoicePlayer.stop();
            setActiveSong(null);
            setActiveLocalMediaId(match.id);
            return {
              ...action,
              params: {...p, resolvedTitle: match.title, playedLocally: true},
              status: 'executed',
              detail: `Playing ${match.title}`,
            };
          }
          // User hasn't selected phone files yet -> open Media Library on the right tab!
          setMediaLibraryFilter(kind);
          setDrawerTab('media');
          setDrawerOpen(true);
          return {
            ...action,
            params: {...p, playedLocally: false},
            status: 'executed',
            detail: 'Select your phone MP3 / Movie / Gallery files once in Media tab',
          };
        }
        case 'toggle_flashlight': {
          const state = String(p.state || 'toggle') as 'on' | 'off' | 'toggle';
          const detail = await applyFlashlight(state);
          return {...action, status: 'executed', detail};
        }
        case 'toggle_pocket_mode': {
          const enabled = Boolean(p.enabled);
          await applyPocketMode(enabled);
          return {
            ...action,
            status: 'executed',
            detail: enabled ? 'Off-screen listening active' : 'Screen awake',
          };
        }
        case 'make_phone_call': {
          const phone = String(p.phoneNumber || '').trim();
          const name = String(p.contactName || phone || 'Call');
          const telUrl = phone ? buildTelUrl(phone) : '';
          // 1. Native Android APK Bridge (direct CALL_PHONE if installed)
          const nativeCallBridge = (
            window as unknown as {
              JarvisAndroidBridge?: {makeDirectCall?: (num: string) => string};
            }
          ).JarvisAndroidBridge;
          if (phone && nativeCallBridge?.makeDirectCall) {
            try {
              const raw = nativeCallBridge.makeDirectCall(phone);
              const parsed = JSON.parse(raw) as {ok?: boolean; message?: string};
              if (parsed.ok) {
                return {
                  ...action,
                  status: 'executed',
                  launchUrl: telUrl,
                  detail: parsed.message || `Direct Android Call (${phone})`,
                };
              }
            } catch {
              // Fallback to webhook / tel:
            }
          }
          // 2. MacroDroid Zero-Tap Bridge
          const onlineForBridge =
            typeof navigator === 'undefined' || navigator.onLine !== false;
          if (phone && onlineForBridge && bridgeWebhookRef.current.trim()) {
            const bridgeRes = await triggerZeroTapBridge({
              action: 'call',
              phone,
              contactName: name,
            });
            if (bridgeRes.ok) {
              return {
                ...action,
                status: 'executed',
                launchUrl: telUrl,
                detail: `Zero-Tap Direct Call sent (${phone})`,
              };
            }
          }
          // 3. Instant native tel: dialer launch (works 100% offline!)
          if (telUrl) {
            dispatchExternalLink(telUrl, false, `Call ${name}`);
          }
          return {
            ...action,
            status: phone ? 'executed' : 'failed',
            launchUrl: telUrl,
            detail: phone ? `Dialing ${phone}` : 'Number missing',
          };
        }
        case 'send_whatsapp_message': {
          const phone = String(p.phoneNumber || '').trim();
          const name = String(p.contactName || 'WhatsApp');
          const msg = String(p.message || '').trim();
          const waUrl = buildWhatsAppUrl(phone, msg);
          if (phone && bridgeWebhookRef.current.trim()) {
            const bridgeRes = await triggerZeroTapBridge({
              action: 'whatsapp',
              phone: normalizePhoneForWhatsApp(phone),
              contactName: name,
              message: msg,
            });
            if (bridgeRes.ok) {
              return {
                ...action,
                status: 'executed',
                launchUrl: waUrl,
                detail: 'Zero-Tap WhatsApp message sent',
              };
            }
          }
          dispatchExternalLink(waUrl, true, `WhatsApp ${name}`);
          return {
            ...action,
            status: 'executed',
            launchUrl: waUrl,
            detail: 'WhatsApp opened',
          };
        }
        case 'send_sms': {
          const phone = String(p.phoneNumber || '').trim();
          const name = String(p.contactName || 'SMS');
          const msg = String(p.message || '').trim();
          const smsUrl = phone ? buildSmsUrl(phone, msg) : '';
          // 1. Native Android APK Bridge
          const nativeSmsBridge = (
            window as unknown as {
              JarvisAndroidBridge?: {
                sendDirectSms?: (num: string, body: string) => string;
              };
            }
          ).JarvisAndroidBridge;
          if (phone && nativeSmsBridge?.sendDirectSms) {
            try {
              const raw = nativeSmsBridge.sendDirectSms(phone, msg);
              const parsed = JSON.parse(raw) as {ok?: boolean; message?: string};
              if (parsed.ok) {
                return {
                  ...action,
                  status: 'executed',
                  launchUrl: smsUrl,
                  detail: parsed.message || `Direct Android SMS (${phone})`,
                };
              }
            } catch {
              // Fallback to webhook / sms:
            }
          }
          // 2. MacroDroid Zero-Tap SMS Bridge
          const onlineForSmsBridge =
            typeof navigator === 'undefined' || navigator.onLine !== false;
          if (phone && onlineForSmsBridge && bridgeWebhookRef.current.trim()) {
            const bridgeRes = await triggerZeroTapBridge({
              action: 'sms',
              phone,
              contactName: name,
              message: msg,
            });
            if (bridgeRes.ok) {
              return {
                ...action,
                status: 'executed',
                launchUrl: smsUrl,
                detail: `Zero-Tap Direct SMS sent (${phone})`,
              };
            }
          }
          // 3. Offline native SIM sms: composer launch
          if (phone && smsUrl) {
            dispatchExternalLink(smsUrl, false, `SMS ${name}`);
          }
          return {
            ...action,
            status: phone ? 'executed' : 'ready',
            launchUrl: smsUrl,
            detail: phone ? `SMS ready for ${phone}` : 'Enter number to send SMS',
          };
        }
        case 'set_timer': {
          addTimer(Number(p.durationSeconds || 60), String(p.label || 'Timer'));
          return {...action, status: 'executed', detail: 'Timer running'};
        }
        case 'manage_timer': {
          const op = String(p.operation || 'status');
          const activeTimers = timersRef.current.filter((t) => !t.finished);
          if (activeTimers.length === 0) {
            const noTimerMsg =
              language === 'english'
                ? 'There is no active timer running right now.'
                : 'Is waqt koi timer chal nahi raha hai.';
            return {
              ...action,
              status: 'executed',
              params: {...p, verifiedReply: noTimerMsg},
              detail: 'No active timer',
            };
          }
          if (op === 'stop') {
            setTimers([]);
            return {
              ...action,
              status: 'executed',
              params: {
                ...p,
                verifiedReply:
                  language === 'english'
                    ? `Stopped and cleared ${activeTimers.length} timer${activeTimers.length > 1 ? 's' : ''}.`
                    : `Ji bilkul, ${activeTimers.length} timer stop aur clear kar diya hai.`,
              },
              detail: 'Timer stopped',
            };
          }
          if (op === 'pause') {
            setTimers((prev) => prev.map((t) => ({...t, running: false})));
            return {
              ...action,
              status: 'executed',
              params: {
                ...p,
                verifiedReply:
                  language === 'english'
                    ? 'Paused your active timer.'
                    : 'Ji bilkul, timer pause kar diya hai.',
              },
              detail: 'Timer paused',
            };
          }
          if (op === 'resume') {
            setTimers((prev) =>
              prev.map((t) => (!t.finished ? {...t, running: true} : t))
            );
            return {
              ...action,
              status: 'executed',
              params: {
                ...p,
                verifiedReply:
                  language === 'english'
                    ? 'Resumed your timer.'
                    : 'Ji bilkul, timer dobara resume kar diya hai.',
              },
              detail: 'Timer resumed',
            };
          }
          // status
          const top = activeTimers[0];
          const mins = Math.floor(top.remainingSeconds / 60);
          const secs = top.remainingSeconds % 60;
          const timeLeftStr =
            mins > 0 ? `${mins} min ${secs} sec` : `${secs} sec`;
          const statusMsg =
            language === 'english'
              ? `${top.label} has ${timeLeftStr} remaining (${top.running ? 'running' : 'paused'}).`
              : `${top.label} mein ${timeLeftStr} baqi hain (${top.running ? 'chal raha hai' : 'paused hai'}).`;
          return {
            ...action,
            status: 'executed',
            params: {...p, verifiedReply: statusMsg},
            detail: `${top.label} · ${timeLeftStr}`,
          };
        }
        case 'set_alarm': {
          const time24 = String(p.time24 || '07:00');
          const label = String(p.label || 'Alarm');
          const created = addAlarm(time24, label);
          let detail = `Active · ${formatTime12h(created.time24)}`;
          // Also sync with native Android Clock if running inside Jarvis APK wrapper
          const nativeAlarmBridge = (
            window as unknown as {
              JarvisAndroidBridge?: {
                setNativeAlarm?: (h: number, m: number, lbl: string) => string;
              };
            }
          ).JarvisAndroidBridge;
          const [hh, mm] = created.time24.split(':').map(Number);
          if (
            nativeAlarmBridge?.setNativeAlarm &&
            Number.isFinite(hh) &&
            Number.isFinite(mm)
          ) {
            try {
              const raw = nativeAlarmBridge.setNativeAlarm(hh, mm, created.label);
              const parsed = JSON.parse(raw) as {ok?: boolean};
              if (parsed.ok) {
                detail = `Synced with Android Clock · ${formatTime12h(created.time24)}`;
              }
            } catch {
              // In-app alarm remains active
            }
          }
          return {
            ...action,
            params: {
              ...p,
              alarmId: created.id,
              time24: created.time24,
              label: created.label,
            },
            status: 'executed',
            detail,
          };
        }
        case 'manage_alarm': {
          const op = String(p.operation || 'list');
          const targetTime = typeof p.time24 === 'string' ? p.time24 : '';
          const applyAll = Boolean(p.all);
          const snoozeMinutes = Math.max(1, Math.min(60, Number(p.snoozeMinutes || 5)));
          const currentAlarms = alarmsRef.current;
          const langNow = language;

          if (op === 'stop') {
            const ringingList = currentAlarms.filter((a) => a.ringing);
            stopAlarmById();
            const verifiedReply =
              ringingList.length > 0
                ? langNow === 'english'
                  ? 'Stopped the ringing alarm.'
                  : 'Ji bilkul, bajta hua alarm stop kar diya hai.'
                : langNow === 'english'
                  ? 'No alarm is currently ringing.'
                  : 'Is waqt koi alarm baj nahi raha hai.';
            return {
              ...action,
              status: 'executed',
              params: {...p, verifiedReply},
              detail: ringingList.length > 0 ? 'Alarm stopped' : 'No ringing alarm',
            };
          }

          if (op === 'snooze') {
            const ringingOne = currentAlarms.find((a) => a.ringing) || currentAlarms[0];
            if (!ringingOne) {
              const verifiedReply =
                langNow === 'english'
                  ? 'You have no alarm to snooze right now.'
                  : 'Abhi snooze karne ke liye koi alarm set nahi hai.';
              return {
                ...action,
                status: 'executed',
                params: {...p, verifiedReply},
                detail: 'No alarm found',
              };
            }
            const nextTime = snoozeAlarmById(ringingOne.id, snoozeMinutes);
            const prettyNext = formatTime12h(nextTime);
            const verifiedReply =
              langNow === 'english'
                ? `Snoozed ${ringingOne.label} for ${snoozeMinutes} minutes until ${prettyNext}.`
                : `Ji bilkul, ${ringingOne.label} alarm ${snoozeMinutes} minute ke liye ${prettyNext} tak snooze kar diya hai.`;
            return {
              ...action,
              status: 'executed',
              params: {...p, alarmId: ringingOne.id, time24: nextTime, verifiedReply},
              detail: `Snoozed until ${prettyNext}`,
            };
          }

          if (op === 'disable' || op === 'enable') {
            const turnOn = op === 'enable';
            const matches = targetTime
              ? currentAlarms.filter((a) => a.time24 === targetTime)
              : applyAll
                ? currentAlarms
                : currentAlarms.slice(0, 1);
            if (matches.length === 0) {
              const verifiedReply =
                langNow === 'english'
                  ? targetTime
                    ? `No alarm found for ${formatTime12h(targetTime)}.`
                    : 'You have no alarms scheduled right now.'
                  : targetTime
                    ? `${formatTime12h(targetTime)} ka koi alarm nahi mila.`
                    : 'Abhi koi alarm set nahi hai.';
              return {
                ...action,
                status: 'executed',
                params: {...p, verifiedReply},
                detail: 'No matching alarm',
              };
            }
            const ids = new Set(matches.map((m) => m.id));
            if (!turnOn) hardware.stopAlarmRingtone();
            setAlarms((prev) =>
              prev.map((a) =>
                ids.has(a.id)
                  ? {
                      ...a,
                      enabled: turnOn,
                      ringing: false,
                      lastTriggeredDate: turnOn ? undefined : a.lastTriggeredDate,
                    }
                  : a
              )
            );
            const verifiedReply =
              langNow === 'english'
                ? `${turnOn ? 'Enabled' : 'Turned off'} ${matches.length} alarm${matches.length > 1 ? 's' : ''}.`
                : `Ji bilkul, ${matches.length} alarm ${turnOn ? 'ON' : 'OFF'} kar ${matches.length > 1 ? 'diye hain' : 'diya hai'}.`;
            return {
              ...action,
              status: 'executed',
              params: {
                ...p,
                alarmId: matches.length === 1 ? matches[0].id : undefined,
                verifiedReply,
              },
              detail: `${matches.length} alarm${matches.length > 1 ? 's' : ''} ${turnOn ? 'ON' : 'OFF'}`,
            };
          }

          if (op === 'delete') {
            const matches = targetTime
              ? currentAlarms.filter((a) => a.time24 === targetTime)
              : applyAll
                ? currentAlarms
                : currentAlarms.slice(0, 1);
            if (matches.length === 0) {
              const verifiedReply =
                langNow === 'english'
                  ? targetTime
                    ? `No alarm found for ${formatTime12h(targetTime)}.`
                    : 'There are no alarms to delete.'
                  : targetTime
                    ? `${formatTime12h(targetTime)} ka koi alarm nahi mila.`
                    : 'Delete karne ke liye koi alarm mojood nahi hai.';
              return {
                ...action,
                status: 'executed',
                params: {...p, verifiedReply},
                detail: 'No matching alarm',
              };
            }
            const ids = new Set(matches.map((m) => m.id));
            if (matches.some((m) => m.ringing)) hardware.stopAlarmRingtone();
            setAlarms((prev) => prev.filter((a) => !ids.has(a.id)));
            const verifiedReply =
              langNow === 'english'
                ? `Deleted ${matches.length} alarm${matches.length > 1 ? 's' : ''}.`
                : `Ji bilkul, ${matches.length} alarm delete kar ${matches.length > 1 ? 'diye hain' : 'diya hai'}.`;
            return {
              ...action,
              status: 'executed',
              params: {...p, verifiedReply},
              detail: `Deleted ${matches.length} alarm${matches.length > 1 ? 's' : ''}`,
            };
          }

          // op === 'list'
          const activeList = currentAlarms.filter((a) => a.enabled);
          const summaryStr =
            currentAlarms.length === 0
              ? langNow === 'english'
                ? 'You have no alarms set right now.'
                : 'Abhi aapka koi alarm set nahi hai.'
              : langNow === 'english'
                ? `You have ${currentAlarms.length} alarm${currentAlarms.length > 1 ? 's' : ''}: ${currentAlarms
                    .slice(0, 4)
                    .map((a) => `${formatTime12h(a.time24)} ${a.label} (${a.enabled ? 'ON' : 'OFF'})`)
                    .join(', ')}.`
                : `Aapke ${currentAlarms.length} alarms set hain: ${currentAlarms
                    .slice(0, 4)
                    .map((a) => `${formatTime12h(a.time24)} ${a.label} (${a.enabled ? 'ON' : 'OFF'})`)
                    .join(', ')}.`;
          return {
            ...action,
            status: 'executed',
            params: {...p, verifiedReply: summaryStr},
            detail: `${activeList.length} active · ${currentAlarms.length} total`,
          };
        }
        case 'manage_task': {
          const op = String(p.operation || 'add');
          const title = String(p.title || '').trim();
          if (op === 'list') {
            const pending = tasksRef.current.filter((t) => !t.done);
            const listMsg =
              pending.length === 0
                ? language === 'english'
                  ? 'You have no pending tasks right now.'
                  : 'Aapka koi pending task nahi hai.'
                : language === 'english'
                  ? `You have ${pending.length} pending task${pending.length > 1 ? 's' : ''}: ${pending
                      .slice(0, 5)
                      .map((t) => t.title)
                      .join(', ')}.`
                  : `Aapke ${pending.length} pending tasks hain: ${pending
                      .slice(0, 5)
                      .map((t) => t.title)
                      .join(', ')}.`;
            return {
              ...action,
              status: 'executed',
              params: {...p, verifiedReply: listMsg},
              detail: `${pending.length} pending tasks`,
            };
          }
          if (op === 'clear') {
            setTasks([]);
            return {
              ...action,
              status: 'executed',
              params: {
                ...p,
                verifiedReply:
                  language === 'english'
                    ? 'Cleared all tasks from your list.'
                    : 'Ji bilkul, aapke sab tasks clear kar diye hain.',
              },
              detail: 'All tasks cleared',
            };
          }
          if (op === 'delete') {
            if (!title) {
              return {
                ...action,
                status: 'failed',
                params: {
                  ...p,
                  verifiedReply:
                    language === 'english'
                      ? 'Please tell me which task to delete.'
                      : 'Please bataiye konsa task delete karna hai.',
                },
                detail: 'Missing task title',
              };
            }
            const q = title.toLowerCase();
            const found = tasksRef.current.some(
              (t) =>
                t.title.toLowerCase().includes(q) ||
                q.includes(t.title.toLowerCase())
            );
            setTasks((prev) =>
              prev.filter(
                (t) =>
                  !(
                    t.title.toLowerCase().includes(q) ||
                    q.includes(t.title.toLowerCase())
                  )
              )
            );
            return {
              ...action,
              status: found ? 'executed' : 'failed',
              params: {
                ...p,
                verifiedReply: found
                  ? language === 'english'
                    ? `Deleted task "${title}".`
                    : `Ji bilkul, "${title}" task delete kar diya hai.`
                  : language === 'english'
                    ? `I could not find a task matching "${title}".`
                    : `"${title}" naam ka koi task nahi mila.`,
              },
              detail: found ? `Deleted: ${title}` : 'Task not found',
            };
          }
          if (!title) {
            return {
              ...action,
              status: 'failed',
              params: {
                ...p,
                verifiedReply:
                  language === 'english'
                    ? 'Please tell me the task title to save.'
                    : 'Please bataiye konsa task add ya complete karna hai.',
              },
              detail: 'Missing task title',
            };
          }
          if (op === 'complete') completeTaskByTitle(title);
          else addTask(title);
          return {
            ...action,
            status: 'executed',
            detail: `${op === 'complete' ? 'Completed' : 'Added'}: ${title}`,
          };
        }
        case 'save_note': {
          const op = String(p.operation || 'save');
          if (op === 'list') {
            const allNotes = notesRef.current;
            const noteListMsg =
              allNotes.length === 0
                ? language === 'english'
                  ? 'You have no saved notes yet.'
                  : 'Abhi koi saved note mojood nahi hai.'
                : language === 'english'
                  ? `You have ${allNotes.length} saved note${allNotes.length > 1 ? 's' : ''}. Latest: ${allNotes
                      .slice(0, 3)
                      .map((n) => n.content)
                      .join(' | ')}.`
                  : `Aapke ${allNotes.length} saved notes hain. Taza notes: ${allNotes
                      .slice(0, 3)
                      .map((n) => n.content)
                      .join(' | ')}.`;
            return {
              ...action,
              status: 'executed',
              params: {...p, verifiedReply: noteListMsg},
              detail: `${allNotes.length} notes`,
            };
          }
          if (op === 'clear') {
            setNotes([]);
            return {
              ...action,
              status: 'executed',
              params: {
                ...p,
                verifiedReply:
                  language === 'english'
                    ? 'Cleared all saved notes.'
                    : 'Ji bilkul, sab saved notes delete kar diye hain.',
              },
              detail: 'All notes cleared',
            };
          }
          if (op === 'delete_last') {
            if (notesRef.current.length === 0) {
              return {
                ...action,
                status: 'executed',
                params: {
                  ...p,
                  verifiedReply:
                    language === 'english'
                      ? 'There are no notes to delete.'
                      : 'Delete karne ke liye koi note mojood nahi hai.',
                },
                detail: 'No notes to delete',
              };
            }
            setNotes((prev) => prev.slice(1));
            return {
              ...action,
              status: 'executed',
              params: {
                ...p,
                verifiedReply:
                  language === 'english'
                    ? 'Deleted your most recent note.'
                    : 'Ji bilkul, aapka aakhri note delete kar diya hai.',
              },
              detail: 'Deleted latest note',
            };
          }
          const content = String(p.content || '').trim();
          if (!content) {
            return {
              ...action,
              status: 'failed',
              params: {
                ...p,
                verifiedReply:
                  language === 'english'
                    ? 'Please tell me what you want to write in the note.'
                    : 'Please bataiye note mein kya likhna hai.',
              },
              detail: 'Missing note content',
            };
          }
          addNote(content);
          return {...action, status: 'executed', detail: 'Note saved'};
        }
        case 'set_theme': {
          setDarkMode(String(p.mode || 'dark') !== 'light');
          return {...action, status: 'executed'};
        }
        case 'control_display': {
          const op = String(p.operation || 'reset_all') as DisplayOperation;
          const val = typeof p.value === 'number' ? p.value : undefined;
          const detail = handleDisplayControl(op, val);
          return {...action, status: 'executed', detail};
        }
        case 'translate_text':
        case 'show_calculation':
          return {...action, status: 'executed'};
        case 'sleep_assistant': {
          enterSleepModeRef.current(false);
          return {
            ...action,
            status: 'executed',
            detail: 'Sleep Mode active — wake-word detection ready',
          };
        }
        case 'device_system_control': {
          const op = String(p.operation || '');
          const section = String(p.section || 'general');
          const langNow = language;

          if (op === 'daily_briefing') {
            const verifiedReply = buildDailyBriefingReply({
              language: langNow,
              userName: profileRef.current.userName,
              batteryLevel: deviceStatusRef.current.batteryLevel,
              batteryCharging: deviceStatusRef.current.batteryCharging,
              alarms: alarmsRef.current,
              tasks: tasksRef.current,
              notes: notesRef.current,
            });
            return {
              ...action,
              status: 'executed',
              params: {...p, verifiedReply},
              detail: 'Personal Daily Briefing',
            };
          }

          if (op === 'owner_voice_lock') {
            const mode = String(p.mode || 'enable');
            const hasProfile = Boolean(ownerVoiceProfileRef.current);
            if (!hasProfile && mode !== 'disable') {
              setDrawerTab('tools');
              setDrawerOpen(true);
              const setupReply =
                langNow === 'english'
                  ? 'No owner voiceprint is enrolled yet. I opened Owner Voice Lock settings so you can record 3 quick voice samples.'
                  : 'Abhi owner voiceprint save nahi hai. Maine Owner Voice Lock khol diya hai — 3 chhote samples record kar lein.';
              return {
                ...action,
                status: 'ready',
                params: {...p, verifiedReply: setupReply},
                detail: 'Enroll 3 owner voice samples in Settings',
              };
            }
            if (mode === 'disable') {
              setOwnerVoiceLockEnabled(false);
              const offReply =
                langNow === 'english'
                  ? 'Owner Voice Lock is now turned off.'
                  : 'Owner Voice Lock off kar diya hai.';
              return {
                ...action,
                status: 'executed',
                params: {...p, verifiedReply: offReply},
                detail: 'Owner Voice Lock OFF',
              };
            }
            setOwnerVoiceLockEnabled(true);
            if (mode === 'strict') {
              setVoiceLockStrictness('strict');
            } else if (mode === 'balanced') {
              setVoiceLockStrictness('balanced');
            }
            const strictLabel = mode === 'balanced' ? 'Balanced (79%+)' : 'Strict (85%+)';
            const onReply =
              langNow === 'english'
                ? `Owner Voice Lock is active on ${strictLabel} security. Only your voice will activate Jarvis.`
                : `Owner Voice Lock ${strictLabel} security par ON kar diya hai. Ab sirf aapki awaz se Jarvis active hoga.`;
            return {
              ...action,
              status: 'executed',
              params: {...p, verifiedReply: onReply},
              detail: `Owner Voice Lock ON · ${strictLabel}`,
            };
          }

          if (op === 'set_personality') {
            const nextPers = p.personality;
            const nextStyle = p.responseStyle;
            if (isValidPersonality(nextPers)) {
              setPersonality(nextPers);
            }
            if (isValidResponseStyle(nextStyle)) {
              setResponseStyle(nextStyle);
            }
            const lbl = String(p.label || 'AI Mode');
            return {
              ...action,
              status: 'executed',
              detail: `${lbl} active`,
            };
          }

          if (op === 'run_smart_automation') {
            const briefing = buildDailyBriefingReply({
              language: langNow,
              userName: profileRef.current.userName,
              batteryLevel: deviceStatusRef.current.batteryLevel,
              batteryCharging: deviceStatusRef.current.batteryCharging,
              alarms: alarmsRef.current,
              tasks: tasksRef.current,
              notes: notesRef.current,
            });
            const upcomingEvs = getUpcomingEventsAndBirthdays(
              calendarEventsRef.current,
              new Date(),
              7
            );
            const evPart =
              upcomingEvs.length > 0
                ? langNow === 'english'
                  ? ` Upcoming events: ${upcomingEvs
                      .slice(0, 3)
                      .map((e) => `${e.title} (${e.daysUntil === 0 ? 'today' : `in ${e.daysUntil}d`})`)
                      .join(', ')}.`
                  : ` Aane wale events: ${upcomingEvs
                      .slice(0, 3)
                      .map((e) => `${e.title} (${e.daysUntil === 0 ? 'aaj' : `${e.daysUntil} din baad`})`)
                      .join(', ')}.`
                : '';
            let weatherPart = '';
            if (typeof navigator === 'undefined' || navigator.onLine !== false) {
              try {
                const wRes = await fetch('/api/weather?days=1');
                const wData = (await wRes.json().catch(() => ({}))) as {
                  weather?: WeatherPayload;
                };
                if (wRes.ok && wData.weather) {
                  weatherPart =
                    langNow === 'english'
                      ? ` Weather in ${wData.weather.locationName}: ${Math.round(wData.weather.current.tempC)}°C, ${wData.weather.current.condition}.`
                      : ` ${wData.weather.locationName} ka mausam ${Math.round(wData.weather.current.tempC)} degree aur ${wData.weather.current.condition} hai.`;
                }
              } catch {
                // Skip weather cleanly on slow/offline net
              }
            }
            return {
              ...action,
              status: 'executed',
              params: {...p, verifiedReply: `${briefing}${weatherPart}${evPart}`},
              detail: 'Morning Routine completed',
            };
          }

          if (op === 'shopping_list') {
            const subOp = String(p.subOp || 'list');
            if (subOp === 'clear') {
              setShoppingList([]);
              return {
                ...action,
                status: 'executed',
                params: {
                  ...p,
                  verifiedReply:
                    langNow === 'english'
                      ? 'Your shopping list has been cleared.'
                      : 'Aapki shopping list clear kar di gayi hai.',
                },
                detail: 'Shopping list cleared',
              };
            }
            if (subOp === 'add') {
              const item = String(p.item || '').trim();
              if (item) {
                setShoppingList((prev) => [
                  {
                    id: `shop-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
                    name: item,
                    checked: false,
                    createdAt: nowTimeLabel(),
                  },
                  ...prev,
                ]);
              }
              return {
                ...action,
                status: 'executed',
                detail: `Added "${item}" to shopping list`,
              };
            }
            const activeItems = shoppingListRef.current.filter((i) => !i.checked);
            const listReply =
              activeItems.length === 0
                ? langNow === 'english'
                  ? 'Your shopping list is currently empty.'
                  : 'Aapki shopping list abhi khali hai.'
                : langNow === 'english'
                  ? `Shopping list (${activeItems.length}): ${activeItems.map((i) => i.name).join(', ')}.`
                  : `Aapki shopping list mein ${activeItems.length} cheezein hain: ${activeItems.map((i) => i.name).join(', ')}.`;
            return {
              ...action,
              status: 'executed',
              params: {...p, verifiedReply: listReply},
              detail: `${activeItems.length} items pending`,
            };
          }

          if (op === 'wellness_log') {
            const kind = String(p.kind || 'status');
            const amount = Number(p.amount || 1);
            const todayIso = getLocalDateIso();
            if (kind === 'water') {
              const next = logWaterGlasses(wellnessRef.current, amount, todayIso);
              setWellness(next);
              const reply =
                langNow === 'english'
                  ? `Logged ${amount} glass${amount > 1 ? 'es' : ''} of water. Today's total: ${next.waterGlassesToday} of ${next.waterGoalGlasses} glasses.`
                  : `Ji bilkul, ${amount} glass pani log ho gaya. Aaj ka total: ${next.waterGlassesToday}/${next.waterGoalGlasses} glasses.`;
              return {
                ...action,
                status: 'executed',
                params: {...p, verifiedReply: reply},
                detail: `Water: ${next.waterGlassesToday}/${next.waterGoalGlasses} glasses`,
              };
            }
            if (kind === 'steps') {
              const next = logSteps(wellnessRef.current, amount, todayIso);
              setWellness(next);
              const reply =
                langNow === 'english'
                  ? `Added ${amount} steps. Today's total: ${next.stepsToday.toLocaleString()} of ${next.stepsGoal.toLocaleString()} steps.`
                  : `Ji bilkul, ${amount} steps add ho gaye. Aaj ka total: ${next.stepsToday.toLocaleString()} / ${next.stepsGoal.toLocaleString()} steps.`;
              return {
                ...action,
                status: 'executed',
                params: {...p, verifiedReply: reply},
                detail: `Steps: ${next.stepsToday.toLocaleString()}`,
              };
            }
            const cur = wellnessRef.current;
            const wToday = cur.waterDateIso === todayIso ? cur.waterGlassesToday : 0;
            const sToday = cur.waterDateIso === todayIso ? cur.stepsToday : 0;
            const statusReply =
              langNow === 'english'
                ? `Today's wellness status: ${wToday}/${cur.waterGoalGlasses} glasses of water and ${sToday.toLocaleString()}/${cur.stepsGoal.toLocaleString()} walking steps.`
                : `Aaj ka wellness status: ${wToday}/${cur.waterGoalGlasses} glass pani aur ${sToday.toLocaleString()}/${cur.stepsGoal.toLocaleString()} walking steps.`;
            return {
              ...action,
              status: 'executed',
              params: {...p, verifiedReply: statusReply},
              detail: `Water ${wToday}/${cur.waterGoalGlasses} · Steps ${sToday}`,
            };
          }

          if (op === 'calendar_event') {
            const subOp = String(p.subOp || 'list');
            if (subOp === 'add') {
              const title = String(p.title || 'Event').trim();
              const dateIso =
                typeof p.dateIso === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(p.dateIso)
                  ? p.dateIso
                  : getLocalDateIso();
              const category = (
                ['appointment', 'meeting', 'birthday', 'important'].includes(
                  String(p.category || '')
                )
                  ? String(p.category)
                  : 'appointment'
              ) as CalendarEventItem['category'];
              setCalendarEvents((prev) => [
                {
                  id: `cal-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
                  title,
                  dateIso,
                  category,
                },
                ...prev,
              ]);
              return {
                ...action,
                status: 'executed',
                detail: `Saved ${category}: ${title} (${dateIso})`,
              };
            }
            const up = getUpcomingEventsAndBirthdays(
              calendarEventsRef.current,
              new Date(),
              30
            );
            const calReply =
              up.length === 0
                ? langNow === 'english'
                  ? 'You have no upcoming calendar events or birthdays in the next 30 days.'
                  : 'Agle 30 dino mein koi calendar event ya birthday save nahi hai.'
                : langNow === 'english'
                  ? `Upcoming events: ${up
                      .slice(0, 5)
                      .map((e) => `${e.title} (${e.daysUntil === 0 ? 'Today' : `in ${e.daysUntil}d`})`)
                      .join(', ')}.`
                  : `Aane wale events: ${up
                      .slice(0, 5)
                      .map((e) => `${e.title} (${e.daysUntil === 0 ? 'Aaj' : `${e.daysUntil} din baad`})`)
                      .join(', ')}.`;
            return {
              ...action,
              status: 'executed',
              params: {...p, verifiedReply: calReply},
              detail: `${up.length} upcoming events`,
            };
          }

          if (op === 'currency_convert') {
            const amount = Number(p.amount || 1);
            const from = String(p.from || 'USD').toUpperCase();
            const to = String(p.to || 'PKR').toUpperCase();
            if (typeof navigator !== 'undefined' && navigator.onLine === false) {
              return {
                ...action,
                status: 'failed',
                params: {
                  ...p,
                  verifiedReply:
                    langNow === 'english'
                      ? 'Live currency conversion requires an internet connection.'
                      : 'Live currency conversion ke liye internet connection zaroori hai.',
                },
                detail: 'Offline',
              };
            }
            try {
              const resp = await fetch(
                `/api/currency?amount=${encodeURIComponent(String(amount))}&from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`
              );
              const data = (await resp.json().catch(() => ({}))) as {
                converted?: number;
                rate?: number;
                error?: string;
              };
              if (!resp.ok || typeof data.converted !== 'number') {
                throw new Error(data.error || 'Exchange rate lookup failed.');
              }
              const formatted = data.converted.toLocaleString();
              const verifiedReply =
                langNow === 'english'
                  ? `${amount} ${from} is approximately ${formatted} ${to} at the live rate of 1 ${from} = ${data.rate} ${to}.`
                  : `Live rate ke mutabiq ${amount} ${from} taqreeban ${formatted} ${to} bante hain (1 ${from} = ${data.rate} ${to}).`;
              setSearchHistory((prev) => [
                {
                  id: `sh-${Date.now()}`,
                  query: `${amount} ${from} to ${to}`,
                  kind: 'currency',
                  summary: `${formatted} ${to}`,
                  at: Date.now(),
                },
                ...prev.slice(0, 59),
              ]);
              return {
                ...action,
                status: 'executed',
                params: {...p, verifiedReply},
                detail: `${amount} ${from} = ${formatted} ${to}`,
              };
            } catch {
              return {
                ...action,
                status: 'failed',
                params: {
                  ...p,
                  verifiedReply:
                    langNow === 'english'
                      ? 'Could not fetch live exchange rates right now.'
                      : 'Live exchange rate abhi fetch nahi ho saka. Dobara try karein.',
                },
                detail: 'Rate fetch error',
              };
            }
          }

          if (op === 'wiki_lookup') {
            const query = String(p.query || '').trim();
            if (typeof navigator !== 'undefined' && navigator.onLine === false) {
              return {
                ...action,
                status: 'failed',
                params: {
                  ...p,
                  verifiedReply:
                    langNow === 'english'
                      ? 'Wikipedia research requires an internet connection.'
                      : 'Wikipedia research ke liye internet zaroori hai.',
                },
                detail: 'Offline',
              };
            }
            try {
              const resp = await fetch(`/api/wiki?q=${encodeURIComponent(query)}`);
              const data = (await resp.json().catch(() => ({}))) as {
                found?: boolean;
                title?: string;
                extract?: string;
                url?: string;
              };
              if (!resp.ok || !data.found || !data.extract) {
                return {
                  ...action,
                  status: 'failed',
                  params: {
                    ...p,
                    verifiedReply:
                      langNow === 'english'
                        ? `I could not find a Wikipedia article for "${query}".`
                        : `"${query}" par Wikipedia article nahi mila.`,
                  },
                  detail: 'Not found',
                };
              }
              if (data.url) {
                setLatestSources([
                  {title: `Wikipedia · ${data.title || query}`, url: data.url},
                ]);
              }
              setSearchHistory((prev) => [
                {
                  id: `sh-${Date.now()}`,
                  query,
                  kind: 'wiki',
                  summary: data.extract?.slice(0, 120),
                  at: Date.now(),
                },
                ...prev.slice(0, 59),
              ]);
              return {
                ...action,
                status: 'executed',
                launchUrl: data.url,
                params: {
                  ...p,
                  verifiedReply: `${data.title}: ${data.extract}`,
                },
                detail: `Wikipedia: ${data.title}`,
              };
            } catch {
              return {
                ...action,
                status: 'failed',
                params: {
                  ...p,
                  verifiedReply: 'Wikipedia se abhi rabta nahi ho saka.',
                },
                detail: 'Wiki error',
              };
            }
          }

          if (op === 'device_info') {
            let storageSummary = 'Available';
            try {
              if (navigator.storage?.estimate) {
                const est = await navigator.storage.estimate();
                const usedMb = est.usage ? (est.usage / (1024 * 1024)).toFixed(1) : '0.0';
                const quotaMb = est.quota ? Math.round(est.quota / (1024 * 1024)) : null;
                storageSummary = `${usedMb} MB used${quotaMb ? ` of ${quotaMb} MB` : ''}`;
              }
            } catch {
              // Ignore
            }
            const navExt = navigator as Navigator & {deviceMemory?: number};
            const ramStr = navExt.deviceMemory ? `${navExt.deviceMemory} GB RAM` : 'RAM info restricted';
            const cores = navigator.hardwareConcurrency || 0;
            const batRaw = deviceStatusRef.current.batteryLevel;
            const batStr =
              batRaw !== null
                ? `${batRaw <= 1 ? Math.round(batRaw * 100) : Math.round(batRaw)}%`
                : 'N/A';
            const verifiedReply =
              langNow === 'english'
                ? `Device info: Storage ${storageSummary}, ${ramStr}${cores ? `, ${cores} CPU cores` : ''}, Battery ${batStr}, Network ${navigator.onLine !== false ? 'Online' : 'Offline'}.`
                : `Device info: Storage ${storageSummary}, ${ramStr}${cores ? `, ${cores} CPU cores` : ''}, Battery ${batStr}, Network ${navigator.onLine !== false ? 'Online' : 'Offline'}.`;
            return {
              ...action,
              status: 'executed',
              params: {...p, verifiedReply},
              detail: `${storageSummary} · ${ramStr}`,
            };
          }

          if (op === 'clipboard') {
            const mode = String(p.mode || 'copy_last');
            if (mode === 'read') {
              try {
                const text = await navigator.clipboard.readText();
                const verifiedReply = text.trim()
                  ? langNow === 'english'
                    ? `Your clipboard contains: "${text.slice(0, 220)}"`
                    : `Clipboard mein yeh text hai: "${text.slice(0, 220)}"`
                  : langNow === 'english'
                    ? 'Your clipboard is empty.'
                    : 'Clipboard khali hai.';
                return {
                  ...action,
                  status: 'executed',
                  params: {...p, verifiedReply},
                  detail: 'Clipboard read',
                };
              } catch {
                return {
                  ...action,
                  status: 'unsupported',
                  params: {
                    ...p,
                    verifiedReply:
                      langNow === 'english'
                        ? 'Clipboard read permission was denied by the browser.'
                        : 'Browser ne clipboard read karne ki permission nahi di.',
                  },
                  detail: 'Clipboard permission required',
                };
              }
            }
            const toCopy = latestReplyRef.current.trim();
            if (!toCopy) {
              return {
                ...action,
                status: 'executed',
                params: {...p, verifiedReply: 'Copy karne ke liye koi recent reply nahi hai.'},
                detail: 'Nothing to copy',
              };
            }
            try {
              await navigator.clipboard.writeText(toCopy);
              return {
                ...action,
                status: 'executed',
                params: {
                  ...p,
                  verifiedReply:
                    langNow === 'english'
                      ? 'Copied my last reply to your clipboard.'
                      : 'Aakhri jawab clipboard par copy kar diya hai.',
                },
                detail: 'Copied to clipboard',
              };
            } catch {
              return {
                ...action,
                status: 'failed',
                params: {...p, verifiedReply: 'Clipboard copy permission unavailable.'},
                detail: 'Clipboard blocked',
              };
            }
          }

          if (op === 'share_content') {
            const textToShare = latestReplyRef.current.trim() || 'J.A.R.V.I.S. AI Assistant';
            if (typeof navigator !== 'undefined' && navigator.share) {
              try {
                await navigator.share({title: 'J.A.R.V.I.S.', text: textToShare});
                return {
                  ...action,
                  status: 'executed',
                  params: {
                    ...p,
                    verifiedReply:
                      langNow === 'english' ? 'Shared successfully.' : 'Successfully share kar diya hai.',
                  },
                  detail: 'Shared via native sheet',
                };
              } catch {
                // Cancelled or unavailable
              }
            }
            try {
              await navigator.clipboard.writeText(textToShare);
              return {
                ...action,
                status: 'executed',
                params: {
                  ...p,
                  verifiedReply:
                    langNow === 'english'
                      ? 'Native share sheet is unavailable here, so I copied the text to your clipboard.'
                      : 'Is browser mein share sheet nahi hai, isliye text clipboard par copy kar diya hai.',
                },
                detail: 'Copied for sharing',
              };
            } catch {
              return {
                ...action,
                status: 'unsupported',
                params: {...p, verifiedReply: 'Share sheet unavailable in this browser.'},
                detail: 'Share unavailable',
              };
            }
          }

          if (op === 'get_location') {
            if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
              return {
                ...action,
                status: 'unsupported',
                params: {...p, verifiedReply: 'Location service is unavailable on this browser.'},
                detail: 'Geolocation unavailable',
              };
            }
            try {
              const pos = await new Promise<GeolocationPosition>((resolve, reject) => {
                navigator.geolocation.getCurrentPosition(resolve, reject, {
                  enableHighAccuracy: false,
                  timeout: 5000,
                  maximumAge: 60000,
                });
              });
              const lat = pos.coords.latitude.toFixed(4);
              const lon = pos.coords.longitude.toFixed(4);
              const mapsUrl = `https://www.google.com/maps?q=${lat},${lon}`;
              const verifiedReply =
                langNow === 'english'
                  ? `Your current GPS coordinates are ${lat}, ${lon}.`
                  : `Aapki current GPS location ${lat}, ${lon} hai.`;
              return {
                ...action,
                status: 'executed',
                launchUrl: mapsUrl,
                params: {...p, verifiedReply},
                detail: `GPS ${lat}, ${lon}`,
              };
            } catch {
              return {
                ...action,
                status: 'failed',
                params: {
                  ...p,
                  verifiedReply:
                    langNow === 'english'
                      ? 'Location permission was denied or GPS timed out.'
                      : 'Location permission allow nahi hui ya GPS signal nahi mila.',
                },
                detail: 'Location permission denied',
              };
            }
          }

          if (op === 'summarize_chat') {
            const recent = messagesRef.current.slice(-14);
            if (recent.length === 0) {
              return {
                ...action,
                status: 'executed',
                params: {
                  ...p,
                  verifiedReply:
                    langNow === 'english'
                      ? 'There are no conversation messages to summarize yet.'
                      : 'Abhi summarize karne ke liye koi conversation history nahi hai.',
                },
                detail: 'No messages yet',
              };
            }
            const transcript = recent
              .map((m) => `${m.role === 'user' ? 'User' : 'Jarvis'}: ${m.text}`)
              .join('\n');
            if (typeof navigator !== 'undefined' && navigator.onLine !== false) {
              try {
                const resp = await fetch('/api/productivity', {
                  method: 'POST',
                  headers: {'Content-Type': 'application/json'},
                  body: JSON.stringify({
                    mode: 'summarize',
                    text: transcript,
                    language: langNow,
                  }),
                });
                const data = (await resp.json().catch(() => ({}))) as {
                  output?: string;
                  result?: string;
                };
                const summaryOut = data.output || data.result;
                if (resp.ok && summaryOut) {
                  return {
                    ...action,
                    status: 'executed',
                    params: {...p, verifiedReply: summaryOut},
                    detail: `Summarized ${recent.length} messages`,
                  };
                }
              } catch {
                // Fall back to local summary
              }
            }
            const localSummary = `Recent topics (${recent.length} messages): ${recent
              .filter((m) => m.role === 'user')
              .slice(-4)
              .map((m) => m.text.slice(0, 45))
              .join(' · ')}.`;
            return {
              ...action,
              status: 'executed',
              params: {...p, verifiedReply: localSummary},
              detail: 'Offline chat summary',
            };
          }

          if (op === 'open_diagnostics') {
            setDrawerTab('system');
            setDrawerOpen(true);
            return {
              ...action,
              status: 'executed',
              detail: 'Opened System Diagnostics & Security',
            };
          }

          if (op === 'quiet_hours') {
            const enabled = Boolean(p.enabled);
            setQuietHours((prev) => ({...prev, enabled}));
            return {
              ...action,
              status: 'executed',
              detail: `Quiet Hours ${enabled ? 'ON' : 'OFF'}`,
            };
          }

          if (op === 'lock_app') {
            if (pinLockRecordRef.current) {
              setIsPinLocked(true);
              setDrawerOpen(false);
              return {
                ...action,
                status: 'executed',
                params: {...p, verifiedReply: 'App locked with your PIN.'},
                detail: 'App locked',
              };
            }
            setDrawerTab('system');
            setDrawerOpen(true);
            return {
              ...action,
              status: 'ready',
              params: {
                ...p,
                verifiedReply:
                  langNow === 'english'
                    ? 'No App PIN is set yet. I opened System Security so you can create a 4 to 8 digit PIN.'
                    : 'Abhi App PIN set nahi hai. Maine System Security khol diya hai, wahan 4 se 8 digit ka PIN set karein.',
              },
              detail: 'Set PIN in System → Security',
            };
          }

          if (op === 'check_connectivity') {
            const health = await refreshApiHealth();
            const isConnOnline = health.status !== 'offline';
            const verifiedReply = !isConnOnline
              ? langNow === 'english'
                ? 'You are currently offline. Local offline commands like flashlight, timers, alarms, calculations, and date/time are available.'
                : langNow === 'urdu'
                  ? 'انٹرنیٹ آف لائن ہے۔ فلیش لائٹ، ٹائمر، الارم، حساب اور وقت جیسے آف لائن کمانڈز کام کر رہے ہیں۔'
                  : langNow === 'hindi'
                    ? 'अभी इंटरनेट ऑफलाइन है। फ्लैशलाइट, टाइमर, अलार्म, गणना और समय जैसे ऑफलाइन कमांड काम कर रहे हैं।'
                    : langNow === 'punjabi'
                      ? 'Internet offline ae. Flashlight, timer, alarm, hisaab te time offline chal rahe ne.'
                      : 'Abhi internet offline hai. Flashlight, timer, alarm, calculation aur time offline kaam kar rahe hain.'
              : health.status === 'connected'
                ? langNow === 'english'
                  ? `Internet is online and the Jarvis AI API is connected (${health.latencyMs ?? 0}ms response).`
                  : langNow === 'urdu'
                    ? `انٹرنیٹ آن لائن ہے اور جاروس اے آئی اے پی آئی منسلک ہے (${health.latencyMs ?? 0} ملی سیکنڈ)۔`
                    : langNow === 'hindi'
                      ? `इंटरनेट ऑनलाइन है और जार्विस AI API कनेक्टेड है (${health.latencyMs ?? 0}ms)।`
                      : langNow === 'punjabi'
                        ? `Internet online ae te Jarvis AI API connected ae (${health.latencyMs ?? 0}ms).`
                        : `Internet online hai aur Jarvis AI API connected hai (${health.latencyMs ?? 0}ms).`
                : langNow === 'english'
                  ? 'Internet is online, but the AI API could not be verified right now. Local device commands remain active.'
                  : 'Internet online hai, lekin AI API abhi verify nahi ho saki. Local commands kaam kar rahe hain.';

            return {
              ...action,
              status: 'executed',
              params: {...p, verifiedReply},
              detail: !isConnOnline
                ? 'Offline · Local offline controls ready'
                : health.status === 'connected'
                  ? `Online · AI API Connected (${health.latencyMs ?? 0}ms)`
                  : `Online · AI API status: ${health.status}`,
            };
          }

          // Check native Android WebView bridge (provided by /android-wrapper/JarvisDeviceBridge.kt)
          type NativeBridge = {
            setSilentMode?: () => string;
            setRingMode?: () => string;
            setVibrateMode?: () => string;
            openSystemSettings?: (sec: string) => string;
            readRecentNotifications?: () => string;
            takeScreenshot?: () => string;
          };
          const nativeBridge = (
            window as unknown as {JarvisAndroidBridge?: NativeBridge}
          ).JarvisAndroidBridge;

          const callNative = (fn?: () => string) => {
            if (!fn) return null;
            try {
              const raw = fn();
              return JSON.parse(raw) as {
                ok?: boolean;
                message?: string;
                error?: string;
              };
            } catch {
              return {ok: false, error: 'Native Android bridge call failed.'};
            }
          };

          let nativeRes: {ok?: boolean; message?: string; error?: string} | null =
            null;
          if (nativeBridge) {
            if (op === 'silent_mode') nativeRes = callNative(nativeBridge.setSilentMode);
            else if (op === 'ring_mode') nativeRes = callNative(nativeBridge.setRingMode);
            else if (op === 'vibrate_mode') nativeRes = callNative(nativeBridge.setVibrateMode);
            else if (op === 'open_settings')
              nativeRes = callNative(() => nativeBridge.openSystemSettings?.(section) || '{}');
            else if (op === 'read_notifications')
              nativeRes = callNative(nativeBridge.readRecentNotifications);
            else if (op === 'take_screenshot')
              nativeRes = callNative(nativeBridge.takeScreenshot);
          }

          if (nativeRes) {
            if (nativeRes.ok) {
              return {
                ...action,
                status: 'executed',
                params: {...p, verifiedReply: nativeRes.message || 'Done.'},
                detail: nativeRes.message || 'Verified on Android',
              };
            }
            return {
              ...action,
              status: 'failed',
              params: {
                ...p,
                verifiedReply:
                  nativeRes.error ||
                  'Android denied this system permission. Please grant it in App Settings.',
              },
              detail: nativeRes.error || 'Android permission required',
            };
          }

          // Check optional MacroDroid webhook for supported OS triggers
          const bridgeMap: Partial<
            Record<string, 'silent' | 'ring' | 'settings' | 'screenshot'>
          > = {
            silent_mode: 'silent',
            ring_mode: 'ring',
            open_settings: 'settings',
            take_screenshot: 'screenshot',
          };
          const bridgeAction = bridgeMap[op];
          if (bridgeAction && bridgeWebhookRef.current.trim()) {
            const bridgeRes = await triggerZeroTapBridge({
              action: bridgeAction,
              message: section,
            });
            if (bridgeRes.ok) {
              const okReply =
                langNow === 'english'
                  ? `Sent verified ${op.replace('_', ' ')} command to your Android MacroDroid bridge.`
                  : `Verified ${op.replace('_', ' ')} command aapke Android MacroDroid bridge par bhej di gayi hai.`;
              return {
                ...action,
                status: 'executed',
                params: {...p, verifiedReply: okReply},
                detail: 'Executed via Android MacroDroid Bridge',
              };
            }
          }

          // Honest unsupported report — NEVER pretend an OS-restricted browser action succeeded!
          const actionNames: Record<string, {en: string; ur: string; hi: string; rom: string}> = {
            silent_mode: {
              en: 'putting the phone on Silent / Do Not Disturb',
              ur: 'فون کو سائلنٹ موڈ پر لگانا',
              hi: 'फ़ोन को साइलेंट मोड पर करना',
              rom: 'phone ko silent mode par lagana',
            },
            ring_mode: {
              en: 'switching the phone to Ring mode',
              ur: 'فون کو رنگ موڈ پر لگانا',
              hi: 'फ़ोन को रिंग मोड पर करना',
              rom: 'phone ko normal ring mode par lagana',
            },
            vibrate_mode: {
              en: 'switching the phone to Vibrate mode',
              ur: 'فون کو وائبریٹ موڈ پر لگانا',
              hi: 'फ़ोन को वाइब्रेट मोड पर करना',
              rom: 'phone ko vibrate mode par lagana',
            },
            open_settings: {
              en: `opening Android ${section !== 'general' ? `${section} ` : ''}Settings`,
              ur: 'اینڈرائیڈ سیٹنگز کھولنا',
              hi: 'एंड्रॉइड सेटिंग्स खोलना',
              rom: `Android ${section !== 'general' ? `${section} ` : ''}Settings kholna`,
            },
            read_notifications: {
              en: 'reading phone notifications (requires explicit Notification Access)',
              ur: 'نوٹیفکیشنز پڑھنا (اس کے لیے Notification Access اجازت ضروری ہے)',
              hi: 'नोटिफिकेशन पढ़ना (इसके लिए Notification Access अनुमति आवश्यक है)',
              rom: 'phone notifications parhna (is ke liye Android Notification Access permission chahiye)',
            },
            take_screenshot: {
              en: 'taking a system screenshot',
              ur: 'اسکرین شاٹ لینا',
              hi: 'स्क्रीनशॉट लेना',
              rom: 'system screenshot lena',
            },
          };
          const desc = actionNames[op] || {
            en: 'that Android system control',
            ur: 'یہ سسٹم کنٹرول',
            hi: 'यह सिस्टम कंट्रोल',
            rom: 'yeh Android system control',
          };

          const honestReply =
            langNow === 'english'
              ? `I couldn't complete ${desc.en} in the web browser because Android blocks websites from changing system settings. Install the included Jarvis Android APK wrapper (or connect MacroDroid in Off-Screen Hub) to enable real Android control.`
              : langNow === 'urdu'
                ? `ویب براؤزر میں ${desc.ur} ممکن نہیں ہے کیونکہ اینڈرائیڈ سیکیورٹی براؤزر کو سسٹم سیٹنگز بدلنے کی اجازت نہیں دیتی۔ اصل کنٹرول کے لیے شامل Jarvis Android APK یا Off-Screen ٹیب میں MacroDroid Bridge استعمال کریں۔`
                : langNow === 'hindi'
                  ? `वेब ब्राउज़र में ${desc.hi} संभव नहीं है क्योंकि एंड्रॉइड वेबसाइट को सिस्टम सेटिंग्स बदलने नहीं देता। असली कंट्रोल के लिए Jarvis Android APK या Off-Screen टैब में MacroDroid Bridge सेटअप करें।`
                  : langNow === 'punjabi'
                    ? `Browser vich ${desc.rom} nahi ho sakda kyunki Android security is di ijazat nahi dindi. Asli control layi Jarvis Android APK ya Off-Screen tab vich MacroDroid Bridge lagao.`
                    : `Web browser mein ${desc.rom} nahi ho sakta kyunki Android security browser ko system settings change karne ki ijazat nahi deti. Asli Android control ke liye included Jarvis Android APK install karein ya Off-Screen tab mein MacroDroid Bridge connect karein.`;

          return {
            ...action,
            status: 'unsupported',
            params: {...p, verifiedReply: honestReply},
            detail:
              'Blocked by browser sandbox — requires Jarvis Android APK or MacroDroid Bridge',
          };
        }
        case 'vibrate_phone': {
          hardware.vibrate(
            String(p.pattern || 'short') as 'short' | 'double' | 'sos'
          );
          return {...action, status: 'executed'};
        }
        case 'run_routine': {
          const rId = String(p.routineId || '');
          const rName = String(p.routineName || '').toLowerCase();
          const match = routinesRef.current.find(
            (r) =>
              r.id === rId ||
              r.name.toLowerCase() === rName ||
              r.triggerPhrase.toLowerCase() === rName
          );
          if (match) {
            for (const sub of match.actions) {
              await executeSingleAction(sub);
            }
          }
          return {...action, status: match ? 'executed' : 'failed'};
        }
        case 'get_time_info': {
          const focus = (String(p.focus || 'full') as TimeQueryFocus);
          const reqCity = typeof p.city === 'string' ? p.city.trim() : '';
          let tzId = typeof p.timeZone === 'string' ? p.timeZone : undefined;
          let tzName: string | undefined;
          let resolvedCity = reqCity || undefined;

          if (
            reqCity &&
            (!tzId || p.needsTimezoneLookup === true) &&
            typeof navigator !== 'undefined' &&
            navigator.onLine !== false
          ) {
            try {
              const res = await fetch(
                `/api/timezone?city=${encodeURIComponent(reqCity)}`
              );
              const data = (await res.json().catch(() => ({}))) as Record<
                string,
                unknown
              >;
              if (res.status === 429 || data.quotaExceeded === true) {
                window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
              }
              if (res.ok && typeof data.timeZoneId === 'string') {
                tzId = data.timeZoneId;
                tzName =
                  typeof data.timeZoneName === 'string'
                    ? data.timeZoneName
                    : undefined;
                if (typeof data.city === 'string' && data.city) {
                  resolvedCity = data.city;
                }
              }
            } catch {
              // Keep local snapshot fallback gracefully
            }
          }

          const snap = buildTimeSnapshot(
            new Date(),
            resolvedCity,
            tzId,
            tzName
          );
          const verifiedReply = formatTimeSpokenReply(
            snap,
            {
              focus,
              city: resolvedCity,
              timeZone: snap.timeZone,
              dayOffset:
                typeof p.dayOffset === 'number' ? p.dayOffset : undefined,
            },
            language,
            profileRef.current.userName
          );
          return {
            ...action,
            status: 'executed',
            params: {...p, timeData: snap, verifiedReply},
            detail: `${snap.time12} · ${snap.utcOffset}`,
          };
        }
        case 'get_weather_info': {
          const reqCity = typeof p.city === 'string' ? p.city.trim() : '';
          const focus = (String(p.focus || 'current') as WeatherFocus);
          const days = typeof p.days === 'number' ? p.days : 5;

          if (typeof navigator !== 'undefined' && navigator.onLine === false) {
            const offlineMsg =
              language === 'english'
                ? 'Live weather needs an internet connection. Please reconnect and try again.'
                : 'Live mausam ki malumat ke liye internet connection zaroori hai. Internet on kar ke dobara poochein.';
            return {
              ...action,
              status: 'failed',
              params: {...p, verifiedReply: offlineMsg},
              detail: 'Offline — internet required for live weather',
            };
          }

          let lat: number | null = null;
          let lon: number | null = null;
          if (
            !reqCity &&
            typeof navigator !== 'undefined' &&
            'geolocation' in navigator
          ) {
            try {
              const pos = await new Promise<GeolocationPosition>(
                (resolve, reject) => {
                  navigator.geolocation.getCurrentPosition(resolve, reject, {
                    enableHighAccuracy: false,
                    timeout: 2200,
                    maximumAge: 5 * 60 * 1000,
                  });
                }
              );
              lat = pos.coords.latitude;
              lon = pos.coords.longitude;
            } catch {
              // Geolocation declined or unavailable — server resolves clean default location
            }
          }

          try {
            const qs = new URLSearchParams();
            if (reqCity) qs.set('city', reqCity);
            if (lat !== null && lon !== null) {
              qs.set('lat', String(lat));
              qs.set('lon', String(lon));
            }
            qs.set('days', String(days));

            const res = await fetch(`/api/weather?${qs.toString()}`);
            const data = (await res.json().catch(() => ({}))) as {
              weather?: WeatherPayload;
              error?: string;
              quotaExceeded?: boolean;
            };
            if (res.status === 429 || data.quotaExceeded === true) {
              window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
            }
            if (!res.ok || !data.weather) {
              const errMsg =
                language === 'english'
                  ? data.error || 'Could not fetch live weather right now.'
                  : `${reqCity || 'is shehar'} ka live mausam abhi fetch nahi ho saka. Barah-e-karam dobara try karein.`;
              return {
                ...action,
                status: 'failed',
                params: {...p, verifiedReply: errMsg},
                detail: data.error || 'Weather lookup failed',
              };
            }

            const verifiedReply = formatWeatherSpokenReply(
              data.weather,
              focus,
              language,
              profileRef.current.userName
            );
            return {
              ...action,
              status: 'executed',
              params: {...p, weatherData: data.weather, verifiedReply},
              detail: `${data.weather.locationName} · ${Math.round(data.weather.current.tempC)}°C · ${data.weather.current.condition}`,
            };
          } catch {
            const errMsg =
              language === 'english'
                ? 'Could not reach the live weather service right now.'
                : 'Live weather service abhi connect nahi ho saki. Dobara try karein.';
            return {
              ...action,
              status: 'failed',
              params: {...p, verifiedReply: errMsg},
              detail: 'Weather network error',
            };
          }
        }
        case 'navigate_app_section': {
          const section = String(p.section || 'home').toLowerCase();
          if (section === 'install') {
            window.dispatchEvent(new CustomEvent('jarvis-open-install-guide'));
            return {
              ...action,
              status: 'executed',
              detail: 'Download / Install App',
            };
          }
          if (section === 'home') {
            setDrawerOpen(false);
            setCameraModalOpen(false);
            setPermissionsOpen(false);
            return {
              ...action,
              status: 'executed',
              detail: 'Home Screen',
            };
          }
          const validTabs: DrawerTab[] = [
            'memory',
            'cloud',
            'media',
            'tools',
            'permissions',
            'contacts',
            'bridge',
            'life',
            'studio',
            'system',
          ];
          const targetTab: DrawerTab = validTabs.includes(section as DrawerTab)
            ? (section as DrawerTab)
            : 'tools';
          setDrawerTab(targetTab);
          setDrawerOpen(true);
          return {
            ...action,
            status: 'executed',
            detail: `Opened ${targetTab.toUpperCase()}`,
          };
        }
        default:
          return action;
      }
    },
    [
      addAlarm,
      addNote,
      addTask,
      addTimer,
      applyFlashlight,
      applyMediaControl,
      applyPocketMode,
      completeTaskByTitle,
      dispatchExternalLink,
      handleDisplayControl,
      language,
      openCameraNow,
      playDirectSong,
      refreshApiHealth,
      savePermanentFact,
      snoozeAlarmById,
      stopAlarmById,
      triggerZeroTapBridge,
    ]
  );

  const speakRef = useRef<
    (
      text: string,
      overrideVoice?: GeminiVoiceName,
      opts?: {instant?: boolean}
    ) => void
  >(() => {});

  // Tick timers (deduped so StrictMode never fires alarm audio/speech twice)
  useEffect(() => {
    const id = window.setInterval(() => {
      setTimers((prev) => {
        let changed = false;
        const finishedTimers: Array<{id: string; label: string}> = [];
        const next = prev.map((t) => {
          if (!t.running || t.finished) return t;
          changed = true;
          if (t.remainingSeconds <= 1) {
            finishedTimers.push({id: t.id, label: t.label});
            return {...t, remainingSeconds: 0, running: false, finished: true};
          }
          return {...t, remainingSeconds: t.remainingSeconds - 1};
        });
        for (const ft of finishedTimers) {
          if (!announcedTimerIdsRef.current.has(ft.id)) {
            announcedTimerIdsRef.current.add(ft.id);
            const lbl = ft.label;
            queueMicrotask(() => {
              hardware.playTone('alarm');
              hardware.vibrate('double');
              speakRef.current(`Ji, aapka ${lbl} complete ho gaya hai.`);
            });
          }
        }
        return changed ? next : prev;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, []);

  // Check alarms every 1s (deduped so StrictMode never double-rings)
  useEffect(() => {
    const id = window.setInterval(() => {
      const now = new Date();
      const hhmm = `${String(now.getHours()).padStart(2, '0')}:${String(
        now.getMinutes()
      ).padStart(2, '0')}`;
      const dayKey = `${now.getFullYear()}-${now.getMonth() + 1}-${now.getDate()}-${hhmm}`;
      setAlarms((prev) => {
        const triggeredAlarms: Array<{key: string; label: string; time24: string}> = [];
        let changed = false;
        const next = prev.map((a) => {
          if (
            a.enabled &&
            !a.ringing &&
            a.time24 === hhmm &&
            a.lastTriggeredDate !== dayKey
          ) {
            changed = true;
            triggeredAlarms.push({
              key: `${a.id}-${dayKey}`,
              label: a.label,
              time24: a.time24,
            });
            return {...a, ringing: true, lastTriggeredDate: dayKey};
          }
          return a;
        });
        for (const tr of triggeredAlarms) {
          if (!announcedAlarmKeysRef.current.has(tr.key)) {
            announcedAlarmKeysRef.current.add(tr.key);
            const lbl = tr.label;
            const pretty = formatTime12h(tr.time24);
            queueMicrotask(() => {
              hardware.startAlarmRingtone();
              speakRef.current(`Alarm baj raha hai: ${lbl}, ${pretty}.`);
            });
          }
        }
        return changed ? next : prev;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, []);

  // Keep continuous alarm ringtone synced with ringing alarm state (works for both scheduled & Test Ring)
  const hasRingingAlarm = alarms.some((a) => a.ringing);
  useEffect(() => {
    if (hasRingingAlarm) {
      hardware.startAlarmRingtone();
    } else {
      hardware.stopAlarmRingtone();
    }
    return () => {
      hardware.stopAlarmRingtone();
    };
  }, [hasRingingAlarm]);

  // Smart IF-THIS-THEN-THAT Scheduled Automation Evaluator (Time & Battery-Low rules, respects Quiet Hours)
  useEffect(() => {
    const checkAutomations = () => {
      const batRaw = deviceStatusRef.current.batteryLevel;
      const batPct =
        batRaw !== null
          ? batRaw <= 1
            ? Math.round(batRaw * 100)
            : Math.round(batRaw)
          : null;
      const due = evaluateScheduledAutomations({
        rules: smartAutomationsRef.current,
        now: new Date(),
        batteryPercent: batPct,
        firedKeys: firedAutomationKeysRef.current,
      });
      for (const item of due) {
        firedAutomationKeysRef.current.add(item.triggerKey);
        const quietNow = isWithinQuietHours(quietHoursRef.current, new Date());
        for (const step of item.rule.actions) {
          if (step.kind === 'eye_comfort') {
            handleDisplayControl('eye_comfort_on');
          } else if (step.kind === 'announce' && step.value) {
            setLatestReply(step.value);
            if (!quietNow && responseStyleRef.current !== 'silent') {
              speakRef.current(step.value);
            }
          }
        }
      }
    };
    const timerId = window.setInterval(checkAutomations, 30000);
    return () => window.clearInterval(timerId);
  }, [handleDisplayControl]);

  const handleImageSelected = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 8 * 1024 * 1024) {
      setLatestError('Photo 8 MB se bari hai, choti photo select karein.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = dataUrl.indexOf(',');
      if (commaIdx === -1) return;
      setAttachedImage({
        previewUrl: dataUrl,
        base64: dataUrl.slice(commaIdx + 1),
        mimeType: file.type || 'image/jpeg',
      });
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleCommand = useCallback(
    async (
      rawCommand: string,
      imageOverride?: {previewUrl: string; base64: string; mimeType: string} | null
    ) => {
      const img = imageOverride !== undefined ? imageOverride : attachedImage;
      const command = rawCommand.trim();
      if (!command && !img) return;

      const userDisplayText = command || 'Is photo ko detail mein samjhaiye';
      const nowLabel = nowTimeLabel();
      const nowMs = Date.now();
      setLatestError(null);

      const userMsg: ChatMessage = {
        id: `u-${nowMs}`,
        role: 'user',
        text: userDisplayText,
        imagePreview: img?.previewUrl,
        timestamp: nowLabel,
        timestampMs: nowMs,
      };
      setMessages((prev) => [...prev, userMsg]);
      setCommandHistory((prev) => [
        {
          id: `cmd-${nowMs}`,
          command: userDisplayText,
          source: imageOverride === null ? 'voice' : 'text',
          at: nowMs,
        },
        ...prev.slice(0, 79),
      ]);
      if (img) setAttachedImage(null);

      // Always extract & save any personal facts automatically so Jarvis remembers everything!
      const autoFacts = extractMemoriesFromUtterance(userDisplayText);
      let nextMemoriesSnapshot = memoriesRef.current;
      if (autoFacts.length > 0) {
        nextMemoriesSnapshot = mergeMemories(
          memoriesRef.current,
          autoFacts,
          nowLabel,
          nowMs
        );
        setMemories(nextMemoriesSnapshot);
      }

      const isOfflineNow =
        typeof navigator !== 'undefined' && navigator.onLine === false;

      let hybridPrefixActions: AssistantAction[] = [];
      let hybridPrefixReplies: string[] = [];
      let aiCommandText = userDisplayText;

      setLastCommandDisplay(userDisplayText);

      // 0. ANDROID OPERATOR, FLOATING HOME SCREEN MODE & MULTI-STEP TASK ENGINE
      if (!img) {
        const opMatch = matchAndroidOperatorCommand(
          userDisplayText,
          whatsappWorkflowRef.current,
          nowMs
        );
        if (opMatch) {
          const nativeBridge = getNativeAndroidBridge();
          let finalReply = opMatch.reply;

          if (opMatch.kind === 'emergency_stop') {
            humanVoicePlayer.stop();
            if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
              try {
                window.speechSynthesis.cancel();
              } catch {
                // Ignore
              }
            }
            setWhatsappWorkflow(INITIAL_WHATSAPP_WORKFLOW);
            setScreenAnalysisActive(false);
            setMicMuted(true);
            setIsProcessing(false);
          } else if (opMatch.kind === 'open_permissions_dashboard') {
            setDrawerTab('permissions');
            setDrawerOpen(true);
          } else if (opMatch.kind === 'floating_mode') {
            if (opMatch.op === 'open') {
              setFloatingPanelOpen(true);
              setFloatingPanelMinimized(false);
              nativeBridge?.startFloatingPanel?.();
            } else if (opMatch.op === 'minimize') {
              setFloatingPanelOpen(true);
              setFloatingPanelMinimized(true);
              nativeBridge?.minimizeFloatingPanel?.();
            } else if (opMatch.op === 'expand') {
              setFloatingPanelOpen(true);
              setFloatingPanelMinimized(false);
              nativeBridge?.expandFloatingPanel?.();
            } else if (opMatch.op === 'close') {
              setFloatingPanelOpen(false);
              setFloatingPanelMinimized(false);
              nativeBridge?.stopFloatingPanel?.();
            }
          } else if (opMatch.kind === 'whatsapp_step') {
            setWhatsappWorkflow(opMatch.nextState);
            setActiveAppLabel('WhatsApp');
            if (opMatch.step === 'open_app') {
              if (nativeBridge?.performWhatsAppStep) {
                nativeBridge.performWhatsAppStep('open_app', '', '', false);
              }
            } else if (opMatch.step === 'open_chat') {
              if (nativeBridge?.performWhatsAppStep) {
                nativeBridge.performWhatsAppStep(
                  'open_chat',
                  opMatch.nextState.contactName,
                  '',
                  false
                );
              }
            } else if (opMatch.step === 'type_message') {
              if (nativeBridge?.performWhatsAppStep) {
                nativeBridge.performWhatsAppStep(
                  'type_message',
                  opMatch.nextState.contactName,
                  opMatch.nextState.messageText,
                  false
                );
              }
            } else if (opMatch.step === 'confirm_send') {
              // Ensure Floating Panel shows confirmation card clearly
              setFloatingPanelOpen(true);
              setFloatingPanelMinimized(false);
            } else if (opMatch.step === 'execute_send') {
              if (nativeBridge?.performWhatsAppStep) {
                const rawRes = nativeBridge.performWhatsAppStep(
                  'send_message',
                  opMatch.nextState.contactName,
                  opMatch.nextState.messageText,
                  true
                );
                try {
                  const parsed = JSON.parse(rawRes) as {ok?: boolean; error?: string};
                  if (!parsed.ok) {
                    finalReply = `WhatsApp native Accessibility step could not press Send (${parsed.error || 'Enable Accessibility Service'}).`;
                  }
                } catch {
                  // Keep default reply
                }
              } else {
                // Honest browser handoff: match saved contact if present and prepare WhatsApp compose URL
                const matchedContact = contactsRef.current.find(
                  (c) =>
                    c.name.toLowerCase() === opMatch.nextState.contactName.toLowerCase() ||
                    c.aliases.some(
                      (a) => a.toLowerCase() === opMatch.nextState.contactName.toLowerCase()
                    )
                );
                const encoded = encodeURIComponent(opMatch.nextState.messageText);
                const waUrl = matchedContact?.phone
                  ? `https://wa.me/${matchedContact.phone.replace(/[^\d]/g, '')}?text=${encoded}`
                  : `https://wa.me/?text=${encoded}`;
                finalReply = `Confirmed for ${opMatch.nextState.contactName}: "${opMatch.nextState.messageText}". Opened WhatsApp handoff (${matchedContact ? matchedContact.name : 'select chat'}) — full hands-free tap requires the installed J.A.R.V.I.S. Android APK Accessibility Service.`;
                triggerLinkNavigation(waUrl, true);
              }
            }
          } else if (opMatch.kind === 'screen_nav') {
            if (opMatch.action === 'read_screen') {
              setScreenAnalysisActive(true);
              if (nativeBridge?.getActiveScreenContext) {
                try {
                  const res = JSON.parse(nativeBridge.getActiveScreenContext()) as {
                    ok?: boolean;
                    appLabel?: string;
                    buttons?: string[];
                    error?: string;
                  };
                  if (res.ok) {
                    setActiveAppLabel(res.appLabel || 'Android');
                    finalReply = `Active app: ${res.appLabel}. Visible actions: ${(res.buttons || []).slice(0, 6).join(', ') || 'None detected'}.`;
                  } else {
                    finalReply = res.error || 'Accessibility Service is not enabled.';
                  }
                } catch {
                  finalReply = 'Could not read Android Accessibility screen summary.';
                }
              } else {
                finalReply = `Screen Analysis (Web Mode): Currently viewing J.A.R.V.I.S. (${drawerOpen ? `${drawerTab} hub` : 'Main Voice HUD'}). Reading third-party Android app screens requires the installed J.A.R.V.I.S. Android APK with Accessibility enabled.`;
              }
              window.setTimeout(() => setScreenAnalysisActive(false), 2600);
            } else if (opMatch.action === 'read_notifications') {
              if (nativeBridge?.readRecentNotifications) {
                try {
                  const list = JSON.parse(nativeBridge.readRecentNotifications()) as string[];
                  finalReply =
                    list.length > 0
                      ? `Recent notifications: ${list.slice(0, 4).join(' | ')}`
                      : 'No recent notifications cached yet.';
                } catch {
                  finalReply = 'Could not read notifications.';
                }
              } else {
                finalReply =
                  'Reading other apps’ notifications requires Android Notification Listener inside the installed J.A.R.V.I.S. APK.';
              }
            } else if (opMatch.action === 'copy_text' && opMatch.target) {
              try {
                await navigator.clipboard?.writeText(opMatch.target);
              } catch {
                // Ignore clipboard permission denial
              }
            } else if (opMatch.action === 'scroll_down' || opMatch.action === 'scroll_up') {
              const dir = opMatch.action === 'scroll_up' ? 'up' : 'down';
              if (nativeBridge?.scrollScreen) {
                nativeBridge.scrollScreen(dir);
              } else {
                window.scrollBy({top: dir === 'up' ? -320 : 320, behavior: 'smooth'});
              }
            } else if (opMatch.action === 'back' || opMatch.action === 'home' || opMatch.action === 'recents') {
              if (nativeBridge?.performGlobalAction) {
                nativeBridge.performGlobalAction(opMatch.action);
              } else if (opMatch.action === 'home') {
                setDrawerOpen(false);
                setPermissionsOpen(false);
              } else if (opMatch.action === 'back') {
                if (permissionsOpen) setPermissionsOpen(false);
                else if (drawerOpen) setDrawerOpen(false);
              }
            } else if (opMatch.action === 'tap_element' && opMatch.target) {
              if (nativeBridge?.clickElementByText) {
                nativeBridge.clickElementByText(opMatch.target);
              } else {
                finalReply = `Cross-app tap for "${opMatch.target}" requires Android Accessibility Service inside the installed J.A.R.V.I.S. APK.`;
              }
            } else if (opMatch.action === 'type_text' && opMatch.target) {
              if (nativeBridge?.enterTextInField) {
                nativeBridge.enterTextInField(opMatch.target, '');
              } else {
                finalReply = `Cross-app text entry requires Android Accessibility Service inside the installed J.A.R.V.I.S. APK.`;
              }
            }
          } else if (opMatch.kind === 'launch_universal_app') {
            setActiveAppLabel(opMatch.app.name);
            if (nativeBridge?.openAppByPackage) {
              nativeBridge.openAppByPackage(opMatch.app.androidPackage);
            } else if (opMatch.app.webFallbackUrl) {
              triggerLinkNavigation(opMatch.app.webFallbackUrl, true);
            } else {
              finalReply = `${opMatch.app.name} is a native Android app (${opMatch.app.androidPackage}). Install the J.A.R.V.I.S. Android APK to launch system apps directly by voice.`;
            }
          }

          nativeBridge?.updateFloatingPanelState?.('Ready', userDisplayText);
          const opMsg: ChatMessage = {
            id: `a-op-${Date.now()}`,
            role: 'assistant',
            text: finalReply,
            timestamp: nowTimeLabel(),
            timestampMs: Date.now(),
          };
          setMessages((prev) => [...prev, opMsg]);
          setLatestReply(finalReply);
          if (opMatch.kind !== 'emergency_stop' && voiceReplyEnabled) {
            speakRef.current(finalReply);
          }
          return;
        }
      }

      // 1. ZERO-LATENCY LOCAL FAST-PATH + MULTI-COMMAND ENGINE (0ms — works 100% OFFLINE & on slow 2G!)
      if (!img) {
        const routerCtx = {
          contacts: contactsRef.current,
          language,
          userName: profileRef.current.userName,
          hasActiveMedia: Boolean(
            activeSongRef.current || activeLocalMediaIdRef.current
          ),
          routines: routinesRef.current,
          batteryLevel: deviceStatusRef.current.batteryLevel,
          batteryCharging: deviceStatusRef.current.batteryCharging,
          isOffline: isOfflineNow,
        };

        const compound = splitCompoundCommands(userDisplayText, (seg) =>
          Boolean(
            routeFastLocalCommand(seg, routerCtx) ||
              tryLocalMemoryRecall(
                seg,
                nextMemoriesSnapshot,
                messagesRef.current,
                language
              )
          )
        );

        if (compound.isCompound && compound.commands.length >= 2) {
          const allResolved: AssistantAction[] = [];
          const localReplies: string[] = [];
          const remainingAiParts: string[] = [];

          for (const subCmd of compound.commands) {
            const subFast = routeFastLocalCommand(subCmd, routerCtx);
            if (subFast) {
              const subResolved: AssistantAction[] = [];
              for (const act of subFast.actions) {
                const res = await executeSingleAction(act);
                subResolved.push(res);
                allResolved.push(res);
              }
              const subVerified = subResolved.find(
                (a) =>
                  typeof a.params?.verifiedReply === 'string' &&
                  a.params.verifiedReply.trim().length > 0
              )?.params?.verifiedReply as string | undefined;
              localReplies.push(subVerified || subFast.reply);
              continue;
            }
            const subMemory = tryLocalMemoryRecall(
              subCmd,
              nextMemoriesSnapshot,
              messagesRef.current,
              language
            );
            if (subMemory) {
              localReplies.push(subMemory);
              continue;
            }
            remainingAiParts.push(subCmd);
          }

          if (remainingAiParts.length === 0 && localReplies.length > 0) {
            const combinedReply = combineMultiCommandReplies(
              localReplies,
              language
            );
            setLatestReply(combinedReply);
            setLatestActions(allResolved);
            setMessages((prev) => [
              ...prev,
              {
                id: `a-${Date.now()}`,
                role: 'assistant',
                text: combinedReply,
                timestamp: nowTimeLabel(),
                timestampMs: Date.now(),
                actions: allResolved,
              },
            ]);
            const hasUnsupported = allResolved.some(
              (a) => a.status === 'unsupported' || a.status === 'failed'
            );
            const skipTtsForMusic = allResolved.some(
              (a) =>
                (a.type === 'play_song' && a.params?.playedInApp === true) ||
                (a.type === 'play_local_media' &&
                  a.params?.playedLocally === true) ||
                (a.type === 'media_control' &&
                  [
                    'resume',
                    'replay',
                    'next',
                    'previous',
                    'volume_up',
                    'volume_down',
                    'mute',
                    'unmute',
                  ].includes(String(a.params?.operation || '')))
            );
            const suppressSpeech =
              skipTtsForMusic ||
              responseStyleRef.current === 'silent' ||
              isWithinQuietHours(quietHoursRef.current);
            if (hasUnsupported) {
              hardware.playTone('error');
            } else if (suppressSpeech || !voiceReplyEnabled) {
              hardware.playTone('confirm');
            }
            if (!suppressSpeech) {
              speakRef.current(combinedReply);
            } else {
              enterSleepModeRef.current(false);
            }
            return;
          }

          // Hybrid multi-command: local actions ran at 0ms; send only remaining AI part to Gemini!
          if (localReplies.length > 0 && remainingAiParts.length > 0) {
            hybridPrefixActions = allResolved;
            hybridPrefixReplies = localReplies;
            aiCommandText = remainingAiParts.join(' and ');
          }
        }

        const fastMatch =
          hybridPrefixReplies.length === 0
            ? routeFastLocalCommand(userDisplayText, routerCtx)
            : null;

        if (fastMatch) {
          const isAsyncFastAction = fastMatch.actions.some(
            (a) =>
              a.type === 'play_song' ||
              a.type === 'get_weather_info' ||
              (a.type === 'device_system_control' &&
                [
                  'run_smart_automation',
                  'currency_convert',
                  'wiki_lookup',
                  'summarize_chat',
                  'check_connectivity',
                  'get_location',
                ].includes(String(a.params?.operation || '')))
          );
          if (isAsyncFastAction) {
            setIsProcessing(true);
          }
          const resolved: AssistantAction[] = [];
          try {
            for (const act of fastMatch.actions) {
              resolved.push(await executeSingleAction(act));
            }
          } finally {
            if (isAsyncFastAction) {
              setIsProcessing(false);
            }
          }
          const verifiedActionReply = resolved.find(
            (a) =>
              typeof a.params?.verifiedReply === 'string' &&
              a.params.verifiedReply.trim().length > 0
          )?.params?.verifiedReply as string | undefined;
          const finalFastReply = verifiedActionReply || fastMatch.reply;

          setLatestReply(finalFastReply);
          setLatestActions(resolved);
          setMessages((prev) => [
            ...prev,
            {
              id: `a-${Date.now()}`,
              role: 'assistant',
              text: finalFastReply,
              timestamp: nowTimeLabel(),
              timestampMs: Date.now(),
              actions: resolved,
            },
          ]);
          const hasUnsupported = resolved.some((a) => a.status === 'unsupported' || a.status === 'failed');
          // Do not talk over active music when starting, resuming, replaying, skipping, or adjusting volume!
          const skipTtsForMusic = resolved.some(
            (a) =>
              (a.type === 'play_song' && a.params?.playedInApp === true) ||
              (a.type === 'play_local_media' && a.params?.playedLocally === true) ||
              (a.type === 'media_control' &&
                [
                  'resume',
                  'replay',
                  'next',
                  'previous',
                  'volume_up',
                  'volume_down',
                  'mute',
                  'unmute',
                ].includes(String(a.params?.operation || '')))
          );
          const suppressSpeech =
            skipTtsForMusic ||
            responseStyleRef.current === 'silent' ||
            isWithinQuietHours(quietHoursRef.current);
          if (hasUnsupported) {
            hardware.playTone('error');
          } else if (suppressSpeech || !voiceReplyEnabled) {
            hardware.playTone('confirm');
          }
          if (!suppressSpeech) {
            speakRef.current(finalFastReply);
          } else {
            enterSleepModeRef.current(false);
          }
          return;
        }

        // 2. INSTANT LOCAL MEMORY RECALL (0ms — works 100% OFFLINE!)
        const localRecall = tryLocalMemoryRecall(
          userDisplayText,
          nextMemoriesSnapshot,
          messagesRef.current,
          language
        );
        if (localRecall) {
          setLatestReply(localRecall);
          setLatestActions([]);
          setMessages((prev) => [
            ...prev,
            {
              id: `a-${Date.now()}`,
              role: 'assistant',
              text: localRecall,
              timestamp: nowTimeLabel(),
              timestampMs: Date.now(),
            },
          ]);
          if (!voiceReplyEnabled) {
            hardware.playTone('confirm');
          }
          speakRef.current(localRecall);
          return;
        }
      }

      // 2B. CLEAN OFFLINE GUARD: never show raw fetch errors when offline for internet-only queries
      if (isOfflineNow) {
        const offlineReply = buildOfflineFallbackReply(
          language,
          profileRef.current.userName
        );
        setLatestReply(offlineReply);
        setLatestActions([]);
        setLatestSources([]);
        setMessages((prev) => [
          ...prev,
          {
            id: `a-${Date.now()}`,
            role: 'assistant',
            text: offlineReply,
            timestamp: nowTimeLabel(),
            timestampMs: Date.now(),
          },
        ]);
        if (!voiceReplyEnabled) {
          hardware.playTone('confirm');
        }
        speakRef.current(offlineReply);
        return;
      }

      // 3. LIVE STREAMING GEMINI MIND (/api/assistant/stream)
      setIsProcessing(true);
      setLatestActions([]);
      setLatestSources([]);
      try {
        const slowNet = isSlowNetwork();
        const timeouts = getAssistantTimeouts();
        const ctx = retrieveRelevantContext(
          userDisplayText,
          messagesRef.current,
          nextMemoriesSnapshot,
          slowNet
            ? {maxRecent: 3, maxRecalled: 2, maxMemories: 6}
            : undefined
        );

        const needsContactContext =
          !slowNet ||
          /\b(call|phone|ring|whatsapp|sms|message|msg|contact|number|bhej)\b/i.test(
            userDisplayText
          );
        const needsRoutineContext =
          !slowNet ||
          /\b(routine|morning|night|sleep|office|mode|task|todo)\b/i.test(
            userDisplayText
          );

        const requestBody = JSON.stringify({
          command: aiCommandText,
          imageBase64: img?.base64,
          imageMimeType: img?.mimeType,
          language,
          slowNet,
          personality: personalityRef.current,
          responseStyle: responseStyleRef.current,
          userProfile: profileRef.current,
          contacts: needsContactContext ? contactsRef.current : [],
          tasks: needsRoutineContext
            ? tasksRef.current.map((t) => ({title: t.title, done: t.done}))
            : [],
          routines: needsRoutineContext
            ? routinesRef.current.map((r) => ({
                id: r.id,
                name: r.name,
                triggerPhrase: r.triggerPhrase,
              }))
            : [],
          memories: ctx.relevantMemories,
          recalledHistory: ctx.recalledHistory,
          history: ctx.recentHistory,
        });

        let finalReply = '';
        let finalActionsRaw: AssistantAction[] = [];
        let finalSources: WebSource[] = [];
        let streamedOk = false;

        try {
          const streamCtrl = new AbortController();
          const streamTimer = window.setTimeout(
            () => streamCtrl.abort(),
            timeouts.streamMs
          );
          let streamResp: Response;
          try {
            streamResp = await fetch('/api/assistant/stream', {
              method: 'POST',
              headers: {'Content-Type': 'application/json'},
              signal: streamCtrl.signal,
              body: requestBody,
            });
          } finally {
            window.clearTimeout(streamTimer);
          }

          if (
            streamResp.ok &&
            streamResp.body &&
            streamResp.headers.get('content-type')?.includes('text/event-stream')
          ) {
            const reader = streamResp.body.getReader();
            const decoder = new TextDecoder();
            let sseBuffer = '';
            let liveText = '';

            while (true) {
              const {value, done} = await reader.read();
              if (done) break;
              sseBuffer += decoder.decode(value, {stream: true});

              const blocks = sseBuffer.split(/\r?\n\r?\n/);
              sseBuffer = blocks.pop() ?? '';

              for (const block of blocks) {
                const parsed = parseSseEventBlock(block);
                if (!parsed) continue;
                if (parsed.event === 'delta' && typeof parsed.data.text === 'string') {
                  liveText += parsed.data.text;
                  setLatestReply(liveText);
                } else if (parsed.event === 'done') {
                  finalReply =
                    typeof parsed.data.reply === 'string' && parsed.data.reply.trim()
                      ? parsed.data.reply.trim()
                      : liveText.trim();
                  finalActionsRaw = Array.isArray(parsed.data.actions)
                    ? (parsed.data.actions as AssistantAction[])
                    : [];
                  finalSources = Array.isArray(parsed.data.sources)
                    ? (parsed.data.sources as WebSource[])
                    : [];
                  streamedOk = true;
                } else if (parsed.event === 'error') {
                  throw new Error(
                    typeof parsed.data.error === 'string'
                      ? parsed.data.error
                      : 'Assistant request failed.'
                  );
                }
              }
            }
            if (!streamedOk && liveText.trim()) {
              finalReply = liveText.trim();
              streamedOk = true;
            }
          }
        } catch (streamErr) {
          if (
            streamErr instanceof Error &&
            streamErr.message.includes('429')
          ) {
            throw streamErr;
          }
          // Fall back cleanly to unary /api/assistant
        }

        if (!streamedOk) {
          let response: Response | null = null;
          let lastUnaryErr: unknown = null;
          for (let attempt = 0; attempt < 2; attempt++) {
            const unaryCtrl = new AbortController();
            const unaryTimer = window.setTimeout(
              () => unaryCtrl.abort(),
              timeouts.unaryMs
            );
            try {
              response = await fetch('/api/assistant', {
                method: 'POST',
                headers: {'Content-Type': 'application/json'},
                signal: unaryCtrl.signal,
                body: requestBody,
              });
              if (response.ok || response.status < 500) {
                break;
              }
              if (attempt === 0) {
                await new Promise((r) => window.setTimeout(r, 500));
              }
            } catch (uErr) {
              lastUnaryErr = uErr;
              if (
                attempt === 0 &&
                (typeof navigator === 'undefined' || navigator.onLine !== false)
              ) {
                await new Promise((r) => window.setTimeout(r, 500));
                continue;
              }
              throw uErr;
            } finally {
              window.clearTimeout(unaryTimer);
            }
          }
          if (!response) {
            throw lastUnaryErr || new Error('Assistant request failed.');
          }

          const data = (await response.json()) as {
            reply?: string;
            actions?: AssistantAction[];
            sources?: WebSource[];
            error?: string;
          };

          if (!response.ok || data.error) {
            throw new Error(data.error || `Server error (${response.status})`);
          }

          finalReply = data.reply || '';
          finalActionsRaw = data.actions || [];
          finalSources = data.sources || [];
        }

        const resolvedActions: AssistantAction[] = [...hybridPrefixActions];
        for (const act of finalActionsRaw) {
          resolvedActions.push(await executeSingleAction(act));
        }

        const verifiedAiActionReply = resolvedActions.find(
          (a) =>
            typeof a.params?.verifiedReply === 'string' &&
            a.params.verifiedReply.trim().length > 0
        )?.params?.verifiedReply as string | undefined;

        const honestEmptyFallback =
          resolvedActions.length > 0
            ? language === 'english'
              ? 'Done.'
              : 'Ji bilkul, ho gaya hai.'
            : language === 'english'
              ? 'I could not complete that request clearly. Please try again.'
              : 'Maaf kijiye, main yeh command clearly complete nahi kar saka. Please dobara bolein.';

        const baseAiReply =
          verifiedAiActionReply || finalReply || honestEmptyFallback;
        const replyText =
          hybridPrefixReplies.length > 0
            ? combineMultiCommandReplies(
                [...hybridPrefixReplies, baseAiReply],
                language
              )
            : baseAiReply;
        setLatestReply(replyText);
        setLatestActions(resolvedActions);
        setLatestSources(finalSources);
        const startedInAppSong = resolvedActions.some(
          (a) =>
            (a.type === 'play_song' && a.params?.playedInApp === true) ||
            (a.type === 'play_local_media' && a.params?.playedLocally === true) ||
            (a.type === 'media_control' &&
              [
                'resume',
                'replay',
                'next',
                'previous',
                'volume_up',
                'volume_down',
                'mute',
                'unmute',
              ].includes(String(a.params?.operation || '')))
        );
        const suppressAiSpeech =
          startedInAppSong ||
          responseStyleRef.current === 'silent' ||
          isWithinQuietHours(quietHoursRef.current);
        if (suppressAiSpeech || !voiceReplyEnabled) {
          hardware.playTone('confirm');
        }
        if (!suppressAiSpeech) {
          speakRef.current(replyText);
        } else {
          enterSleepModeRef.current(false);
        }

        setMessages((prev) => [
          ...prev,
          {
            id: `a-${Date.now()}`,
            role: 'assistant',
            text: replyText,
            timestamp: nowTimeLabel(),
            timestampMs: Date.now(),
            actions: resolvedActions,
            sources: finalSources,
          },
        ]);
      } catch (err: unknown) {
        const msg =
          err instanceof Error
            ? err.message
            : 'Network mein temporary masla hai, please dobara koshish karein.';
        setLatestError(msg);
        hardware.playTone('error');
      } finally {
        setIsProcessing(false);
      }
    },
    [attachedImage, executeSingleAction, language]
  );

  const handleCommandRef = useRef(handleCommand);
  useEffect(() => {
    handleCommandRef.current = handleCommand;
  }, [handleCommand]);

  // Execute voice commands sent from Native Android Home Screen Floating Overlay while minimized
  useEffect(() => {
    const onHomeVoiceCmd = (event: Event) => {
      const detail = (event as CustomEvent<{command?: string}>).detail;
      const spoken = detail?.command?.trim();
      if (spoken) {
        void handleCommandRef.current(spoken, null);
      }
    };
    window.addEventListener('jarvis-home-voice-command', onHomeVoiceCmd);
    return () => window.removeEventListener('jarvis-home-voice-command', onHomeVoiceCmd);
  }, []);

  const {
    speechSupported,
    isInIframe,
    isListening,
    isRecording,
    isTranscribing,
    isSpeaking,
    audioLevel,
    interimTranscript,
    micError,
    wakeArmed,
    conversationMode,
    activeSecondsLeft,
    voiceLockNotice,
    lastVoiceVerify,
    armWakeFor5Seconds,
    activateHandsfreeFromGesture,
    enterSleepMode,
    toggleSingleListen,
    triggerPocketTapTalk,
    stopListening,
    stopSpeaking,
    speak,
  } = useVoiceAssistant({
    language,
    alwaysListen,
    wakeSensitivity,
    noiseShield,
    directListenWithoutWakeWord: deviceStatus.pocketModeOn && pocketDirectListen,
    voiceReplyEnabled,
    useGeminiVoice: userProfile.useGeminiVoice,
    geminiVoice: userProfile.geminiVoice,
    wakeWord: userProfile.wakeWord,
    assistantName: userProfile.assistantName,
    isProcessing,
    isMediaPlaying: Boolean((activeSong || activeLocalMediaId) && mediaActuallyPlaying),
    ownerVoiceLockEnabled,
    ownerVoiceProfile,
    voiceLockStrictness,
    onCommandCaptured: (transcript) => handleCommand(transcript, null),
    onMicPermissionChange: permissions.recheckPermissions,
  });

  useEffect(() => {
    speakRef.current = speak;
  }, [speak]);

  useEffect(() => {
    enterSleepModeRef.current = enterSleepMode;
  }, [enterSleepMode]);

  useEffect(() => {
    setDeviceStatus((prev) => ({...prev, speechSupported}));
  }, [speechSupported]);

  // Log voice biometric accept/reject events to Security Audit Log
  useEffect(() => {
    if (!lastVoiceVerify || lastVoiceVerify.status === 'idle') return;
    const verified = lastVoiceVerify.status === 'verified';
    const pct = Math.round(lastVoiceVerify.score * 100);
    setAuditLog((prev) =>
      appendAuditLog(
        prev,
        verified ? 'voice_verified' : 'voice_rejected',
        verified
          ? `Owner voice verified (${pct}%)`
          : `Unrecognized or replayed voice blocked (${pct}%)`,
        verified ? 'info' : 'warning'
      )
    );
  }, [lastVoiceVerify]);

  const activeLocalMedia =
    localMedia.find((item) => item.id === activeLocalMediaId) || null;
  const activeLocalSameKind = activeLocalMedia
    ? localMedia.filter((item) => item.kind === activeLocalMedia.kind)
    : [];
  const activeLocalQueuePos =
    activeLocalMedia && activeLocalSameKind.length > 1
      ? `${activeLocalSameKind.findIndex((i) => i.id === activeLocalMedia.id) + 1}/${activeLocalSameKind.length}`
      : undefined;

  // Keep background audio/MediaSession focus alive when Mic Live or Pocket Mode is active,
  // and ALWAYS release silent keep-alive audio when Jarvis is speaking OR a song/video is playing
  // so voice clarity and song volume are NEVER degraded by competing audio streams!
  useEffect(() => {
    if (activeSong || activeLocalMedia || isSpeaking) {
      hardware.stopBackgroundKeepAlive();
      return;
    }
    if (isListening || deviceStatus.pocketModeOn) {
      hardware.startBackgroundKeepAlive({
        title: deviceStatus.pocketModeOn
          ? 'Jarvis · Screen-Off Listening'
          : 'Jarvis · Mic Live',
        artist: `Say "${userProfile.wakeWord || 'Jarvis'}" anytime`,
        onPlayAction: () => triggerPocketTapTalk(),
        onPauseAction: () => triggerPocketTapTalk(),
      });
    } else {
      hardware.stopBackgroundKeepAlive();
    }
  }, [
    isListening,
    isSpeaking,
    deviceStatus.pocketModeOn,
    activeSong,
    activeLocalMedia,
    userProfile.wakeWord,
    triggerPocketTapTalk,
  ]);

  // Sync Native Android Homescreen Wake Service automatically when running inside the Jarvis APK
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const bridge = (
      window as unknown as {
        JarvisAndroidBridge?: {
          startWakeService?: () => string;
          stopWakeService?: () => string;
        };
      }
    ).JarvisAndroidBridge;
    if (!bridge) return;
    try {
      if (alwaysListen) {
        bridge.startWakeService?.();
      } else {
        bridge.stopWakeService?.();
      }
    } catch {
      // Ignore native bridge call errors
    }
  }, [alwaysListen]);

  // Listen for Zero-Tap Native Android Homescreen Wake & Voice Commands dispatched by JarvisWakeForegroundService
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onNativeCommand = (ev: Event) => {
      const customEv = ev as CustomEvent<{transcript?: string}>;
      const transcript = (customEv.detail?.transcript || '').trim();
      humanVoicePlayer.unlockAudio();
      if (transcript) {
        handleCommandRef.current(transcript);
      } else {
        setAlwaysListen(true);
        activateHandsfreeFromGesture();
      }
    };
    const onNativeWake = () => {
      humanVoicePlayer.unlockAudio();
      setAlwaysListen(true);
      activateHandsfreeFromGesture();
      armWakeFor5Seconds(true);
    };
    window.addEventListener('jarvis-native-command', onNativeCommand);
    window.addEventListener('jarvis-native-wake', onNativeWake);
    return () => {
      window.removeEventListener('jarvis-native-command', onNativeCommand);
      window.removeEventListener('jarvis-native-wake', onNativeWake);
    };
  }, [activateHandsfreeFromGesture, armWakeFor5Seconds]);

  // Deep-link URL command handler (for Android Homescreen Wake Service, Home Screen Shortcuts, Tasker / MacroDroid)
  useEffect(() => {
    if (deepLinkHandledRef.current) return;
    const params = new URLSearchParams(window.location.search);
    const cmd = params.get('cmd');
    if (!cmd) return;
    deepLinkHandledRef.current = true;
    if (cmd === 'voice') {
      const q = (params.get('q') || '').trim();
      setAlwaysListen(true);
      if (q) {
        window.setTimeout(() => {
          handleCommandRef.current(q);
        }, 200);
      } else {
        window.setTimeout(() => {
          activateHandsfreeFromGesture();
          armWakeFor5Seconds(true);
        }, 200);
      }
    } else if (cmd === 'flashlight_on') applyFlashlight('on');
    else if (cmd === 'flashlight_off') applyFlashlight('off');
    else if (cmd === 'pocket_mode') applyPocketMode(true);
    else if (cmd === 'camera') openCameraNow('environment');
    else if (cmd === 'listen') {
      setAlwaysListen(true);
      window.setTimeout(() => {
        activateHandsfreeFromGesture();
      }, 250);
    } else if (cmd === 'song') {
      const q = params.get('q') || 'Pasoori official song';
      playDirectSong(q);
    } else if (cmd === 'call') {
      const phone = params.get('phone') || '';
      if (phone) triggerLinkNavigation(buildTelUrl(phone), false);
    } else if (cmd === 'whatsapp') {
      const phone = params.get('phone') || '';
      const text = params.get('text') || '';
      triggerLinkNavigation(buildWhatsAppUrl(phone, text), true);
    } else if (cmd === 'youtube') {
      const q = params.get('q') || '';
      triggerLinkNavigation(buildExternalServiceUrl('youtube', q), true);
    }
  }, [
    activateHandsfreeFromGesture,
    applyFlashlight,
    applyPocketMode,
    armWakeFor5Seconds,
    openCameraNow,
    playDirectSong,
  ]);

  const handleTextSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if ((!inputText.trim() && !attachedImage) || isProcessing) return;
    humanVoicePlayer.unlockAudio();
    const text = inputText;
    setInputText('');
    handleCommand(text);
  };

  const handleRunRoutine = async (routine: Routine) => {
    const executed: AssistantAction[] = [];
    for (const act of routine.actions) {
      executed.push(await executeSingleAction(act));
    }
    const addr = userProfile.userName.trim() ? ` ${userProfile.userName.trim()}` : '';
    const reply = `Ji${addr}, ${routine.name} shuru kar di gayi hai.`;
    setLatestReply(reply);
    setLatestActions(executed);
    speak(reply);
    setDrawerOpen(false);
  };

  const handleCopyReply = async () => {
    if (!latestReply) return;
    try {
      await navigator.clipboard.writeText(latestReply);
      setReplyCopied(true);
      window.setTimeout(() => setReplyCopied(false), 1600);
    } catch {
      // Ignore clipboard failures
    }
  };

  const openHubTab = (tab: DrawerTab) => {
    setDrawerTab(tab);
    setDrawerOpen(true);
  };

  // Compute current Jarvis Face Mood cleanly
  const faceMood: JarvisMood =
    isProcessing || isTranscribing
      ? 'thinking'
      : isSpeaking
        ? 'speaking'
        : isRecording
          ? 'listening'
          : wakeArmed
            ? 'active'
            : 'standby';

  const hasOpenMediaPlayer = Boolean(activeSong || activeLocalMedia);
  const mediaDucked = Boolean(
    hasOpenMediaPlayer && mediaActuallyPlaying && (wakeArmed || isSpeaking || isRecording)
  );
  const activeWakeLabel = userProfile.wakeWord || 'Jarvis';

  const statusLine =
    hasOpenMediaPlayer && mediaActuallyPlaying && faceMood === 'standby'
      ? language === 'english'
        ? `Inactive · Say "${activeWakeLabel}" to pause, replay, or skip`
        : language === 'urdu'
          ? `غیر فعال · گانا کنٹرول کرنے کے لیے "${activeWakeLabel}" بولیں`
          : `Inactive · Song control ke liye "${activeWakeLabel}" bolein`
      : faceMood === 'thinking'
        ? language === 'urdu'
          ? 'جواب تیار ہو رہا ہے...'
          : language === 'hindi'
            ? 'उत्तर तैयार हो रहा है...'
            : language === 'punjabi'
              ? 'Soch reha haan...'
              : language === 'english'
                ? 'Processing...'
                : 'Soch raha hoon...'
        : faceMood === 'speaking'
          ? language === 'urdu'
            ? 'جاروس بول رہا ہے · روکنے کے لیے "Stop" کہیں'
            : language === 'hindi'
              ? 'जार्विस बोल रहा है · रोकने के लिए "Stop" बोलें'
              : language === 'punjabi'
                ? 'Jarvis bol reha ae · rokan layi "Stop" bolo'
                : language === 'english'
                  ? 'Jarvis is speaking · say "Stop" to interrupt'
                  : 'Jarvis bol raha hai · rokne ke liye "Stop" bolein'
          : faceMood === 'listening'
            ? interimTranscript ||
              (language === 'urdu'
                ? 'سن رہا ہوں، بول کر رک جائیں یا ٹیپ کریں...'
                : language === 'hindi'
                  ? 'सुन रहा हूँ — बोलिए...'
                  : language === 'punjabi'
                    ? 'Sun reha haan — bolo ji...'
                    : language === 'english'
                      ? 'Listening — speak now...'
                      : 'Sun raha hoon — bol kar ruk jayein...')
            : faceMood === 'active'
              ? hasOpenMediaPlayer
                ? language === 'english'
                  ? `Active — say pause, replay, next song...${activeSecondsLeft > 0 ? ` · ${activeSecondsLeft}s` : ''}`
                  : language === 'urdu'
                    ? `ایکٹو · پاز، ری پلے یا اگلا گانا بولیں${activeSecondsLeft > 0 ? ` · ${activeSecondsLeft}s` : ''}`
                    : `Active — pause, replay, ya next song bolein${activeSecondsLeft > 0 ? ` · ${activeSecondsLeft}s` : ''}`
                : language === 'urdu'
                  ? `ایکٹو · کمانڈ بولیں${activeSecondsLeft > 0 ? ` · ${activeSecondsLeft}s` : ''}`
                  : language === 'hindi'
                    ? `एक्टिव · कमांड बोलें${activeSecondsLeft > 0 ? ` · ${activeSecondsLeft}s` : ''}`
                    : language === 'punjabi'
                      ? `Active · command bolo${activeSecondsLeft > 0 ? ` · ${activeSecondsLeft}s` : ''}`
                      : language === 'english'
                        ? `Active — speak your command${activeSecondsLeft > 0 ? ` · ${activeSecondsLeft}s` : ''}`
                        : `Active — apna command bolein${activeSecondsLeft > 0 ? ` · ${activeSecondsLeft}s` : ''}`
              : alwaysListen
                ? isListening
                  ? ownerVoiceLockEnabled && ownerVoiceProfile
                    ? language === 'urdu'
                      ? `ان ایکٹو · صرف ${ownerVoiceProfile.ownerName} "${userProfile.wakeWord}" بولیں`
                      : language === 'hindi'
                        ? `इनएक्टिव · सिर्फ़ ${ownerVoiceProfile.ownerName} "${userProfile.wakeWord}" बोलें`
                        : language === 'punjabi'
                          ? `Inactive · sirf ${ownerVoiceProfile.ownerName} "${userProfile.wakeWord}" bolo`
                          : language === 'english'
                            ? `Inactive · only ${ownerVoiceProfile.ownerName} say "${userProfile.wakeWord}"`
                            : `Inactive · sirf ${ownerVoiceProfile.ownerName} "${userProfile.wakeWord}" bolein`
                    : language === 'urdu'
                      ? `ان ایکٹو · ایکٹو کرنے کے لیے "${userProfile.wakeWord}" بولیں`
                      : language === 'hindi'
                        ? `इनएक्टिव · एक्टिव करने के लिए "${userProfile.wakeWord}" बोलें`
                        : language === 'punjabi'
                          ? `Inactive · active karan layi "${userProfile.wakeWord}" bolo`
                          : language === 'english'
                            ? `Inactive · say "${userProfile.wakeWord}" to activate`
                            : `Inactive · active karne ke liye "${userProfile.wakeWord}" bolein`
                  : language === 'urdu'
                    ? `شروع کرنے کے لیے جاروس پر ٹیپ کریں یا "${userProfile.wakeWord}" بولیں`
                    : language === 'hindi'
                      ? `शुरू करने के लिए जार्विस पर टैप करें या "${userProfile.wakeWord}" बोलें`
                      : language === 'punjabi'
                        ? `Shuru karan layi Jarvis te tap karo`
                        : language === 'english'
                          ? `Tap Jarvis to activate "${userProfile.wakeWord}" wake`
                          : `Mic active karne ke liye Jarvis par tap karein`
                : language === 'urdu'
                  ? `بات کرنے کے لیے جاروس پر ٹیپ کریں`
                  : language === 'hindi'
                    ? `बात करने के लिए जार्विस पर टैप करें`
                    : language === 'punjabi'
                      ? `Gall karan layi Jarvis te tap karo`
                      : language === 'english'
                        ? `Tap Jarvis to speak`
                        : `Baat karne ke liye Jarvis par tap karein`;

  const inputPlaceholder =
    language === 'urdu'
      ? 'جاروس سے پوچھیں...'
      : language === 'hindi'
        ? 'जार्विस से पूछें...'
        : language === 'punjabi'
          ? 'Punjabi vich pucho...'
          : language === 'english'
            ? 'Ask Jarvis anything...'
            : 'Jarvis se poochhein...';

  const ringingAlarm = alarms.find((a) => a.ringing);
  const activeTimer = timers.find((t) => t.running || t.finished);

  return (
    <div className="relative flex min-h-dvh flex-col justify-between bg-[#F2F6FB] dark:bg-[#030812] text-[#0F172A] dark:text-[#E2F1FF] transition-colors overflow-x-hidden">
      {/* Volumetric Hologram Lab Atmosphere (subtle cyan-gold radial depth + horizon reflection) */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-0 bg-[radial-gradient(circle_at_50%_42%,rgba(2,132,199,0.09),rgba(217,119,6,0.03)_36%,transparent_66%)] dark:bg-[radial-gradient(circle_at_50%_42%,rgba(0,216,255,0.14),rgba(251,191,36,0.05)_34%,transparent_68%)]"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-x-0 bottom-0 z-0 h-44 bg-gradient-to-t from-[#0284C7]/[0.04] dark:from-[#00D8FF]/[0.06] to-transparent"
      />

      {/* Non-intrusive Google Maps Platform Demo Quota Banner (only if quota is exceeded) */}
      {gmpQuotaExceeded && (
        <div
          data-testid="gmp-quota-banner"
          className="bg-amber-50 border-b border-amber-200 text-amber-900 px-4 py-2.5 text-xs md:text-sm text-center sticky top-0 z-50 shadow-sm"
        >
          <span>
            Google Maps Platform quota reached. If you are the app owner, visit{' '}
            <a
              href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
              target="_blank"
              rel="noopener noreferrer"
              className="underline font-semibold text-amber-950 hover:text-amber-800"
            >
              maps developer site
            </a>{' '}
            for instructions to update your account.
          </span>
        </div>
      )}

      {/* Ultra-Simple Hologram Top Bar: J.A.R.V.I.S. Brand + Single 3-Dot Settings Menu */}
      <header className="relative z-20 mx-auto flex h-16 w-full max-w-5xl items-center justify-between px-5 sm:px-8 pt-safe">
        <div className="flex items-center gap-2.5 shrink-0">
          <svg
            aria-hidden="true"
            viewBox="0 0 28 28"
            className="h-6 w-6 shrink-0 text-[#0284C7] dark:text-[#00D8FF]"
          >
            <circle
              cx="14"
              cy="14"
              r="11.5"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.4"
              strokeDasharray="10 5"
              opacity="0.7"
            />
            <circle
              cx="14"
              cy="14"
              r="7.2"
              fill="none"
              stroke="#FBBF24"
              strokeWidth="1.4"
              opacity="0.9"
            />
            <circle cx="14" cy="14" r="2.6" fill="currentColor" />
          </svg>
          <span className="font-display text-base sm:text-lg font-bold tracking-[0.22em] text-[#0F172A] dark:text-[#E8F7FF] whitespace-nowrap">
            {(userProfile.assistantName || 'Jarvis').trim().toLowerCase() === 'jarvis'
              ? 'J.A.R.V.I.S.'
              : userProfile.assistantName.toUpperCase()}
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <PWAInstallButton compact listenForGlobalTrigger />
          <button
            type="button"
            data-testid="pixel-settings-menu-btn"
            onClick={() => {
              setDrawerTab((prev) => (prev === 'memory' ? 'tools' : prev));
              setDrawerOpen(true);
            }}
            aria-label="Open Jarvis Settings and Menu"
            title="Settings & Menu"
            className="flex h-11 w-11 items-center justify-center rounded-full border border-[#0284C7]/20 dark:border-[#00D8FF]/25 bg-white/60 dark:bg-[#081526]/70 text-[#0F172A] dark:text-[#8BEBFF] hover:bg-[#0284C7]/10 dark:hover:bg-[#00D8FF]/15 transition-colors cursor-pointer"
          >
            <MoreVertical className="h-5 w-5" />
          </button>
        </div>
      </header>

      {/* Ringing Alarm Alert (only when an alarm actually rings) */}
      {ringingAlarm && (
        <div
          data-testid="ringing-alarm-banner"
          className="relative z-30 mx-auto mb-2 flex w-full max-w-lg items-center justify-between gap-3 px-4"
        >
          <div className="flex w-full flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#E5A23C] bg-white/95 dark:bg-[#19140A]/95 px-4 py-3 shadow-lg backdrop-blur-md">
            <div className="flex items-center gap-2.5 min-w-0">
              <AlarmClock className="h-5 w-5 shrink-0 animate-bounce text-[#E5A23C]" />
              <div className="min-w-0">
                <p className="text-sm font-semibold text-zinc-900 dark:text-amber-50 truncate">
                  {ringingAlarm.label}
                </p>
                <p className="font-mono text-xs tabular-nums text-[#B87716] dark:text-[#E5A23C]">
                  {formatTime12h(ringingAlarm.time24)} ({ringingAlarm.time24}) · Ringing
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                data-testid="ringing-alarm-snooze"
                onClick={() => snoozeAlarmById(ringingAlarm.id, 5)}
                className="min-h-[38px] rounded-xl border border-[#E5A23C]/60 px-3 text-xs font-semibold text-[#B87716] dark:text-[#E5A23C] hover:bg-[#E5A23C]/15 cursor-pointer"
              >
                Snooze 5m
              </button>
              <button
                type="button"
                data-testid="ringing-alarm-stop"
                onClick={() => stopAlarmById(ringingAlarm.id)}
                className="min-h-[38px] rounded-xl bg-[#E5A23C] px-4 text-xs font-semibold text-zinc-950 hover:bg-[#D4912B] cursor-pointer"
              >
                Stop
              </button>
            </div>
          </div>
        </div>
      )}

      {/* CENTER STAGE: SERENE GOOGLE PIXEL VOICE EXPERIENCE */}
      <main className="relative z-10 mx-auto flex w-full max-w-2xl flex-1 flex-col items-center justify-center px-5 py-4 text-center">
        <div className="flex flex-col items-center justify-center">
          <JarvisFace
            mood={faceMood}
            conversationMode={conversationMode}
            audioLevel={audioLevel}
            activeSecondsLeft={activeSecondsLeft}
            assistantName={userProfile.assistantName || 'Jarvis'}
            paused={drawerOpen}
            onTap={toggleSingleListen}
          />
        </div>

        {/* Clean Single-Line Holographic Status Prompt */}
        <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
          {ownerVoiceLockEnabled && ownerVoiceProfile && (
            <button
              type="button"
              data-testid="home-voice-lock-badge"
              onClick={() => openHubTab('tools')}
              title={`Owner Voice Lock Active (${ownerVoiceProfile.ownerName})`}
              aria-label={`Owner Voice Lock active for ${ownerVoiceProfile.ownerName}`}
              className="inline-flex h-6 items-center gap-1 rounded-full border border-emerald-500/35 bg-emerald-500/12 px-2 text-[11px] font-medium text-emerald-700 dark:text-emerald-300 cursor-pointer"
            >
              <Lock className="h-3 w-3" />
              <span>Owner</span>
            </button>
          )}
          <p
            data-testid="jarvis-status"
            className={`text-sm font-medium transition-colors ${
              faceMood === 'standby'
                ? 'text-[#475569] dark:text-[#7FAAC4]'
                : faceMood === 'speaking'
                  ? 'text-[#0D9488] dark:text-[#5EEAD4]'
                  : faceMood === 'thinking'
                    ? 'text-[#B45309] dark:text-[#FCD34D]'
                    : 'text-[#0284C7] dark:text-[#67E8F9]'
            }`}
          >
            {statusLine}
          </p>
          {conversationMode === 'active' && (
            <button
              type="button"
              data-testid="quick-sleep-btn"
              onClick={() => enterSleepMode(true)}
              className="rounded-full border border-[#0284C7]/25 dark:border-[#00D8FF]/30 bg-[#0284C7]/10 dark:bg-[#00D8FF]/10 px-3 py-1 text-xs font-medium text-[#0369A1] dark:text-[#7CEEFF] hover:bg-[#0284C7]/20 dark:hover:bg-[#00D8FF]/20 cursor-pointer transition-colors"
            >
              Sleep
            </button>
          )}
        </div>

        {/* Subtle Notice Only When Another Person's Voice Is Blocked */}
        {voiceLockNotice && (
          <p
            role="status"
            data-testid="voice-lock-blocked-notice"
            className="mt-2.5 inline-flex items-center gap-1.5 rounded-full border border-amber-500/35 bg-amber-500/12 px-3.5 py-1.5 text-xs font-medium text-amber-700 dark:text-amber-300"
          >
            <Lock className="h-3.5 w-3.5 shrink-0" />
            <span>{voiceLockNotice}</span>
          </p>
        )}

        {/* Latest Jarvis Holographic Glass Reply Card */}
        {latestReply && !latestError && (
          <div className="mt-5 w-full max-w-lg rounded-3xl border border-[#0284C7]/20 dark:border-[#00D8FF]/25 bg-white/85 dark:bg-[#071526]/85 px-5 py-4 text-left shadow-[0_8px_32px_rgba(2,132,199,0.08)] dark:shadow-[0_10px_38px_rgba(0,216,255,0.12)]">
            <p
              data-testid="jarvis-reply"
              className={`text-sm sm:text-[15px] leading-relaxed text-[#0F172A] dark:text-[#E6F6FF] whitespace-pre-line ${
                language === 'urdu' ? 'text-right' : 'text-left'
              }`}
              dir={language === 'urdu' ? 'rtl' : 'ltr'}
            >
              {latestReply}
            </p>
            <div className="mt-3 flex items-center justify-between border-t border-[#0284C7]/15 dark:border-[#00D8FF]/15 pt-2.5">
              <span className="text-xs font-medium text-[#475569] dark:text-[#7FAAC4]">
                {language === 'urdu'
                  ? 'اردو'
                  : language === 'hindi'
                    ? 'हिन्दी'
                    : language === 'punjabi'
                      ? 'Punjabi'
                      : language === 'english'
                        ? 'English'
                        : 'Roman Urdu'}
              </span>
              <div className="flex items-center gap-1">
                {isSpeaking ? (
                  <button
                    type="button"
                    onClick={stopSpeaking}
                    aria-label="Stop Jarvis speaking"
                    className="inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-xs font-medium text-[#DC2626] dark:text-[#FCA5A5] hover:bg-black/[0.05] dark:hover:bg-white/[0.07] cursor-pointer"
                  >
                    <Square className="h-3 w-3 fill-current" />
                    <span>Stop</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      humanVoicePlayer.unlockAudio();
                      speak(latestReply);
                    }}
                    aria-label="Listen to Jarvis reply again"
                    className="inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-xs font-medium text-[#0369A1] dark:text-[#7CEEFF] hover:bg-[#0284C7]/10 dark:hover:bg-[#00D8FF]/12 cursor-pointer"
                  >
                    <Volume2 className="h-3.5 w-3.5" />
                    <span>Listen</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleCopyReply}
                  aria-label="Copy Jarvis reply"
                  className="inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-xs font-medium text-[#475569] dark:text-[#7FAAC4] hover:bg-[#0284C7]/10 dark:hover:bg-[#00D8FF]/12 hover:text-[#0F172A] dark:hover:text-[#E6F6FF] cursor-pointer"
                >
                  {replyCopied ? (
                    <Check className="h-3.5 w-3.5 text-[#10B981]" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                  <span>{replyCopied ? 'Copied' : 'Copy'}</span>
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Direct In-App Auto-Play Song Player (Zero Tab Switch + Smart Ducking + Voice Queue!) */}
        {activeSong && (
          <SongPlayerBar
            song={activeSong}
            controlSignal={mediaControlSignal}
            ducked={mediaDucked}
            onPlaybackStateChange={setMediaActuallyPlaying}
            onNextTrack={() => {
              handleNextMedia();
            }}
            onPrevTrack={() => {
              handlePrevMedia();
            }}
            onClose={() => setActiveSong(null)}
          />
        )}

        {/* Native Phone MP3 / Movies / Gallery Player (Full Bluetooth, Ducking & Voice Controls!) */}
        {activeLocalMedia && (
          <LocalMediaPlayer
            item={activeLocalMedia}
            hasQueue={activeLocalSameKind.length > 1}
            queuePositionLabel={activeLocalQueuePos}
            controlSignal={mediaControlSignal}
            ducked={mediaDucked}
            onPlaybackStateChange={setMediaActuallyPlaying}
            onNext={() => {
              handleNextMedia();
            }}
            onPrev={() => {
              handlePrevMedia();
            }}
            onClose={() => setActiveLocalMediaId(null)}
          />
        )}

        {/* Grounded Live Web Sources (only shown when Google Search grounded the answer) */}
        {latestSources.length > 0 && !latestError && (
          <div className="mt-2.5 flex max-w-lg flex-wrap items-center justify-center gap-2">
            {latestSources.slice(0, 3).map((src, idx) => (
              <a
                key={`${src.url}-${idx}`}
                href={src.url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white/80 dark:bg-[#12161E]/80 px-2.5 py-1 text-[11px] font-medium text-zinc-600 dark:text-zinc-300 hover:border-[#E5A23C]/60 hover:text-[#E5A23C] transition-colors"
              >
                <span className="max-w-[160px] truncate">{src.title || src.url}</span>
                <ExternalLink className="h-3 w-3 shrink-0" />
              </a>
            ))}
          </div>
        )}

        {/* Active Timer micro-caption if one is running */}
        {activeTimer && (
          <p className="mt-2 font-mono text-xs tabular-nums text-zinc-500">
            {activeTimer.label} ·{' '}
            {activeTimer.finished
              ? 'Time Up!'
              : `${String(Math.floor(activeTimer.remainingSeconds / 60)).padStart(2, '0')}:${String(activeTimer.remainingSeconds % 60).padStart(2, '0')}`}
          </p>
        )}

        {/* 3-Second Cancellable Countdown Notice (only when launchBehavior === 'countdown') */}
        {pendingLaunch && (
          <div className="mt-3 flex w-full max-w-md items-center justify-between gap-3 rounded-xl border border-[#E5A23C]/40 bg-[#E5A23C]/10 px-4 py-2.5 text-xs text-zinc-800 dark:text-zinc-200">
            <span className="truncate">
              Opening <strong>{pendingLaunch.label}</strong> in 3s...
            </span>
            <button
              type="button"
              onClick={cancelPendingLaunch}
              className="rounded-lg border border-zinc-300 dark:border-zinc-700 px-2.5 py-1 text-[11px] font-semibold hover:bg-zinc-200/60 dark:hover:bg-zinc-800"
            >
              Cancel
            </button>
          </div>
        )}

        {/* Error notice (only when needed) */}
        {(latestError || micError) && (
          <div className="mt-3 flex max-w-md flex-wrap items-center justify-center gap-2 rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-2.5 text-xs text-red-600 dark:text-red-400">
            <span>{latestError || micError}</span>
            {micError && (
              <>
                <button
                  type="button"
                  data-voice-control="true"
                  onClick={async () => {
                    const ok = await permissions.requestMicPermission();
                    if (ok) {
                      setAlwaysListen(true);
                      activateHandsfreeFromGesture();
                    }
                  }}
                  className="rounded-lg bg-red-500/15 px-2.5 py-1 text-[11px] font-semibold text-red-700 dark:text-red-300 hover:bg-red-500/25 cursor-pointer"
                >
                  Allow Mic
                </button>
                <button
                  type="button"
                  onClick={() => setPermissionsOpen(true)}
                  className="rounded-lg border border-red-500/30 px-2.5 py-1 text-[11px] font-semibold text-red-700 dark:text-red-300 hover:bg-red-500/15 cursor-pointer"
                >
                  Mic Test
                </button>
                {isInIframe && (
                  <a
                    href={window.location.href}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 rounded-lg bg-[#E5A23C] px-2.5 py-1 text-[11px] font-semibold text-zinc-950 hover:bg-[#D4912B]"
                  >
                    <span>Full Tab Mein Kholein</span>
                    <ExternalLink className="h-3 w-3" />
                  </a>
                )}
              </>
            )}
          </div>
        )}

        {/* Immediate Action Card (e.g. Open YouTube / Open Camera / Call / Calculation) */}
        {latestActions.filter(
          (act) =>
            !(act.type === 'play_song' && act.params?.playedInApp && (activeSong || activeLocalMedia)) &&
            !(act.type === 'play_local_media' && act.params?.playedLocally && activeLocalMedia) &&
            !(act.type === 'media_control' && (activeSong || activeLocalMedia))
        ).length > 0 && (
          <div className="mt-3.5 w-full max-w-lg space-y-2 text-left">
            {latestActions
              .filter(
                (act) =>
                  !(act.type === 'play_song' && act.params?.playedInApp && (activeSong || activeLocalMedia)) &&
                  !(act.type === 'play_local_media' && act.params?.playedLocally && activeLocalMedia) &&
                  !(act.type === 'media_control' && (activeSong || activeLocalMedia))
              )
              .map((act, idx) => (
                <ActionCard
                  key={`${act.type}-${idx}`}
                  action={act}
                  launchBehavior={launchBehavior}
                  alarms={alarms}
                  onToggleFlashlight={applyFlashlight}
                  onTogglePocketMode={applyPocketMode}
                  onOpenCamera={openCameraNow}
                  onOpenContacts={() => openHubTab('contacts')}
                  onOpenMediaLibrary={(filter) => {
                    setMediaLibraryFilter(filter || 'all');
                    openHubTab('media');
                  }}
                  onOpenAndroidBridge={() => openHubTab('bridge')}
                  onSpeakText={speak}
                  onToggleAlarm={toggleAlarmById}
                  onDeleteAlarm={deleteAlarmById}
                  onSnoozeAlarm={snoozeAlarmById}
                  onStopAlarm={stopAlarmById}
                  onTestAlarmRing={testRingAlarmById}
                  onRequestWeatherCity={(city) => {
                    humanVoicePlayer.unlockAudio();
                    void handleCommand(`${city} ka mausam kaisa hai`, null);
                  }}
                  onRequestTimeCity={(city) => {
                    humanVoicePlayer.unlockAudio();
                    void handleCommand(`${city} mein kya time hua hai`, null);
                  }}
                />
              ))}
          </div>
        )}
      </main>

      {/* Minimal Google Pixel Bottom Command Pill (Zero Clutter) */}
      <footer className="relative z-20 mx-auto w-full max-w-lg px-4 pb-5 pt-2 pb-safe">
        {attachedImage && (
          <div className="mb-2.5 flex items-center justify-between gap-2 rounded-2xl border border-black/[0.08] dark:border-white/[0.1] bg-white dark:bg-[#1B1F27] px-3 py-2 shadow-xs">
            <div className="flex items-center gap-2.5 min-w-0">
              <img
                src={attachedImage.previewUrl}
                alt="Attached preview"
                className="h-9 w-9 rounded-xl object-cover"
              />
              <span className="text-xs text-[#444746] dark:text-[#C4C7C5] truncate">
                Photo attached — sawal likhein ya send karein
              </span>
            </div>
            <button
              type="button"
              onClick={() => setAttachedImage(null)}
              aria-label="Remove attached photo"
              className="flex h-8 w-8 items-center justify-center rounded-full text-[#5F6368] hover:bg-black/[0.06] dark:hover:bg-white/[0.08]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        <form
          onSubmit={handleTextSubmit}
          className="flex items-center gap-1 rounded-full border border-[#0284C7]/25 dark:border-[#00D8FF]/25 bg-white/90 dark:bg-[#071526]/90 p-1.5 shadow-[0_6px_26px_rgba(2,132,199,0.09)] dark:shadow-[0_0_28px_rgba(0,216,255,0.12)] focus-within:border-[#0284C7]/60 dark:focus-within:border-[#00D8FF]/60 transition-colors"
        >
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            onChange={handleImageSelected}
            className="hidden"
          />

          <button
            type="button"
            onClick={() => openCameraNow('environment')}
            aria-label="Open live phone camera"
            title="Live Camera"
            className="flex h-11 w-10 shrink-0 items-center justify-center rounded-full text-[#475569] dark:text-[#7FAAC4] hover:bg-[#0284C7]/10 dark:hover:bg-[#00D8FF]/12 hover:text-[#0284C7] dark:hover:text-[#7CEEFF] transition-colors cursor-pointer"
          >
            <Camera className="h-[18px] w-[18px]" />
          </button>

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            aria-label="Upload photo for Jarvis vision"
            title="Upload Photo"
            className="flex h-11 w-10 shrink-0 items-center justify-center rounded-full text-[#475569] dark:text-[#7FAAC4] hover:bg-[#0284C7]/10 dark:hover:bg-[#00D8FF]/12 hover:text-[#0284C7] dark:hover:text-[#7CEEFF] transition-colors cursor-pointer"
          >
            <ImagePlus className="h-[18px] w-[18px]" />
          </button>

          <input
            type="text"
            value={inputText}
            onChange={(e) => setInputText(e.target.value)}
            placeholder={inputPlaceholder}
            aria-label="Type message or command for Jarvis"
            className="min-h-[44px] min-w-0 flex-1 bg-transparent px-2 text-sm text-[#0F172A] dark:text-[#E8F7FF] placeholder:text-[#64748B] dark:placeholder:text-[#5F86A1] focus:outline-none"
          />

          <button
            type="button"
            data-voice-control="true"
            onClick={toggleSingleListen}
            aria-label={
              isRecording
                ? 'Stop recording and send voice'
                : wakeArmed
                  ? 'Stop listening'
                  : 'Speak using microphone'
            }
            title={
              isRecording
                ? 'Recording — tap again to send'
                : 'Tap to speak'
            }
            className={`flex h-11 w-10 shrink-0 items-center justify-center rounded-full transition-colors cursor-pointer ${
              isRecording
                ? 'bg-[#EF4444] text-white'
                : wakeArmed
                  ? 'bg-[#0284C7]/15 dark:bg-[#00D8FF]/20 text-[#0284C7] dark:text-[#7CEEFF]'
                  : 'text-[#475569] dark:text-[#7FAAC4] hover:bg-[#0284C7]/10 dark:hover:bg-[#00D8FF]/12 hover:text-[#0284C7] dark:hover:text-[#7CEEFF]'
            }`}
          >
            {isRecording ? (
              <Square className="h-3.5 w-3.5 fill-current" />
            ) : (
              <Mic className="h-[18px] w-[18px]" />
            )}
          </button>

          <button
            type="submit"
            disabled={(!inputText.trim() && !attachedImage) || isProcessing}
            aria-label="Send command to Jarvis"
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#0284C7] dark:bg-[#00D8FF] text-white dark:text-[#031320] hover:opacity-90 disabled:opacity-30 transition-opacity cursor-pointer"
          >
            <Send className="h-4 w-4" />
          </button>
        </form>
      </footer>

      {/* Unified Right-Side 3-Dot Hologram Settings & Hub Drawer */}
      {drawerOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Jarvis Settings and Menu"
          onClick={() => setDrawerOpen(false)}
          className="fixed inset-0 z-40 flex justify-end bg-[#02060D]/75"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="flex h-full w-full max-w-xl flex-col bg-[#F2F6FB] dark:bg-[#061120] text-[#0F172A] dark:text-[#E2F1FF] shadow-[0_0_50px_rgba(0,216,255,0.16)] border-l border-[#0284C7]/20 dark:border-[#00D8FF]/25 sm:rounded-l-3xl overflow-hidden"
          >
            {/* Drawer Header */}
            <div className="flex items-center justify-between gap-2 border-b border-[#0284C7]/15 dark:border-[#00D8FF]/15 px-5 py-4 pt-safe">
              <div className="flex items-center gap-2.5 min-w-0">
                <svg
                  aria-hidden="true"
                  viewBox="0 0 24 24"
                  className="h-5 w-5 shrink-0 text-[#0284C7] dark:text-[#00D8FF]"
                >
                  <circle
                    cx="12"
                    cy="12"
                    r="9.5"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.5"
                    strokeDasharray="8 4"
                    opacity="0.75"
                  />
                  <circle
                    cx="12"
                    cy="12"
                    r="5.5"
                    fill="none"
                    stroke="#FBBF24"
                    strokeWidth="1.5"
                  />
                  <circle cx="12" cy="12" r="2" fill="currentColor" />
                </svg>
                <h2 className="font-display text-sm sm:text-base font-semibold tracking-wider text-[#0F172A] dark:text-[#E8F7FF] truncate">
                  J.A.R.V.I.S. Settings
                </h2>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <PWAInstallButton compact />
                <button
                  type="button"
                  onClick={() => setDrawerOpen(false)}
                  aria-label="Close Jarvis Menu"
                  className="flex h-10 w-10 items-center justify-center rounded-full text-[#475569] dark:text-[#7FAAC4] hover:bg-[#0284C7]/10 dark:hover:bg-[#00D8FF]/15 cursor-pointer"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
            </div>

            {/* Hologram Quick Settings Tiles (All controls kept cleanly inside the 3-dot drawer) */}
            <div className="border-b border-[#0284C7]/15 dark:border-[#00D8FF]/15 bg-white/75 dark:bg-[#08172B]/80 px-4 py-3 space-y-2.5">
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                <button
                  type="button"
                  data-testid="drawer-wake-toggle"
                  data-voice-control="true"
                  onClick={() => {
                    if (!alwaysListen) {
                      setAlwaysListen(true);
                      activateHandsfreeFromGesture();
                    } else if (!isListening) {
                      activateHandsfreeFromGesture();
                    } else {
                      setAlwaysListen(false);
                      stopListening();
                    }
                  }}
                  className={`flex min-h-[44px] items-center gap-2 rounded-2xl border px-3 py-2 text-xs font-medium transition-colors cursor-pointer ${
                    alwaysListen && isListening
                      ? 'border-[#0284C7]/40 dark:border-[#00D8FF]/45 bg-[#E0F2FE] dark:bg-[#00D8FF]/15 text-[#0369A1] dark:text-[#7CEEFF]'
                      : alwaysListen
                        ? 'border-[#0284C7]/25 dark:border-[#00D8FF]/25 bg-[#F0F9FF] dark:bg-[#0B223B] text-[#0284C7] dark:text-[#9AEBFF]'
                        : 'border-black/[0.06] dark:border-white/[0.08] bg-black/[0.03] dark:bg-white/[0.04] text-[#475569] dark:text-[#8FB0C9]'
                  }`}
                >
                  {alwaysListen ? (
                    <Mic className="h-4 w-4 shrink-0" />
                  ) : (
                    <MicOff className="h-4 w-4 shrink-0" />
                  )}
                  <span className="truncate">
                    {alwaysListen && isListening
                      ? 'Wake Live'
                      : alwaysListen
                        ? 'Arm Wake'
                        : 'Wake Off'}
                  </span>
                </button>

                <button
                  type="button"
                  data-testid="noise-shield-toggle"
                  aria-pressed={noiseShield}
                  onClick={() => setNoiseShield((v) => !v)}
                  className={`flex min-h-[44px] items-center gap-2 rounded-2xl border px-3 py-2 text-xs font-medium transition-colors cursor-pointer ${
                    noiseShield
                      ? 'border-[#0284C7]/40 dark:border-[#00D8FF]/45 bg-[#E0F2FE] dark:bg-[#00D8FF]/15 text-[#0369A1] dark:text-[#7CEEFF]'
                      : 'border-black/[0.06] dark:border-white/[0.08] bg-black/[0.03] dark:bg-white/[0.04] text-[#475569] dark:text-[#8FB0C9]'
                  }`}
                >
                  <AudioLines className="h-4 w-4 shrink-0" />
                  <span className="truncate">
                    {noiseShield ? 'Noise Shield' : 'Filter Off'}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setVoiceReplyEnabled((v) => !v)}
                  className={`flex min-h-[44px] items-center gap-2 rounded-2xl border px-3 py-2 text-xs font-medium transition-colors cursor-pointer ${
                    voiceReplyEnabled
                      ? 'border-[#0284C7]/40 dark:border-[#00D8FF]/45 bg-[#E0F2FE] dark:bg-[#00D8FF]/15 text-[#0369A1] dark:text-[#7CEEFF]'
                      : 'border-black/[0.06] dark:border-white/[0.08] bg-black/[0.03] dark:bg-white/[0.04] text-[#475569] dark:text-[#8FB0C9]'
                  }`}
                >
                  {voiceReplyEnabled ? (
                    <Volume2 className="h-4 w-4 shrink-0" />
                  ) : (
                    <VolumeX className="h-4 w-4 shrink-0" />
                  )}
                  <span className="truncate">
                    {voiceReplyEnabled ? 'Voice ON' : 'Voice Muted'}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setDrawerOpen(false);
                    applyPocketMode(true);
                  }}
                  className="flex min-h-[44px] items-center gap-2 rounded-2xl border border-black/[0.06] dark:border-white/[0.08] bg-black/[0.03] dark:bg-white/[0.04] px-3 py-2 text-xs font-medium text-[#475569] dark:text-[#9EC1DB] hover:border-[#0284C7]/35 dark:hover:border-[#00D8FF]/35 transition-colors cursor-pointer"
                >
                  <Moon className="h-4 w-4 shrink-0" />
                  <span className="truncate">Pocket Mode</span>
                </button>

                <button
                  type="button"
                  onClick={() => setDarkMode((d) => !d)}
                  className="flex min-h-[44px] items-center gap-2 rounded-2xl border border-black/[0.06] dark:border-white/[0.08] bg-black/[0.03] dark:bg-white/[0.04] px-3 py-2 text-xs font-medium text-[#475569] dark:text-[#9EC1DB] hover:border-[#0284C7]/35 dark:hover:border-[#00D8FF]/35 transition-colors cursor-pointer"
                >
                  {darkMode ? (
                    <Sun className="h-4 w-4 shrink-0 text-[#FBBF24]" />
                  ) : (
                    <Moon className="h-4 w-4 shrink-0" />
                  )}
                  <span className="truncate">
                    {darkMode ? 'Light Theme' : 'Dark Theme'}
                  </span>
                </button>

                <button
                  type="button"
                  data-testid="drawer-permissions-btn"
                  onClick={() => setDrawerTab('permissions')}
                  className="flex min-h-[44px] items-center gap-2 rounded-2xl border border-black/[0.06] dark:border-white/[0.08] bg-black/[0.03] dark:bg-white/[0.04] px-3 py-2 text-xs font-medium text-[#475569] dark:text-[#9EC1DB] hover:border-[#0284C7]/35 dark:hover:border-[#00D8FF]/35 transition-colors cursor-pointer"
                >
                  <ShieldCheck className="h-4 w-4 shrink-0" />
                  <span className="truncate">Permissions</span>
                </button>

                <div className="col-span-2 sm:col-span-3 grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    data-testid="drawer-home-mode-btn"
                    onClick={() => {
                      setFloatingPanelOpen((prev) => {
                        const next = !prev;
                        if (next) setFloatingPanelMinimized(false);
                        return next;
                      });
                      setDrawerOpen(false);
                    }}
                    className={`flex min-h-[42px] items-center justify-between gap-2 rounded-2xl border px-3 py-2 text-xs font-medium transition-colors cursor-pointer ${
                      floatingPanelOpen
                        ? 'border-cyan-400/60 bg-cyan-500/15 text-cyan-700 dark:text-cyan-200'
                        : 'border-black/[0.06] dark:border-white/[0.08] bg-black/[0.03] dark:bg-white/[0.04] text-[#475569] dark:text-[#9EC1DB] hover:border-[#0284C7]/35 dark:hover:border-[#00D8FF]/35'
                    }`}
                  >
                    <span className="flex items-center gap-1.5 truncate">
                      <Smartphone className="h-4 w-4 shrink-0" />
                      <span className="truncate">Home Mode</span>
                    </span>
                    <span className="text-[10px] font-semibold uppercase tracking-wide opacity-80">
                      {floatingPanelOpen ? 'ON' : 'OFF'}
                    </span>
                  </button>

                  <button
                    type="button"
                    data-testid="drawer-owner-lock-tile"
                    aria-pressed={Boolean(ownerVoiceLockEnabled && ownerVoiceProfile)}
                    onClick={() => {
                      if (!ownerVoiceProfile) {
                        setDrawerTab('tools');
                      } else {
                        setOwnerVoiceLockEnabled((v) => !v);
                      }
                    }}
                    className={`flex min-h-[42px] items-center justify-between gap-2 rounded-2xl border px-3 py-2 text-xs font-medium transition-colors cursor-pointer ${
                      ownerVoiceLockEnabled && ownerVoiceProfile
                        ? 'border-emerald-500/45 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                        : 'border-black/[0.06] dark:border-white/[0.08] bg-black/[0.03] dark:bg-white/[0.04] text-[#475569] dark:text-[#9EC1DB] hover:border-[#0284C7]/35 dark:hover:border-[#00D8FF]/35'
                    }`}
                  >
                    <span className="flex items-center gap-1.5 truncate">
                      <Fingerprint className="h-4 w-4 shrink-0" />
                      <span className="truncate">
                        {ownerVoiceProfile ? ownerVoiceProfile.ownerName : 'Voice Lock'}
                      </span>
                    </span>
                    <span className="shrink-0 text-[10px] font-semibold uppercase tracking-wide opacity-80">
                      {!ownerVoiceProfile
                        ? 'Setup'
                        : ownerVoiceLockEnabled
                          ? 'Active'
                          : 'Off'}
                    </span>
                  </button>
                </div>
              </div>

              {/* 5-Language Hologram Segmented Selector */}
              <div
                role="group"
                aria-label="Conversation language"
                className="grid grid-cols-5 rounded-full border border-[#0284C7]/15 dark:border-[#00D8FF]/15 bg-black/[0.04] dark:bg-[#040B16] p-1 text-xs"
              >
                {(
                  [
                    {id: 'roman-urdu', label: 'Roman'},
                    {id: 'urdu', label: 'اردو'},
                    {id: 'hindi', label: 'हिन्दी'},
                    {id: 'punjabi', label: 'Punjabi'},
                    {id: 'english', label: 'EN'},
                  ] as Array<{id: LanguageMode; label: string}>
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setLanguage(opt.id)}
                    className={`min-h-[34px] rounded-full px-2 font-medium whitespace-nowrap transition-colors cursor-pointer ${
                      language === opt.id
                        ? 'bg-[#0284C7] dark:bg-[#00D8FF] text-white dark:text-[#031320] font-semibold'
                        : 'text-[#475569] dark:text-[#7FAAC4] hover:text-[#0F172A] dark:hover:text-[#E8F7FF]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Drawer Section Tabs (Single scrollable strip on mobile, balanced 5x2 grid on sm+) */}
            <nav
              aria-label="Jarvis Hub Sections"
              className="flex overflow-x-auto sm:grid sm:grid-cols-5 border-b border-[#0284C7]/15 dark:border-[#00D8FF]/15 bg-[#E8F0F8]/70 dark:bg-[#040C18] px-3 py-2 gap-1.5"
            >
              {(
                [
                  {id: 'tools', label: 'Settings', icon: <Sliders className="h-3.5 w-3.5 shrink-0" />},
                  {id: 'permissions', label: 'Access', icon: <ShieldCheck className="h-3.5 w-3.5 shrink-0" />},
                  {id: 'bridge', label: 'Android', icon: <Smartphone className="h-3.5 w-3.5 shrink-0" />},
                  {id: 'life', label: 'Life', icon: <Activity className="h-3.5 w-3.5 shrink-0" />},
                  {id: 'studio', label: 'Studio', icon: <Sparkles className="h-3.5 w-3.5 shrink-0" />},
                  {id: 'system', label: 'System', icon: <Cpu className="h-3.5 w-3.5 shrink-0" />},
                  {id: 'memory', label: 'Memory', icon: <Brain className="h-3.5 w-3.5 shrink-0" />},
                  {id: 'cloud', label: 'Cloud', icon: <Cloud className="h-3.5 w-3.5 shrink-0" />},
                  {id: 'media', label: 'Media', icon: <FolderOpen className="h-3.5 w-3.5 shrink-0" />},
                  {id: 'contacts', label: 'Contacts', icon: <Users className="h-3.5 w-3.5 shrink-0" />},
                ] as Array<{id: DrawerTab; label: string; icon: React.ReactNode}>
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  data-testid={`hub-tab-${tab.id}`}
                  onClick={() => setDrawerTab(tab.id)}
                  className={`flex shrink-0 min-h-[34px] items-center justify-center gap-1 rounded-full px-3 sm:px-2 text-[11px] sm:text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                    drawerTab === tab.id
                      ? 'bg-[#0284C7] dark:bg-[#00D8FF] text-white dark:text-[#031320] font-semibold'
                      : 'text-[#475569] dark:text-[#7FAAC4] hover:bg-[#0284C7]/10 dark:hover:bg-[#00D8FF]/10'
                  }`}
                >
                  {tab.icon}
                  <span className="truncate">{tab.label}</span>
                </button>
              ))}
            </nav>

            {/* Drawer Scrollable Body */}
            <div data-jarvis-scroll="true" className="flex-1 overflow-y-auto p-5">
              {drawerTab === 'memory' && (
                <MemoryVaultView
                  memories={memories}
                  messages={messages}
                  vaultStats={vaultStats}
                  onAddMemory={(fact, category) =>
                    savePermanentFact(fact, category || 'personal')
                  }
                  onDeleteMemory={(id) =>
                    setMemories((prev) => prev.filter((m) => m.id !== id))
                  }
                  onClearHistory={() => setMessages([])}
                  onBuildBackupBundle={buildBackupBundle}
                  onImportBackupBundle={handleRestoreBackupBundle}
                  onOpenCloudBackup={() => setDrawerTab('cloud')}
                />
              )}

              {drawerTab === 'cloud' && (
                <WorkspaceCloudView
                  workspaceUser={workspaceUser}
                  hasAccessToken={hasWorkspaceToken}
                  onAuthChange={(user, hasToken) => {
                    setWorkspaceUser(user);
                    setHasWorkspaceToken(hasToken);
                  }}
                  vaultCounts={{
                    memories: memories.length,
                    messages: messages.length,
                    contacts: contacts.length,
                    notes: notes.length,
                    tasks: tasks.length,
                    payloadBytes: vaultStats?.estimatedPayloadBytes ?? 0,
                  }}
                  onBuildBackupBundle={buildBackupBundle}
                  onRestoreBackupBundle={handleRestoreBackupBundle}
                  onSpeakText={(txt) => {
                    humanVoicePlayer.unlockAudio();
                    speak(txt);
                  }}
                />
              )}

              {drawerTab === 'media' && (
                <MediaLibraryView
                  items={localMedia}
                  activeItemId={activeLocalMediaId}
                  initialFilter={mediaLibraryFilter}
                  onImportFiles={handleImportLocalFiles}
                  onPickFolder={handlePickPhoneFolder}
                  onPlayItem={handlePlayLocalItem}
                  onRemoveItem={handleRemoveLocalItem}
                  onClearAll={handleClearAllLocalMedia}
                />
              )}

              {drawerTab === 'permissions' && (
                <PermissionsAccessDashboard
                  isDarkMode={darkMode}
                  micMuted={micMuted}
                  screenAnalysisActive={screenAnalysisActive}
                  onToggleMicMute={() => setMicMuted((v) => !v)}
                  onEmergencyStop={() => {
                    stopSpeaking();
                    setWhatsappWorkflow(INITIAL_WHATSAPP_WORKFLOW);
                    setScreenAnalysisActive(false);
                    setMicMuted(true);
                    setIsProcessing(false);
                  }}
                  onClearHistory={() => {
                    setMessages([]);
                    setWhatsappWorkflow(INITIAL_WHATSAPP_WORKFLOW);
                  }}
                  onLaunchFloatingPanel={() => {
                    setFloatingPanelOpen(true);
                    setFloatingPanelMinimized(false);
                    setDrawerOpen(false);
                  }}
                  onOpenAndroidSetup={() => setDrawerTab('bridge')}
                />
              )}

              {drawerTab === 'tools' && (
                <ControlsView
                  language={language}
                  deviceStatus={deviceStatus}
                  displaySettings={displaySettings}
                  userProfile={userProfile}
                  alwaysListen={alwaysListen}
                  noiseShield={noiseShield}
                  voiceReplyEnabled={voiceReplyEnabled}
                  launchBehavior={launchBehavior}
                  wakeSensitivity={wakeSensitivity}
                  conversationMode={conversationMode}
                  ownerVoiceLockEnabled={ownerVoiceLockEnabled}
                  ownerVoiceProfile={ownerVoiceProfile}
                  voiceLockStrictness={voiceLockStrictness}
                  lastVoiceVerify={lastVoiceVerify}
                  isOnline={isOnline}
                  apiHealth={apiHealth}
                  timers={timers}
                  alarms={alarms}
                  tasks={tasks}
                  notes={notes}
                  routines={routines}
                  onUpdateProfile={setUserProfile}
                  onChangeLaunchBehavior={setLaunchBehavior}
                  onChangeWakeSensitivity={setWakeSensitivity}
                  onToggleOwnerVoiceLock={setOwnerVoiceLockEnabled}
                  onChangeVoiceLockStrictness={setVoiceLockStrictness}
                  onSaveOwnerVoiceProfile={(nextProfile) => {
                    const isFresh = !ownerVoiceProfileRef.current;
                    setOwnerVoiceProfile(nextProfile);
                    setOwnerVoiceLockEnabled(true);
                    if (isFresh) {
                      setVoiceLockStrictness('strict');
                    }
                  }}
                  onDeleteOwnerVoiceProfile={() => {
                    setOwnerVoiceProfile(null);
                    setOwnerVoiceLockEnabled(false);
                  }}
                  onPauseListeningForVoiceprint={() => {
                    stopListening();
                  }}
                  onResumeListeningAfterVoiceprint={() => {
                    if (alwaysListen) {
                      void activateHandsfreeFromGesture();
                    }
                  }}
                  onEnterSleepMode={() => enterSleepMode(true)}
                  onRefreshApiHealth={() => {
                    void refreshApiHealth();
                  }}
                  onQuickCommand={(cmd) => {
                    setDrawerOpen(false);
                    humanVoicePlayer.unlockAudio();
                    void handleCommand(cmd, null);
                  }}
                  onDisplayControl={handleDisplayControl}
                  onToggleFlashlight={() => applyFlashlight('toggle')}
                  onTogglePocketMode={() => {
                    setDrawerOpen(false);
                    applyPocketMode(!deviceStatus.pocketModeOn);
                  }}
                  onToggleAlwaysListen={() => setAlwaysListen((v) => !v)}
                  onToggleNoiseShield={() => setNoiseShield((v) => !v)}
                  onToggleVoiceReply={() => setVoiceReplyEnabled((v) => !v)}
                  onVibrate={(pat) => hardware.vibrate(pat)}
                  onAddTimer={addTimer}
                  onToggleTimer={(id) =>
                    setTimers((prev) =>
                      prev.map((t) =>
                        t.id === id ? {...t, running: !t.running} : t
                      )
                    )
                  }
                  onResetTimer={(id) =>
                    setTimers((prev) =>
                      prev.map((t) =>
                        t.id === id
                          ? {
                              ...t,
                              remainingSeconds: t.totalSeconds,
                              running: false,
                              finished: false,
                            }
                          : t
                      )
                    )
                  }
                  onDeleteTimer={(id) =>
                    setTimers((prev) => prev.filter((t) => t.id !== id))
                  }
                  onAddAlarm={addAlarm}
                  onToggleAlarm={toggleAlarmById}
                  onDeleteAlarm={deleteAlarmById}
                  onSnoozeAlarm={snoozeAlarmById}
                  onStopAlarm={stopAlarmById}
                  onTestAlarmRing={testRingAlarmById}
                  onAddTask={addTask}
                  onToggleTask={(id) =>
                    setTasks((prev) =>
                      prev.map((t) => (t.id === id ? {...t, done: !t.done} : t))
                    )
                  }
                  onDeleteTask={(id) =>
                    setTasks((prev) => prev.filter((t) => t.id !== id))
                  }
                  onAddNote={addNote}
                  onDeleteNote={(id) =>
                    setNotes((prev) => prev.filter((n) => n.id !== id))
                  }
                  onRunRoutine={handleRunRoutine}
                  onTestVoice={(selectedVoice) => {
                    humanVoicePlayer.unlockAudio();
                    const addr = userProfile.userName.trim()
                      ? ` ${userProfile.userName.trim()}`
                      : '';
                    const sample =
                      language === 'urdu'
                        ? `السلام علیکم${addr}، میں جاروس ہوں، آپ کی مدد کے لیے حاضر ہوں۔`
                        : language === 'hindi'
                          ? `नमस्ते${addr}, मैं जार्विस हूँ। बताइए, आज मैं आपकी क्या मदद कर सकता हूँ?`
                          : language === 'punjabi'
                            ? `Assalam o Alaikum${addr}, main Jarvis bol reha haan. Dasso ji, ajj tuhadi ki khidmat karaan?`
                            : language === 'english'
                              ? `Hello${addr}, Jarvis here. Ready whenever you need assistance.`
                              : `Assalam o Alaikum${addr}, main Jarvis bol raha hoon. Farmaiye, aaj main aapki kya madad kar sakta hoon?`;
                    speak(sample, selectedVoice);
                  }}
                  onAddRoutine={(newR) =>
                    setRoutines((prev) => [
                      {...newR, id: `routine-custom-${Date.now()}`},
                      ...prev,
                    ])
                  }
                  onDeleteRoutine={(id) =>
                    setRoutines((prev) => prev.filter((r) => r.id !== id))
                  }
                />
              )}

              {drawerTab === 'contacts' && (
                <ContactsView
                  contacts={contacts}
                  onAddContact={(c) =>
                    setContacts((prev) => [
                      {...c, id: `c-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`},
                      ...prev,
                    ])
                  }
                  onUpdateContact={(updated) =>
                    setContacts((prev) =>
                      prev.map((c) => (c.id === updated.id ? updated : c))
                    )
                  }
                  onDeleteContact={(id) =>
                    setContacts((prev) => prev.filter((c) => c.id !== id))
                  }
                  onQuickWhatsAppCommand={(contact) => {
                    setDrawerOpen(false);
                    setInputText(`${contact.name} ko WhatsApp karo ke `);
                  }}
                />
              )}

              {drawerTab === 'life' && (
                <LifeWellnessView
                  calendarEvents={calendarEvents}
                  shoppingList={shoppingList}
                  habits={habits}
                  wellness={wellness}
                  automations={smartAutomations}
                  onAddCalendarEvent={(ev) =>
                    setCalendarEvents((prev) => [
                      {...ev, id: `cal-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`},
                      ...prev,
                    ])
                  }
                  onDeleteCalendarEvent={(id) =>
                    setCalendarEvents((prev) => prev.filter((e) => e.id !== id))
                  }
                  onAddShoppingItem={(name, qty) =>
                    setShoppingList((prev) => [
                      {
                        id: `shop-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
                        name,
                        qty,
                        checked: false,
                        createdAt: nowTimeLabel(),
                      },
                      ...prev,
                    ])
                  }
                  onToggleShoppingItem={(id) =>
                    setShoppingList((prev) =>
                      prev.map((i) => (i.id === id ? {...i, checked: !i.checked} : i))
                    )
                  }
                  onDeleteShoppingItem={(id) =>
                    setShoppingList((prev) => prev.filter((i) => i.id !== id))
                  }
                  onClearCheckedShopping={() =>
                    setShoppingList((prev) => prev.filter((i) => !i.checked))
                  }
                  onAddHabit={(title, category, targetPerDay) =>
                    setHabits((prev) => [
                      {
                        id: `hab-${Date.now()}`,
                        title,
                        category,
                        targetPerDay,
                        completedToday: 0,
                        streak: 0,
                        lastDateIso: '',
                      },
                      ...prev,
                    ])
                  }
                  onCheckInHabit={(id) =>
                    setHabits((prev) => checkInHabitOrGoal(prev, id))
                  }
                  onDeleteHabit={(id) =>
                    setHabits((prev) => prev.filter((h) => h.id !== id))
                  }
                  onLogWater={(delta) =>
                    setWellness((prev) => logWaterGlasses(prev, delta))
                  }
                  onLogSteps={(addSteps) =>
                    setWellness((prev) => logSteps(prev, addSteps))
                  }
                  onUpdateWellnessSchedule={(patch) =>
                    setWellness((prev) => ({...prev, ...patch}))
                  }
                  onAddMedication={(name, time24) =>
                    setWellness((prev) => ({
                      ...prev,
                      medicationReminders: [
                        {id: `med-${Date.now()}`, name, time24},
                        ...prev.medicationReminders,
                      ],
                    }))
                  }
                  onToggleMedicationTaken={(id) => {
                    const today = getLocalDateIso();
                    setWellness((prev) => ({
                      ...prev,
                      medicationReminders: prev.medicationReminders.map((m) =>
                        m.id === id
                          ? {
                              ...m,
                              takenDateIso: m.takenDateIso === today ? undefined : today,
                            }
                          : m
                      ),
                    }));
                  }}
                  onDeleteMedication={(id) =>
                    setWellness((prev) => ({
                      ...prev,
                      medicationReminders: prev.medicationReminders.filter(
                        (m) => m.id !== id
                      ),
                    }))
                  }
                  onToggleAutomation={(id) =>
                    setSmartAutomations((prev) =>
                      prev.map((a) => (a.id === id ? {...a, enabled: !a.enabled} : a))
                    )
                  }
                  onRunAutomation={(rule) => {
                    setDrawerOpen(false);
                    humanVoicePlayer.unlockAudio();
                    if (rule.triggerType === 'voice' && rule.triggerValue === 'morning routine') {
                      void handleCommand('start my morning routine', null);
                    } else {
                      for (const step of rule.actions) {
                        if (step.kind === 'eye_comfort') {
                          handleDisplayControl('eye_comfort_on');
                        } else if (step.kind === 'announce' && step.value) {
                          setLatestReply(step.value);
                          speak(step.value);
                        }
                      }
                    }
                  }}
                  onAddAutomation={(rule) =>
                    setSmartAutomations((prev) => [
                      {...rule, id: `custom-auto-${Date.now()}`},
                      ...prev,
                    ])
                  }
                  onDeleteAutomation={(id) =>
                    setSmartAutomations((prev) => prev.filter((a) => a.id !== id))
                  }
                />
              )}

              {drawerTab === 'studio' && (
                <ProductivityStudioView
                  language={language}
                  onSaveToNotes={addNote}
                  onSpeakText={(txt) => {
                    humanVoicePlayer.unlockAudio();
                    speak(txt);
                  }}
                  onRecordSearchHistory={(entry) =>
                    setSearchHistory((prev) => [
                      {id: `sh-${Date.now()}`, ...entry, at: Date.now()},
                      ...prev.slice(0, 59),
                    ])
                  }
                />
              )}

              {drawerTab === 'system' && (
                <DiagnosticsSecurityView
                  personality={personality}
                  responseStyle={responseStyle}
                  onChangePersonality={setPersonality}
                  onChangeResponseStyle={setResponseStyle}
                  pinLockRecord={pinLockRecord}
                  onSetPin={async (pin) => {
                    const rec = await hashPin(pin);
                    setPinLockRecord(rec);
                    setAuditLog((prev) =>
                      appendAuditLog(prev, 'pin_updated', 'App PIN updated (salted SHA-256).')
                    );
                  }}
                  onRemovePin={() => {
                    setPinLockRecord(null);
                    setIsPinLocked(false);
                    setAuditLog((prev) =>
                      appendAuditLog(prev, 'pin_updated', 'App PIN lock removed.', 'warning')
                    );
                  }}
                  onLockNow={() => {
                    setIsPinLocked(true);
                    setDrawerOpen(false);
                  }}
                  quietHours={quietHours}
                  onUpdateQuietHours={setQuietHours}
                  auditLog={auditLog}
                  onClearAuditLog={() => setAuditLog([])}
                  commandHistory={commandHistory}
                  searchHistory={searchHistory}
                  onRunCommand={(cmd) => {
                    setDrawerOpen(false);
                    humanVoicePlayer.unlockAudio();
                    void handleCommand(cmd, null);
                  }}
                  onExportRawJson={() => {
                    setAuditLog((prev) =>
                      appendAuditLog(prev, 'data_exported', 'AES-256-GCM encrypted backup exported.')
                    );
                    return JSON.stringify(buildBackupBundle());
                  }}
                  onImportDecryptedJson={async (jsonText) => {
                    const parsed = JSON.parse(jsonText) as JarvisBackupBundle;
                    await handleRestoreBackupBundle(parsed);
                  }}
                  onSelfHealRecovery={() => {
                    humanVoicePlayer.stop();
                    stopSpeaking();
                    enterSleepMode(false);
                    setLatestError(null);
                    void refreshApiHealth();
                    setAuditLog((prev) =>
                      appendAuditLog(
                        prev,
                        'system_recovery',
                        'Self-healing audio, wake cycle, and API check executed.'
                      )
                    );
                  }}
                  pcBridge={pcBridge}
                  onUpdatePcBridge={setPcBridge}
                  tasksCount={tasks.length}
                  tasksPreview={tasks.slice(0, 20).map((t) => ({title: t.title, done: t.done}))}
                  pluginEnabledMap={pluginEnabledMap}
                  onTogglePlugin={(id) =>
                    setPluginEnabledMap((prev) => ({...prev, [id]: !prev[id]}))
                  }
                />
              )}

              {drawerTab === 'bridge' && (
                <AndroidBridgeView
                  bridgeWebhookUrl={bridgeWebhookUrl}
                  onSaveBridgeWebhook={setBridgeWebhookUrl}
                  onTestBridgeWebhook={() =>
                    triggerZeroTapBridge({
                      action: 'test',
                      contactName: 'Jarvis Test',
                      message: 'Jarvis Zero-Tap Bridge Connected',
                    })
                  }
                  onEnablePocketMode={() => {
                    setDrawerOpen(false);
                    applyPocketMode(true);
                  }}
                  onRunSampleUrlCommand={(cmd) => {
                    setDrawerOpen(false);
                    if (cmd === 'flashlight_on') applyFlashlight('on');
                    else if (cmd === 'flashlight_off') applyFlashlight('off');
                    else if (cmd === 'pocket_mode') applyPocketMode(true);
                    else if (cmd === 'camera') openCameraNow('environment');
                    else if (cmd === 'listen') {
                      setAlwaysListen(true);
                      activateHandsfreeFromGesture();
                    } else if (cmd === 'song') {
                      playDirectSong('Pasoori Coke Studio official song');
                    } else if (cmd === 'call') {
                      triggerLinkNavigation(buildTelUrl('+923001234567'), false);
                    } else if (cmd === 'whatsapp') {
                      triggerLinkNavigation(
                        buildWhatsAppUrl('+923001234567', 'Assalam o Alaikum'),
                        true
                      );
                    }
                  }}
                />
              )}
            </div>
          </div>
        </div>
      )}

      {/* App PIN Lock Overlay (only rendered when user enabled a salted SHA-256 PIN) */}
      {pinLockRecord && isPinLocked && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Jarvis App PIN Unlock"
          data-testid="pin-lock-overlay"
          className="fixed inset-0 z-[95] flex items-center justify-center bg-[#030812]/95 px-5 backdrop-blur-md"
        >
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const ok = await verifyPin(pinEntry, pinLockRecord);
              if (ok) {
                setIsPinLocked(false);
                setPinEntry('');
                setPinError(null);
                setAuditLog((prev) =>
                  appendAuditLog(prev, 'pin_unlocked', 'App unlocked with verified owner PIN.')
                );
              } else {
                setPinError('Incorrect PIN. Dobara koshish karein.');
                setPinEntry('');
                setAuditLog((prev) =>
                  appendAuditLog(prev, 'pin_failed', 'Incorrect App PIN attempt.', 'warning')
                );
              }
            }}
            className="w-full max-w-xs rounded-3xl border border-[#00D8FF]/30 bg-[#071526] p-6 text-center text-[#E8F7FF] shadow-2xl space-y-4"
          >
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[#00D8FF]/15 text-[#00D8FF]">
              <Lock className="h-6 w-6" />
            </div>
            <div>
              <h2 className="font-display text-base font-bold tracking-wider">
                J.A.R.V.I.S. LOCKED
              </h2>
              <p className="mt-1 text-xs text-[#7FAAC4]">
                Enter your owner PIN to unlock assistant
              </p>
            </div>
            <input
              type="password"
              inputMode="numeric"
              autoFocus
              maxLength={8}
              value={pinEntry}
              onChange={(e) => setPinEntry(e.target.value.replace(/\D/g, ''))}
              placeholder="••••"
              className="w-full min-h-[46px] rounded-2xl border border-[#00D8FF]/30 bg-[#040B16] px-4 text-center font-mono text-lg tracking-[0.4em] text-white focus:border-[#00D8FF] focus:outline-none"
            />
            {pinError && <p className="text-xs text-red-400">{pinError}</p>}
            <button
              type="submit"
              className="w-full min-h-[44px] rounded-2xl bg-[#00D8FF] text-sm font-semibold text-[#031320] hover:opacity-90 cursor-pointer"
            >
              Unlock Jarvis
            </button>
          </form>
        </div>
      )}

      {/* Live Phone Camera Vision Scanner Modal */}
      <CameraModal
        open={cameraModalOpen}
        initialFacing={cameraFacing}
        initialQuestion={cameraInitialQuestion}
        language={language}
        commandSignal={cameraCommandSignal}
        isSpeaking={isSpeaking}
        onSpeakText={(text, lang) => {
          void speak(text, undefined, {languageOverride: lang, force: true});
        }}
        onStopSpeaking={stopSpeaking}
        onClose={() => {
          stopSpeaking();
          setCameraModalOpen(false);
          setCameraInitialQuestion('');
        }}
        onSendPhotoToJarvis={(photo, question) =>
          handleCommand(
            question || 'Is photo mein jo cheez hai use sahi se pehchan kar detail mein batao.',
            photo
          )
        }
      />

      {/* Screen Torch Fallback Overlay */}
      <ScreenTorchOverlay
        open={deviceStatus.flashlightOn && deviceStatus.flashlightMode === 'screen'}
        onClose={() => applyFlashlight('off')}
      />

      {/* AMOLED Off-Screen Pocket Mode Overlay */}
      <PocketBlackoutOverlay
        open={deviceStatus.pocketModeOn}
        wakeWord={userProfile.wakeWord}
        directListen={pocketDirectListen}
        onToggleDirectListen={() => setPocketDirectListen((v) => !v)}
        isListening={isListening}
        isRecording={isRecording}
        isTranscribing={isTranscribing}
        isProcessing={isProcessing}
        wakeArmed={wakeArmed}
        activeSecondsLeft={activeSecondsLeft}
        wakeLockActive={deviceStatus.wakeLockActive}
        audioLevel={audioLevel}
        interimTranscript={interimTranscript}
        lastReply={latestReply}
        micError={micError}
        flashlightOn={deviceStatus.flashlightOn}
        onTapTalk={triggerPocketTapTalk}
        onToggleFlashlight={() => applyFlashlight('toggle')}
        onExit={() => applyPocketMode(false)}
      />

      {/* Device Permissions Modal (Full 15-Permission Manager) */}
      <PermissionsModal
        open={permissionsOpen}
        isDarkMode={darkMode}
        micMuted={micMuted}
        screenAnalysisActive={screenAnalysisActive}
        onToggleMicMute={() => setMicMuted((v) => !v)}
        onEmergencyStop={() => {
          stopSpeaking();
          setWhatsappWorkflow(INITIAL_WHATSAPP_WORKFLOW);
          setScreenAnalysisActive(false);
          setMicMuted(true);
          setIsProcessing(false);
        }}
        onClearHistory={() => {
          setMessages([]);
          setWhatsappWorkflow(INITIAL_WHATSAPP_WORKFLOW);
        }}
        onLaunchFloatingPanel={() => {
          setFloatingPanelOpen(true);
          setFloatingPanelMinimized(false);
        }}
        onOpenAndroidSetup={() => {
          setDrawerTab('bridge');
          setDrawerOpen(true);
        }}
        onClose={() => {
          permissions.stopMicTest();
          setPermissionsOpen(false);
        }}
      />

      {/* Futuristic Draggable Floating Home Screen Panel */}
      <FloatingJarvisPanel
        open={floatingPanelOpen}
        minimized={floatingPanelMinimized}
        mood={faceMood}
        micMuted={micMuted}
        currentCommand={lastCommandDisplay}
        currentAppLabel={activeAppLabel}
        screenAnalysisActive={screenAnalysisActive}
        whatsappWorkflow={whatsappWorkflow}
        onMinimize={() => {
          setFloatingPanelMinimized(true);
          getNativeAndroidBridge()?.minimizeFloatingPanel?.();
        }}
        onExpand={() => {
          setFloatingPanelMinimized(false);
          getNativeAndroidBridge()?.expandFloatingPanel?.();
        }}
        onClose={() => {
          setFloatingPanelOpen(false);
          setFloatingPanelMinimized(false);
          getNativeAndroidBridge()?.stopFloatingPanel?.();
        }}
        onTapListen={() => {
          setMicMuted(false);
          triggerPocketTapTalk();
        }}
        onToggleMute={() => setMicMuted((v) => !v)}
        onEmergencyStop={() => {
          stopSpeaking();
          setWhatsappWorkflow(INITIAL_WHATSAPP_WORKFLOW);
          setScreenAnalysisActive(false);
          setMicMuted(true);
          setIsProcessing(false);
        }}
        onConfirmWhatsAppSend={() => {
          void handleCommand('Haan send karo', null);
        }}
        onCancelWhatsAppSend={() => {
          void handleCommand('Cancel', null);
        }}
        onSendQuickCommand={(cmd) => {
          void handleCommand(cmd, null);
        }}
        onOpenAndroidSetup={() => {
          setDrawerTab('bridge');
          setDrawerOpen(true);
        }}
      />

      <OfflineIndicator />

      {/* Live Voice Display Control Overlays (Non-blocking hardware visual layers) */}
      {displaySettings.eyeComfort && (
        <div
          aria-hidden="true"
          data-testid="display-eye-comfort-overlay"
          className="fixed inset-0 z-[89] pointer-events-none bg-amber-500/20 mix-blend-multiply transition-opacity duration-200"
        />
      )}
      {displaySettings.brightness < 100 && (
        <div
          aria-hidden="true"
          data-testid="display-dimmer-overlay"
          data-brightness={displaySettings.brightness}
          className={`fixed inset-0 z-[90] pointer-events-none bg-black transition-opacity duration-200 ${brightnessToDimmerClass(
            displaySettings.brightness
          )}`}
        />
      )}
    </div>
  );
}
