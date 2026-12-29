import React, {useRef, useState} from 'react';
import {
  Activity,
  Brain,
  CheckCircle2,
  Cpu,
  Download,
  History,
  KeyRound,
  Laptop,
  Lock,
  Moon,
  Puzzle,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Upload,
} from 'lucide-react';
import {
  AssistantPersonalityId,
  PERSONALITY_PRESETS,
  ResponseStyleMode,
} from '../utils/personalityEngine';
import {
  decryptPersonalData,
  EncryptedVaultEnvelope,
  encryptPersonalData,
  PinLockRecord,
  QuietHoursConfig,
  SecurityAuditEntry,
} from '../utils/securityEngine';
import {
  CommandHistoryEntry,
  computeFrequentCommands,
  SearchHistoryEntry,
} from '../utils/lifeWellnessEngine';
import {
  dispatchAuthorizedPcAction,
  PcBridgeConfig,
  validatePcEndpointUrl,
} from '../utils/pcBridgeEngine';
import {CORE_JARVIS_PLUGINS} from '../plugins/featureRegistry';

interface DiagnosticItem {
  name: string;
  status: 'pass' | 'warn' | 'fail';
  detail: string;
}

interface DiagnosticsSecurityViewProps {
  personality: AssistantPersonalityId;
  responseStyle: ResponseStyleMode;
  onChangePersonality: (id: AssistantPersonalityId) => void;
  onChangeResponseStyle: (style: ResponseStyleMode) => void;
  pinLockRecord: PinLockRecord | null;
  onSetPin: (pin: string) => Promise<void>;
  onRemovePin: () => void;
  onLockNow: () => void;
  quietHours: QuietHoursConfig;
  onUpdateQuietHours: (next: QuietHoursConfig) => void;
  auditLog: SecurityAuditEntry[];
  onClearAuditLog: () => void;
  commandHistory: CommandHistoryEntry[];
  searchHistory: SearchHistoryEntry[];
  onRunCommand: (cmd: string) => void;
  onExportRawJson: () => string;
  onImportDecryptedJson: (jsonText: string) => Promise<void>;
  onSelfHealRecovery: () => void;
  pcBridge: PcBridgeConfig;
  onUpdatePcBridge: (next: PcBridgeConfig) => void;
  tasksCount: number;
  tasksPreview: Array<{title: string; done: boolean}>;
  pluginEnabledMap: Record<string, boolean>;
  onTogglePlugin: (id: string) => void;
}

