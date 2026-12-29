/**
 * Future-Ready Modular Feature Plugin Registry for J.A.R.V.I.S.
 * Allows capabilities to be registered, inspected, enabled/disabled, and audited
 * with explicit permissions and offline flags without modifying core assistant logic.
 */

export type PluginCategory =
  | 'ai-brain'
  | 'voice'
  | 'device'
  | 'life'
  | 'internet'
  | 'automation'
  | 'productivity'
  | 'vision'
  | 'wellness'
  | 'security'
  | 'diagnostics';

export type PluginPermission =
  | 'microphone'
  | 'camera'
  | 'location'
  | 'clipboard'
  | 'notifications'
  | 'network'
  | 'storage'
  | 'android-bridge'
  | 'pc-bridge'
  | 'google-oauth';

export interface JarvisPluginDescriptor {
  id: string;
  name: string;
  description: string;
  category: PluginCategory;
  version: string;
  permissions: PluginPermission[];
  offlineCapable: boolean;
  voiceTriggers: string[];
  defaultEnabled: boolean;
}

export const CORE_JARVIS_PLUGINS: JarvisPluginDescriptor[] = [
  {
    id: 'ai-personality-brain',
    name: 'Adaptive AI Brain & Personalities',
    description:
      '7 configurable personalities, short/detailed/silent response modes, multilingual context memory, and chat summaries.',
    category: 'ai-brain',
    version: '2.0.0',
    permissions: ['network', 'storage'],
    offlineCapable: false,
    voiceTriggers: ['technical mode', 'study assistant', 'short answer mode', 'chat summarize karo'],
    defaultEnabled: true,
  },
  {
    id: 'owner-voice-security',
    name: 'Owner Voiceprint Lock & Anti-Replay',
    description:
      'Strict MFCC + Mel + Pitch speaker verification with anti-replay detection and strict single-command wake cycle.',
    category: 'voice',
    version: '2.1.0',
    permissions: ['microphone', 'storage'],
    offlineCapable: true,
    voiceTriggers: ['voice lock strict karo', 'voice lock on karo'],
    defaultEnabled: true,
  },
  {
    id: 'android-device-control',
    name: 'Phone & Android Bridge Control',
    description:
      'Calls, SMS, flashlight, alarms, timers, display controls, clipboard, share, location, storage, and native Android settings.',
    category: 'device',
    version: '2.0.0',
    permissions: ['android-bridge', 'clipboard', 'location'],
    offlineCapable: true,
    voiceTriggers: ['flashlight on karo', 'storage batao', 'clipboard read karo', 'meri location batao'],
    defaultEnabled: true,
  },
  {
    id: 'personal-life-planner',
    name: 'Personal Life, Calendar & Habits',
    description:
      'Calendar appointments, shopping lists, birthdays & important dates, daily goals, habit streaks, and morning briefing.',
    category: 'life',
    version: '1.0.0',
    permissions: ['storage', 'notifications'],
    offlineCapable: true,
    voiceTriggers: ['shopping list mein add karo', 'birthday save karo', 'daily briefing batao'],
    defaultEnabled: true,
  },
  {
    id: 'internet-intelligence',
    name: 'Live Web, News, Currency & Wikipedia',
    description:
      'Real-time web search with citations, live weather & AQI, currency converter, Wikipedia research, and search history.',
    category: 'internet',
    version: '1.1.0',
    permissions: ['network'],
    offlineCapable: false,
    voiceTriggers: ['100 dollar in pkr', 'wikipedia search', 'aaj ki khabrein'],
    defaultEnabled: true,
  },
  {
    id: 'smart-automation',
    name: 'IF-THIS-THEN-THAT Smart Automations',
    description:
      'Time-scheduled, battery-triggered, and custom voice multi-action workflows including Morning Routine.',
    category: 'automation',
    version: '1.0.0',
    permissions: ['storage', 'notifications'],
    offlineCapable: true,
    voiceTriggers: ['start my morning routine', 'focus mode', 'emergency mode'],
    defaultEnabled: true,
  },
  {
    id: 'pc-companion-bridge',
    name: 'Authorized PC Companion Control',
    description:
      'Connects to an authorized local PC companion agent with bearer token for launching apps, file search, and task sync.',
    category: 'device',
    version: '1.0.0',
    permissions: ['pc-bridge', 'network'],
    offlineCapable: false,
    voiceTriggers: ['pc sync tasks', 'pc open'],
    defaultEnabled: true,
  },
  {
    id: 'ai-productivity-studio',
    name: 'AI Productivity Studio',
    description:
      'Gemini-powered Document Writer, Email Composer, Grammar Fixer, Translator, File/PDF Summarizer, and Presentation Helper.',
    category: 'productivity',
    version: '1.0.0',
    permissions: ['network', 'storage'],
    offlineCapable: false,
    voiceTriggers: ['email likho', 'grammar theek karo', 'summarize karo'],
    defaultEnabled: true,
  },
  {
    id: 'smart-camera-vision',
    name: 'Smart Camera, OCR, QR & Barcode',
    description:
      'User-authorized live camera object recognition, document text OCR, QR code & barcode scanning, and visual Q&A.',
    category: 'vision',
    version: '1.1.0',
    permissions: ['camera', 'network'],
    offlineCapable: false,
    voiceTriggers: ['camera kholo', 'qr scan karo', 'document scan karo'],
    defaultEnabled: true,
  },
  {
    id: 'daily-wellness',
    name: 'Daily Wellness & Reminders',
    description:
      'Optional water intake log, walking goal tracker, sleep/exercise/medication reminders (non-medical lifestyle support).',
    category: 'wellness',
    version: '1.0.0',
    permissions: ['storage', 'notifications'],
    offlineCapable: true,
    voiceTriggers: ['ek glass pani add karo', 'water intake batao', 'wellness status'],
    defaultEnabled: true,
  },
  {
    id: 'security-privacy-vault',
    name: 'App PIN Lock, AES Backup & Audit Log',
    description:
      'Salted SHA-256 PIN lock, passphrase-encrypted AES-GCM memory export/import, quiet hours, and security audit log.',
    category: 'security',
    version: '1.0.0',
    permissions: ['storage'],
    offlineCapable: true,
    voiceTriggers: ['quiet hours on karo', 'app lock karo'],
    defaultEnabled: true,
  },
  {
    id: 'self-diagnostics',
    name: 'Self-Diagnostic & Recovery Engine',
    description:
      'Real live hardware/API tests for microphone, speaker TTS, speech recognition, network tier, storage, and crash recovery.',
    category: 'diagnostics',
    version: '1.0.0',
    permissions: ['microphone', 'network', 'storage'],
    offlineCapable: true,
    voiceTriggers: ['system check karo', 'diagnostics chalao'],
    defaultEnabled: true,
  },
];