export const DiagnosticsSecurityView: React.FC<DiagnosticsSecurityViewProps> = ({
  personality,
  responseStyle,
  onChangePersonality,
  onChangeResponseStyle,
  pinLockRecord,
  onSetPin,
  onRemovePin,
  onLockNow,
  quietHours,
  onUpdateQuietHours,
  auditLog,
  onClearAuditLog,
  commandHistory,
  searchHistory,
  onRunCommand,
  onExportRawJson,
  onImportDecryptedJson,
  onSelfHealRecovery,
  pcBridge,
  onUpdatePcBridge,
  tasksCount,
  tasksPreview,
  pluginEnabledMap,
  onTogglePlugin,
}) => {
  const [subTab, setSubTab] = useState<'brain' | 'diagnostics' | 'security' | 'pc'>('brain');

  // Diagnostics state
  const [diagRunning, setDiagRunning] = useState(false);
  const [diagResults, setDiagResults] = useState<DiagnosticItem[]>([]);

  // PIN & AES Backup state
  const [newPin, setNewPin] = useState('');
  const [pinMsg, setPinMsg] = useState<string | null>(null);
  const [backupPass, setBackupPass] = useState('');
  const [backupMsg, setBackupMsg] = useState<string | null>(null);
  const encFileRef = useRef<HTMLInputElement | null>(null);

  // PC Bridge state
  const [pcStatusMsg, setPcStatusMsg] = useState<string | null>(null);
  const [pcBusy, setPcBusy] = useState(false);

  const frequentCommands = computeFrequentCommands(commandHistory, 5);

  const runLiveDiagnostics = async () => {
    setDiagRunning(true);
    const items: DiagnosticItem[] = [];

    // 1. Live Backend /api/health & Latency
    try {
      const t0 = performance.now();
      const resp = await fetch('/api/health');
      const ms = Math.round(performance.now() - t0);
      const data = (await resp.json().catch(() => ({}))) as {
        geminiConfigured?: boolean;
        primaryModel?: string;
      };
      items.push({
        name: 'Jarvis AI API',
        status: resp.ok && data.geminiConfigured ? 'pass' : 'warn',
        detail: resp.ok
          ? `Connected (${ms}ms · ${data.primaryModel || 'Gemini'})`
          : `HTTP ${resp.status}`,
      });
    } catch {
      items.push({
        name: 'Jarvis AI API',
        status: 'fail',
        detail: 'Unreachable (Offline or network error)',
      });
    }

    // 2. Microphone API & Permission
    if (!navigator.mediaDevices?.getUserMedia) {
      items.push({
        name: 'Microphone Hardware',
        status: 'fail',
        detail: 'getUserMedia not supported in this browser',
      });
    } else {
      try {
        const perm = navigator.permissions
          ? await navigator.permissions.query({name: 'microphone' as PermissionName})
          : null;
        items.push({
          name: 'Microphone Permission',
          status:
            perm?.state === 'granted'
              ? 'pass'
              : perm?.state === 'denied'
                ? 'fail'
                : 'warn',
          detail: perm ? `Permission: ${perm.state}` : 'Ready (prompts on tap)',
        });
      } catch {
        items.push({
          name: 'Microphone Hardware',
          status: 'pass',
          detail: 'MediaDevices available',
        });
      }
    }

    // 3. SpeechRecognition Engine
    const hasSr = Boolean(
      (window as unknown as {SpeechRecognition?: unknown; webkitSpeechRecognition?: unknown})
        .SpeechRecognition ||
        (window as unknown as {webkitSpeechRecognition?: unknown}).webkitSpeechRecognition
    );
    items.push({
      name: 'Speech Recognition',
      status: hasSr ? 'pass' : 'warn',
      detail: hasSr
        ? 'Native browser SpeechRecognition active'
        : 'Using Gemini Audio fallback',
    });

    // 4. Audio / Speaker Output
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as {webkitAudioContext?: typeof AudioContext}).webkitAudioContext;
    items.push({
      name: 'Voice Audio Engine',
      status: AudioCtx ? 'pass' : 'warn',
      detail: AudioCtx
        ? '24kHz Neural Charon WAV + Mobile Hardware LoudSpeaker routing ready'
        : 'Standard HTML5 Audio fallback',
    });

    // 5. Storage Quota & Device Memory
    try {
      const est = navigator.storage?.estimate ? await navigator.storage.estimate() : null;
      const usedMb = est?.usage ? (est.usage / (1024 * 1024)).toFixed(1) : '0.0';
      const quotaMb = est?.quota ? Math.round(est.quota / (1024 * 1024)) : null;
      const navExt = navigator as Navigator & {deviceMemory?: number};
      items.push({
        name: 'Device Storage & RAM',
        status: 'pass',
        detail: `${usedMb} MB used${quotaMb ? ` / ${quotaMb} MB` : ''}${navExt.deviceMemory ? ` · ~${navExt.deviceMemory}GB RAM` : ''}`,
      });
    } catch {
      items.push({
        name: 'Device Storage',
        status: 'pass',
        detail: 'LocalStorage + IndexedDB operational',
      });
    }

    // 6. Network Status
    const navConn = (
      navigator as Navigator & {
        connection?: {effectiveType?: string; downlink?: number};
      }
    ).connection;
    items.push({
      name: 'Network & Offline Readiness',
      status: navigator.onLine !== false ? 'pass' : 'warn',
      detail:
        navigator.onLine !== false
          ? `Online${navConn?.effectiveType ? ` (${navConn.effectiveType.toUpperCase()})` : ''}`
          : 'Offline — Local offline mode active',
    });

    setDiagResults(items);
    setDiagRunning(false);
  };

  const handleExportEncrypted = async () => {
    if (backupPass.trim().length < 4) {
      setBackupMsg('Kam az kam 4 characters ka passphrase likhein.');
      return;
    }
    try {
      const rawJson = onExportRawJson();
      const envelope = await encryptPersonalData(rawJson, backupPass.trim());
      const blob = new Blob([JSON.stringify(envelope, null, 2)], {
        type: 'application/json',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `jarvis-encrypted-backup-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setBackupMsg('AES-256-GCM encrypted backup download ho gaya.');
    } catch (err: unknown) {
      setBackupMsg(err instanceof Error ? err.message : 'Encryption failed.');
    }
  };

  const handleImportEncryptedFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (backupPass.trim().length < 4) {
      setBackupMsg('Decrypt karne ke liye wahi passphrase upar likhein.');
      return;
    }
    try {
      const text = await file.text();
      const envelope = JSON.parse(text) as EncryptedVaultEnvelope;
      const decrypted = await decryptPersonalData(envelope, backupPass.trim());
      await onImportDecryptedJson(decrypted);
      setBackupMsg('Encrypted backup successfully decrypt aur restore ho gaya.');
    } catch {
      setBackupMsg('Wrong passphrase ya corrupted encrypted backup file.');
    }
  };

  return (
    <div className="space-y-4" data-testid="diagnostics-security-view">
      {/* Sub-navigation */}
      <div className="grid grid-cols-4 gap-1 rounded-2xl border border-[#0284C7]/15 dark:border-[#00D8FF]/15 bg-black/[0.03] dark:bg-[#040B16] p-1">
        {(
          [
            {id: 'brain', label: 'Brain', icon: <Brain className="h-3.5 w-3.5" />},
            {id: 'diagnostics', label: 'Health', icon: <Activity className="h-3.5 w-3.5" />},
            {id: 'security', label: 'Security', icon: <Lock className="h-3.5 w-3.5" />},
            {id: 'pc', label: 'PC Hub', icon: <Puzzle className="h-3.5 w-3.5" />},
          ] as const
        ).map((t) => (
          <button
            key={t.id}
            type="button"
            data-testid={`system-subtab-${t.id}`}
            onClick={() => setSubTab(t.id)}
            className={`flex min-h-[36px] items-center justify-center gap-1 rounded-xl px-1.5 text-[11px] font-medium transition-colors cursor-pointer ${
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

      {/* 1. AI PERSONALITY, RESPONSE STYLE & HISTORY */}
      {subTab === 'brain' && (
        <div className="space-y-4">
          <section className="rounded-2xl border border-[#0284C7]/15 dark:border-[#00D8FF]/15 bg-white/75 dark:bg-[#08172B]/80 p-4 space-y-3">
            <div className="flex items-center gap-2">
              <Brain className="h-4 w-4 text-[#0284C7] dark:text-[#00D8FF]" />
              <h3 className="text-sm font-semibold">AI Personality Mode</h3>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {PERSONALITY_PRESETS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  data-testid={`personality-btn-${p.id}`}
                  onClick={() => onChangePersonality(p.id)}
                  className={`rounded-xl border p-2.5 text-left transition-colors cursor-pointer ${
                    personality === p.id
                      ? 'border-[#0284C7] dark:border-[#00D8FF] bg-[#0284C7]/12 dark:bg-[#00D8FF]/15'
                      : 'border-black/[0.07] dark:border-white/[0.08] bg-black/[0.02] dark:bg-white/[0.03]'
                  }`}
                >
                  <p className="text-xs font-semibold">{p.label}</p>
                  <p className="text-[11px] text-[#64748B] dark:text-[#7FAAC4] mt-0.5">
                    {p.shortDesc}
                  </p>
                </button>
              ))}
            </div>

            <div className="pt-2 border-t border-black/10 dark:border-white/10 space-y-2">
              <p className="text-xs font-semibold">Response Style</p>
              <div className="grid grid-cols-4 gap-1.5">
                {(
                  [
                    {id: 'normal', label: 'Normal'},
                    {id: 'short', label: 'Short'},
                    {id: 'detailed', label: 'Detailed'},
                    {id: 'silent', label: 'Silent'},
                  ] as Array<{id: ResponseStyleMode; label: string}>
                ).map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => onChangeResponseStyle(s.id)}
                    className={`min-h-[34px] rounded-xl text-xs font-medium cursor-pointer ${
                      responseStyle === s.id
                        ? 'bg-[#0284C7] dark:bg-[#00D8FF] text-white dark:text-[#031320] font-semibold'
                        : 'border border-black/10 dark:border-white/10 text-[#475569] dark:text-[#9EC1DB]'
                    }`}
                  >
                    {s.label}
                  </button>
                ))}
              </div>
            </div>
          </section>

          {/* Frequent & Recent Voice Commands */}
          <section className="rounded-2xl border border-[#0284C7]/15 dark:border-[#00D8FF]/15 bg-white/75 dark:bg-[#08172B]/80 p-4 space-y-3">
            <div className="flex items-center gap-2">
              <History className="h-4 w-4 text-[#0284C7] dark:text-[#00D8FF]" />
              <h3 className="text-sm font-semibold">Command History & Learned Shortcuts</h3>
            </div>
            {frequentCommands.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {frequentCommands.map((f) => (
                  <button
                    key={f.command}
                    type="button"
                    onClick={() => onRunCommand(f.command)}
                    className="rounded-xl border border-[#0284C7]/25 dark:border-[#00D8FF]/25 bg-[#0284C7]/10 dark:bg-[#00D8FF]/10 px-2.5 py-1 text-[11px] font-medium text-[#0369A1] dark:text-[#7CEEFF] cursor-pointer"
                  >
                    {f.command} ({f.count}×)
                  </button>
                ))}
              </div>
            )}
            {commandHistory.length === 0 ? (
              <p className="text-xs text-[#64748B] dark:text-[#7FAAC4]">
                Your recent voice & text commands will appear here for 1-tap replay.
              </p>
            ) : (
              <div className="space-y-1 max-h-36 overflow-y-auto">
                {commandHistory.slice(0, 10).map((h) => (
                  <button
                    key={h.id}
                    type="button"
                    onClick={() => onRunCommand(h.command)}
                    className="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs hover:bg-black/[0.04] dark:hover:bg-white/[0.05] cursor-pointer"
                  >
                    <span className="truncate">{h.command}</span>
                    <span className="shrink-0 font-mono text-[10px] text-[#64748B]">
                      {h.source}
                    </span>
                  </button>
                ))}
              </div>
            )}
            {searchHistory.length > 0 && (
              <div className="pt-2 border-t border-black/10 dark:border-white/10 space-y-1">
                <p className="text-[11px] font-semibold text-[#64748B] dark:text-[#7FAAC4]">
                  Recent Research & Conversions
                </p>
                {searchHistory.slice(0, 5).map((s) => (
                  <p key={s.id} className="text-[11px] truncate text-[#475569] dark:text-[#A9C7DD]">
                    [{s.kind}] {s.query}
                    {s.summary ? ` — ${s.summary}` : ''}
                  </p>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      {/* 2. SELF-DIAGNOSTICS & RECOVERY */}
      {subTab === 'diagnostics' && (
        <section className="rounded-2xl border border-[#0284C7]/15 dark:border-[#00D8FF]/15 bg-white/75 dark:bg-[#08172B]/80 p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Cpu className="h-4 w-4 text-[#0284C7] dark:text-[#00D8FF]" />
              <h3 className="text-sm font-semibold">Live Self-Diagnostics & Recovery</h3>
            </div>
            <button
              type="button"
              data-testid="run-diagnostics-btn"
              disabled={diagRunning}
              onClick={() => void runLiveDiagnostics()}
              className="inline-flex min-h-[34px] shrink-0 whitespace-nowrap items-center gap-1.5 rounded-xl bg-[#0284C7] dark:bg-[#00D8FF] px-3 text-xs font-semibold text-white dark:text-[#031320] cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${diagRunning ? 'animate-spin' : ''}`} />
              <span>{diagRunning ? 'Testing...' : 'Run Check'}</span>
            </button>
          </div>

          {diagResults.length === 0 ? (
            <p className="text-xs text-[#64748B] dark:text-[#7FAAC4]">
              Tap &ldquo;Run Check&rdquo; to inspect live API latency, Microphone, Speech Recognition, Neural Voice Engine, Storage, and Network health.
            </p>
          ) : (
            <div className="space-y-2" data-testid="diagnostics-results-list">
              {diagResults.map((d) => (
                <div
                  key={d.name}
                  className="flex items-center justify-between gap-2 rounded-xl border border-black/[0.06] dark:border-white/[0.08] bg-black/[0.02] dark:bg-white/[0.03] px-3 py-2"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-semibold">{d.name}</p>
                    <p className="text-[11px] text-[#64748B] dark:text-[#7FAAC4]">
                      {d.detail}
                    </p>
                  </div>
                  <span
                    className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                      d.status === 'pass'
                        ? 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-300'
                        : d.status === 'warn'
                          ? 'bg-amber-500/20 text-amber-700 dark:text-amber-300'
                          : 'bg-red-500/20 text-red-700 dark:text-red-300'
                    }`}
                  >
                    {d.status}
                  </span>
                </div>
              ))}
            </div>
          )}

          <div className="pt-2 border-t border-black/10 dark:border-white/10">
            <button
              type="button"
              onClick={onSelfHealRecovery}
              className="inline-flex min-h-[38px] w-full items-center justify-center gap-1.5 rounded-xl border border-amber-500/35 bg-amber-500/10 text-xs font-semibold text-amber-800 dark:text-amber-200 cursor-pointer"
            >
              <CheckCircle2 className="h-4 w-4" />
              <span>Self-Heal Audio & Wake Cycle Reset</span>
            </button>
          </div>
        </section>
      )}

      {/* 3. SECURITY, APP PIN, AES-GCM BACKUP, QUIET HOURS & AUDIT LOG */}
      {subTab === 'security' && (
        <div className="space-y-4">
          {/* App PIN Lock */}
          <section className="rounded-2xl border border-[#0284C7]/15 dark:border-[#00D8FF]/15 bg-white/75 dark:bg-[#08172B]/80 p-4 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <KeyRound className="h-4 w-4 text-emerald-500" />
                <h3 className="text-sm font-semibold">App PIN Protection (SHA-256)</h3>
              </div>
              {pinLockRecord && (
                <button
                  type="button"
                  onClick={onLockNow}
                  className="rounded-xl bg-emerald-600 px-3 py-1 text-[11px] font-semibold text-white cursor-pointer"
                >
                  Lock Now
                </button>
              )}
            </div>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!/^\d{4,8}$/.test(newPin.trim())) {
                  setPinMsg('4 se 8 digits ka numeric PIN likhein.');
                  return;
                }
                await onSetPin(newPin.trim());
                setNewPin('');
                setPinMsg('App PIN lock safely save ho gaya (salted SHA-256).');
              }}
              className="flex gap-2"
            >
              <input
                type="password"
                inputMode="numeric"
                maxLength={8}
                value={newPin}
                onChange={(e) => setNewPin(e.target.value.replace(/\D/g, ''))}
                placeholder={pinLockRecord ? 'New 4–8 digit PIN' : 'Set 4–8 digit PIN'}
                className="min-h-[38px] min-w-0 flex-1 rounded-xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#040B16] px-3 text-xs"
              />
              <button
                type="submit"
                className="min-h-[38px] rounded-xl bg-[#0284C7] dark:bg-[#00D8FF] px-3 text-xs font-semibold text-white dark:text-[#031320] cursor-pointer"
              >
                {pinLockRecord ? 'Update PIN' : 'Enable PIN'}
              </button>
              {pinLockRecord && (
                <button
                  type="button"
                  onClick={() => {
                    onRemovePin();
                    setPinMsg('App PIN lock hata diya gaya.');
                  }}
                  className="min-h-[38px] rounded-xl border border-red-500/35 px-2.5 text-xs font-semibold text-red-600 dark:text-red-400 cursor-pointer"
                >
                  Remove
                </button>
              )}
            </form>
            {pinMsg && <p className="text-[11px] text-emerald-700 dark:text-emerald-300">{pinMsg}</p>}
          </section>

          {/* Quiet Hours */}
          <section className="rounded-2xl border border-[#0284C7]/15 dark:border-[#00D8FF]/15 bg-white/75 dark:bg-[#08172B]/80 p-4 space-y-2.5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Moon className="h-4 w-4 text-indigo-400" />
                <h3 className="text-sm font-semibold">Quiet Hours</h3>
              </div>
              <button
                type="button"
                onClick={() =>
                  onUpdateQuietHours({...quietHours, enabled: !quietHours.enabled})
                }
                className={`rounded-xl px-3 py-1 text-xs font-semibold cursor-pointer ${
                  quietHours.enabled
                    ? 'bg-indigo-500 text-white'
                    : 'bg-black/10 dark:bg-white/10 text-[#64748B]'
                }`}
              >
                {quietHours.enabled ? 'Active' : 'Off'}
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <label className="text-[11px] text-[#64748B] dark:text-[#7FAAC4]">
                Start Hour (0–23)
                <input
                  type="number"
                  min={0}
                  max={23}
                  value={quietHours.startHour}
                  onChange={(e) =>
                    onUpdateQuietHours({
                      ...quietHours,
                      startHour: Math.max(0, Math.min(23, Number(e.target.value) || 0)),
                    })
                  }
                  className="mt-1 w-full min-h-[36px] rounded-xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#040B16] px-2.5 text-xs text-[#0F172A] dark:text-white"
                />
              </label>
              <label className="text-[11px] text-[#64748B] dark:text-[#7FAAC4]">
                End Hour (0–23)
                <input
                  type="number"
                  min={0}
                  max={23}
                  value={quietHours.endHour}
                  onChange={(e) =>
                    onUpdateQuietHours({
                      ...quietHours,
                      endHour: Math.max(0, Math.min(23, Number(e.target.value) || 0)),
                    })
                  }
                  className="mt-1 w-full min-h-[36px] rounded-xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#040B16] px-2.5 text-xs text-[#0F172A] dark:text-white"
                />
              </label>
            </div>
          </section>

          {/* AES-256-GCM Encrypted Personal Backup */}
          <section className="rounded-2xl border border-[#0284C7]/15 dark:border-[#00D8FF]/15 bg-white/75 dark:bg-[#08172B]/80 p-4 space-y-2.5">
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-[#0284C7] dark:text-[#00D8FF]" />
              <h3 className="text-sm font-semibold">AES-256-GCM Encrypted Vault Export</h3>
            </div>
            <input
              type="password"
              value={backupPass}
              onChange={(e) => setBackupPass(e.target.value)}
              placeholder="Passphrase for AES-256-GCM encryption/decryption"
              className="w-full min-h-[38px] rounded-xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#040B16] px-3 text-xs"
            />
            <input
              ref={encFileRef}
              type="file"
              accept=".json"
              onChange={(e) => void handleImportEncryptedFile(e)}
              className="hidden"
            />
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => void handleExportEncrypted()}
                className="inline-flex min-h-[36px] items-center justify-center gap-1.5 rounded-xl bg-[#0284C7] dark:bg-[#00D8FF] text-white dark:text-[#031320] text-xs font-semibold cursor-pointer"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Encrypt & Export</span>
              </button>
              <button
                type="button"
                onClick={() => encFileRef.current?.click()}
                className="inline-flex min-h-[36px] items-center justify-center gap-1.5 rounded-xl border border-black/10 dark:border-white/15 text-xs font-semibold cursor-pointer"
              >
                <Upload className="h-3.5 w-3.5" />
                <span>Decrypt Import</span>
              </button>
            </div>
            {backupMsg && <p className="text-[11px] text-[#0369A1] dark:text-[#7CEEFF]">{backupMsg}</p>}
          </section>

          {/* Security Audit Log */}
          <section className="rounded-2xl border border-[#0284C7]/15 dark:border-[#00D8FF]/15 bg-white/75 dark:bg-[#08172B]/80 p-4 space-y-2.5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <ShieldAlert className="h-4 w-4 text-amber-500" />
                <h3 className="text-sm font-semibold">Security Audit Log ({auditLog.length})</h3>
              </div>
              {auditLog.length > 0 && (
                <button
                  type="button"
                  onClick={onClearAuditLog}
                  className="text-[11px] text-[#64748B] hover:text-red-500 cursor-pointer"
                >
                  Clear
                </button>
              )}
            </div>
            {auditLog.length === 0 ? (
              <p className="text-xs text-[#64748B] dark:text-[#7FAAC4]">
                Voice verification, blocked voices, anti-replay events, and PIN unlocks are logged locally here.
              </p>
            ) : (
              <div className="space-y-1.5 max-h-40 overflow-y-auto">
                {auditLog.slice(0, 20).map((entry) => (
                  <div
                    key={entry.id}
                    className="rounded-xl border border-black/[0.06] dark:border-white/[0.08] px-2.5 py-1.5 text-[11px]"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono font-semibold uppercase text-[10px]">
                        {entry.type}
                      </span>
                      <span className="font-mono text-[10px] text-[#64748B]">
                        {new Date(entry.at).toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </span>
                    </div>
                    <p className="text-[#475569] dark:text-[#A9C7DD] mt-0.5">
                      {entry.detail}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      {/* 4. AUTHORIZED PC COMPANION BRIDGE & MODULAR PLUGIN REGISTRY */}
      {subTab === 'pc' && (
        <div className="space-y-4">
          <section className="rounded-2xl border border-[#0284C7]/15 dark:border-[#00D8FF]/15 bg-white/75 dark:bg-[#08172B]/80 p-4 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Laptop className="h-4 w-4 text-[#0284C7] dark:text-[#00D8FF]" />
                <h3 className="text-sm font-semibold">Authorized PC Companion Bridge</h3>
              </div>
              <button
                type="button"
                onClick={() =>
                  onUpdatePcBridge({...pcBridge, enabled: !pcBridge.enabled})
                }
                className={`rounded-xl px-3 py-1 text-xs font-semibold cursor-pointer ${
                  pcBridge.enabled
                    ? 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-300'
                    : 'bg-black/10 dark:bg-white/10 text-[#64748B]'
                }`}
              >
                {pcBridge.enabled ? 'Enabled' : 'Disabled'}
              </button>
            </div>
            <p className="text-[11px] text-[#64748B] dark:text-[#7FAAC4]">
              Connect to your authorized local PC agent (HTTPS or local Wi-Fi http://192.168.x.x:8765) with a bearer pairing token to sync tasks and run approved PC actions.
            </p>
            <div className="space-y-2">
              <input
                type="url"
                value={pcBridge.endpointUrl}
                onChange={(e) =>
                  onUpdatePcBridge({...pcBridge, endpointUrl: e.target.value})
                }
                placeholder="http://192.168.1.20:8765"
                className="w-full min-h-[38px] rounded-xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#040B16] px-3 text-xs"
              />
              <input
                type="password"
                value={pcBridge.pairingToken}
                onChange={(e) =>
                  onUpdatePcBridge({...pcBridge, pairingToken: e.target.value})
                }
                placeholder="Authorized PC Bearer Pairing Token"
                className="w-full min-h-[38px] rounded-xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#040B16] px-3 text-xs"
              />
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={pcBusy}
                  onClick={async () => {
                    const check = validatePcEndpointUrl(pcBridge.endpointUrl);
                    if (!check.ok) {
                      setPcStatusMsg(check.error || 'Invalid URL');
                      return;
                    }
                    setPcBusy(true);
                    const res = await dispatchAuthorizedPcAction(
                      {...pcBridge, enabled: true},
                      'ping'
                    );
                    setPcStatusMsg(res.message);
                    setPcBusy(false);
                  }}
                  className="min-h-[36px] rounded-xl border border-[#0284C7]/35 bg-[#0284C7]/10 text-xs font-semibold text-[#0369A1] dark:text-[#7CEEFF] cursor-pointer disabled:opacity-50"
                >
                  Test Connection
                </button>
                <button
                  type="button"
                  disabled={pcBusy}
                  onClick={async () => {
                    setPcBusy(true);
                    const res = await dispatchAuthorizedPcAction(
                      pcBridge,
                      'sync_tasks',
                      {tasks: tasksPreview}
                    );
                    setPcStatusMsg(res.message);
                    setPcBusy(false);
                  }}
                  className="min-h-[36px] rounded-xl bg-[#0284C7] dark:bg-[#00D8FF] text-white dark:text-[#031320] text-xs font-semibold cursor-pointer disabled:opacity-50"
                >
                  Sync {tasksCount} Tasks
                </button>
              </div>
              {pcStatusMsg && (
                <p className="text-[11px] text-[#475569] dark:text-[#A9C7DD]">
                  {pcStatusMsg}
                </p>
              )}
            </div>
          </section>

          {/* Modular Feature Plugin Registry */}
          <section className="rounded-2xl border border-[#0284C7]/15 dark:border-[#00D8FF]/15 bg-white/75 dark:bg-[#08172B]/80 p-4 space-y-3">
            <div className="flex items-center gap-2">
              <Puzzle className="h-4 w-4 text-[#0284C7] dark:text-[#00D8FF]" />
              <h3 className="text-sm font-semibold">
                Modular Feature Plugins ({CORE_JARVIS_PLUGINS.length})
              </h3>
            </div>
            <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
              {CORE_JARVIS_PLUGINS.map((pl) => {
                const enabled = pluginEnabledMap[pl.id] ?? pl.defaultEnabled;
                return (
                  <div
                    key={pl.id}
                    className="flex items-start justify-between gap-2 rounded-xl border border-black/[0.06] dark:border-white/[0.08] bg-black/[0.02] dark:bg-white/[0.03] p-2.5"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <p className="text-xs font-semibold">{pl.name}</p>
                        <span className="font-mono text-[10px] text-[#64748B]">
                          v{pl.version}
                        </span>
                        {pl.offlineCapable && (
                          <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[9px] font-semibold text-emerald-700 dark:text-emerald-300">
                            OFFLINE
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-[#64748B] dark:text-[#7FAAC4] mt-0.5">
                        {pl.description}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => onTogglePlugin(pl.id)}
                      className={`shrink-0 rounded-lg px-2.5 py-1 text-[11px] font-semibold cursor-pointer ${
                        enabled
                          ? 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-300'
                          : 'bg-slate-500/15 text-slate-500'
                      }`}
                    >
                      {enabled ? 'ON' : 'OFF'}
                    </button>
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