export class JarvisPluginRegistry {
  private plugins = new Map<string, JarvisPluginDescriptor>();
  private enabledMap = new Map<string, boolean>();

  constructor(
    initialPlugins: JarvisPluginDescriptor[] = CORE_JARVIS_PLUGINS,
    savedEnabledState: Record<string, boolean> = {}
  ) {
    for (const p of initialPlugins) {
      this.plugins.set(p.id, p);
      this.enabledMap.set(
        p.id,
        typeof savedEnabledState[p.id] === 'boolean'
          ? savedEnabledState[p.id]
          : p.defaultEnabled
      );
    }
  }

  register(plugin: JarvisPluginDescriptor): void {
    this.plugins.set(plugin.id, plugin);
    if (!this.enabledMap.has(plugin.id)) {
      this.enabledMap.set(plugin.id, plugin.defaultEnabled);
    }
  }

  setEnabled(id: string, enabled: boolean): void {
    if (!this.plugins.has(id)) return;
    this.enabledMap.set(id, enabled);
  }

  isEnabled(id: string): boolean {
    return this.enabledMap.get(id) ?? false;
  }

  listAll(): Array<JarvisPluginDescriptor & {enabled: boolean}> {
    return Array.from(this.plugins.values()).map((p) => ({
      ...p,
      enabled: this.enabledMap.get(p.id) ?? p.defaultEnabled,
    }));
  }

  listEnabled(): JarvisPluginDescriptor[] {
    return Array.from(this.plugins.values()).filter(
      (p) => this.enabledMap.get(p.id) ?? p.defaultEnabled
    );
  }

  exportEnabledMap(): Record<string, boolean> {
    const out: Record<string, boolean> = {};
    for (const [k, v] of this.enabledMap.entries()) {
      out[k] = v;
    }
    return out;
  }
}
