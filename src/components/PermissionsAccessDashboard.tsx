import React, {useMemo, useState} from 'react';
import {
  AlertTriangle,
  BatteryCharging,
  Bell,
  BellRing,
  Bluetooth,
  Camera,
  CheckCircle2,
  Cpu,
  Eye,
  FolderOpen,
  Layers,
  MapPin,
  Mic,
  MicOff,
  MonitorSmartphone,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Sliders,
  Smartphone,
  Sparkles,
  Trash2,
  Users,
  Wifi,
  WifiOff,
} from 'lucide-react';
import {useAndroidPermissions} from '../hooks/useAndroidPermissions';
import {
  OFFLINE_ONLINE_CAPABILITIES,
} from '../utils/androidOperatorEngine';
import type {PermissionCategoryStatus, PermissionId} from '../utils/androidPermissionEngine';

interface PermissionsAccessDashboardProps {
  isDarkMode: boolean;
  micMuted: boolean;
  screenAnalysisActive: boolean;
  onToggleMicMute: () => void;
  onEmergencyStop: () => void;
  onClearHistory: () => void;
  onLaunchFloatingPanel: () => void;
  onOpenAndroidSetup: () => void;
}

type FilterKey = 'all' | PermissionCategoryStatus;

const PERMISSION_ICONS: Record<PermissionId, React.ReactNode> = {
  microphone: <Mic className="w-4 h-4" />,
  accessibility: <Eye className="w-4 h-4" />,
  floating_window: <Layers className="w-4 h-4" />,
  notifications: <Bell className="w-4 h-4" />,
  notification_listener: <BellRing className="w-4 h-4" />,
  contacts: <Users className="w-4 h-4" />,
  camera: <Camera className="w-4 h-4" />,
  gallery: <FolderOpen className="w-4 h-4" />,
  location: <MapPin className="w-4 h-4" />,
  bluetooth: <Bluetooth className="w-4 h-4" />,
  background_service: <Cpu className="w-4 h-4" />,
  battery_optimization: <BatteryCharging className="w-4 h-4" />,
  usage_access: <Smartphone className="w-4 h-4" />,
  modify_system_settings: <Sliders className="w-4 h-4" />,
  screen_capture: <MonitorSmartphone className="w-4 h-4" />,
};

export const PermissionsAccessDashboard: React.FC<PermissionsAccessDashboardProps> = ({
  isDarkMode,
  micMuted,
  screenAnalysisActive,
  onToggleMicMute,
  onEmergencyStop,
  onClearHistory,
  onLaunchFloatingPanel,
  onOpenAndroidSetup,
}) => {
  const [filter, setFilter] = useState<FilterKey>('all');
  const [showCapabilitiesMatrix, setShowCapabilitiesMatrix] = useState(false);

  const permOptions = useMemo(
    () => ({
      onLaunchInAppFloatingPanel: onLaunchFloatingPanel,
      onOpenAndroidSetup,
    }),
    [onLaunchFloatingPanel, onOpenAndroidSetup],
  );

  const {
    summary,
    envInfo,
    isRechecking,
    lastCheckedAt,
    feedbackBanner,
    testResults,
    micTesting,
    micLevel,
    recheckAllPermissions,
    requestPermission,
    runMicrophoneTest,
    runAccessibilityTest,
    runFloatingWindowTest,
    runNotificationAccessTest,
  } = useAndroidPermissions(permOptions);

  const filteredItems = useMemo(() => {
    if (filter === 'all') return summary.items;
    return summary.items.filter((item) => item.status === filter);
  }, [filter, summary.items]);

  const surface = isDarkMode
    ? 'bg-slate-900/75 border-slate-800/90 text-slate-100'
    : 'bg-white border-slate-200 text-slate-900';
  const subtleSurface = isDarkMode
    ? 'bg-slate-950/65 border-slate-800/80'
    : 'bg-slate-50 border-slate-200/90';
  const mutedText = isDarkMode ? 'text-slate-400' : 'text-slate-600';

  const checkedTimeLabel = new Date(lastCheckedAt).toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });

  return (
    <div className="space-y-4 pb-4" data-testid="permissions-access-dashboard">
      {/* Header & Overview Strip */}
      <div className={`rounded-2xl border p-4 ${surface}`}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-cyan-400">
              JARVIS · Settings · Permissions &amp; Access
            </p>
            <h3 className="mt-1 text-base font-semibold tracking-tight">
              Android &amp; Device Permission Manager
            </h3>
            <p className={`mt-1 text-xs leading-relaxed ${mutedText}`}>
              {envInfo.isNativeAndroidApk
                ? `Native Android APK detected (Android ${envInfo.androidRelease ?? ''} · API ${envInfo.sdkInt ?? ''}). Permissions are requested only when you enable each feature and verified automatically on return from Settings.`
                : 'Running in Web / PWA mode. Live browser permissions work immediately; native Android OS permissions (Accessibility, Overlay over other apps, Notification Listener, Background Wake Service) activate automatically when installed via the included J.A.R.V.I.S. Android APK.'}
            </p>
          </div>

          <button
            type="button"
            onClick={() => void recheckAllPermissions()}
            disabled={isRechecking}
            data-testid="recheck-all-permissions-btn"
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-cyan-500 px-3.5 py-2 text-xs font-semibold text-slate-950 transition hover:bg-cyan-400 disabled:opacity-60"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isRechecking ? 'animate-spin' : ''}`} />
            {isRechecking ? 'Checking…' : 'Recheck All'}
          </button>
        </div>

        {/* Clean Typographic Metric Summary (No Pill Sandwiches) */}
        <div className={`mt-4 grid grid-cols-3 gap-2 rounded-xl border p-3 ${subtleSurface}`}>
          <div>
            <div className="text-lg font-bold text-emerald-400">{summary.grantedCount} / {summary.totalCount}</div>
            <div className={`text-[11px] ${mutedText}`}>Granted / Active</div>
          </div>
          <div>
            <div className="text-lg font-bold text-amber-400">{summary.requiredMissingCount}</div>
            <div className={`text-[11px] ${mutedText}`}>Required Missing</div>
          </div>
          <div>
            <div className="text-lg font-bold text-sky-400">{summary.optionalMissingCount}</div>
            <div className={`text-[11px] ${mutedText}`}>Optional Feature</div>
          </div>
        </div>

        <div className={`mt-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px] ${mutedText}`}>
          <span>Last verified: {checkedTimeLabel}</span>
          <span>
            Mode: <strong className={isDarkMode ? 'text-slate-200' : 'text-slate-800'}>
              {envInfo.isNativeAndroidApk ? 'Native Android Bridge' : 'Web / Hybrid PWA'}
            </strong>
          </span>
        </div>

        {feedbackBanner && (
          <div
            role="status"
            className={`mt-3 rounded-xl border px-3 py-2 text-xs ${
              isDarkMode
                ? 'border-cyan-500/35 bg-cyan-500/10 text-cyan-200'
                : 'border-cyan-300 bg-cyan-50 text-cyan-900'
            }`}
          >
            {feedbackBanner}
          </div>
        )}
      </div>

      {/* 4 Dedicated Hardware & System Tests */}
      <div className={`rounded-2xl border p-4 ${surface}`}>
        <div className="flex items-center justify-between gap-2">
          <div>
            <h4 className="text-sm font-semibold">Live Verification Tests</h4>
            <p className={`text-xs ${mutedText}`}>
              Verify core hardware and Android operator permissions directly.
            </p>
          </div>
        </div>

        <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => void runMicrophoneTest()}
            data-testid="test-microphone-btn"
            className={`flex min-h-[44px] items-center justify-between rounded-xl border px-3 py-2.5 text-left text-xs font-medium transition ${
              micTesting
                ? 'border-cyan-400 bg-cyan-500/15 text-cyan-300'
                : `${subtleSurface} hover:border-cyan-500/50`
            }`}
          >
            <span className="flex items-center gap-2">
              <Mic className="w-4 h-4 text-cyan-400" />
              {micTesting ? `Listening (${micLevel}%)…` : 'Test Microphone'}
            </span>
            <span className={`text-[11px] ${mutedText}`}>{micTesting ? 'Stop' : 'Run'}</span>
          </button>

          <button
            type="button"
            onClick={runAccessibilityTest}
            data-testid="test-accessibility-btn"
            className={`flex min-h-[44px] items-center justify-between rounded-xl border px-3 py-2.5 text-left text-xs font-medium transition ${subtleSurface} hover:border-cyan-500/50`}
          >
            <span className="flex items-center gap-2">
              <Eye className="w-4 h-4 text-cyan-400" />
              Test Accessibility
            </span>
            <span className={`text-[11px] ${mutedText}`}>Check</span>
          </button>

          <button
            type="button"
            onClick={runFloatingWindowTest}
            data-testid="test-floating-window-btn"
            className={`flex min-h-[44px] items-center justify-between rounded-xl border px-3 py-2.5 text-left text-xs font-medium transition ${subtleSurface} hover:border-cyan-500/50`}
          >
            <span className="flex items-center gap-2">
              <Layers className="w-4 h-4 text-cyan-400" />
              Test Floating Window
            </span>
            <span className={`text-[11px] ${mutedText}`}>Launch</span>
          </button>

          <button
            type="button"
            onClick={runNotificationAccessTest}
            data-testid="test-notification-access-btn"
            className={`flex min-h-[44px] items-center justify-between rounded-xl border px-3 py-2.5 text-left text-xs font-medium transition ${subtleSurface} hover:border-cyan-500/50`}
          >
            <span className="flex items-center gap-2">
              <BellRing className="w-4 h-4 text-cyan-400" />
              Test Notification Access
            </span>
            <span className={`text-[11px] ${mutedText}`}>Verify</span>
          </button>
        </div>

        {/* Live Audio Meter Bar while testing microphone */}
        {micTesting && (
          <div className="mt-3">
            <div className="h-2 w-full overflow-hidden rounded-full bg-slate-800">
              <div
                className="h-full bg-gradient-to-r from-cyan-400 to-emerald-400 transition-all duration-75"
                style={{width: `${Math.max(4, micLevel)}%`}}
              />
            </div>
          </div>
        )}

        {/* Render recent test results honestly */}
        {Object.values(testResults).length > 0 && (
          <div className="mt-3 space-y-1.5">
            {Object.values(testResults).map(
              (res) =>
                res && (
                  <div
                    key={res.id}
                    data-testid={`test-result-${res.id}`}
                    className={`flex items-start gap-2 rounded-xl border px-3 py-2 text-xs ${
                      res.ok
                        ? isDarkMode
                          ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-200'
                          : 'border-emerald-300 bg-emerald-50 text-emerald-900'
                        : isDarkMode
                          ? 'border-amber-500/35 bg-amber-500/10 text-amber-200'
                          : 'border-amber-300 bg-amber-50 text-amber-900'
                    }`}
                  >
                    {res.ok ? (
                      <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-400" />
                    ) : (
                      <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-400" />
                    )}
                    <span>{res.detail}</span>
                  </div>
                ),
            )}
          </div>
        )}
      </div>

      {/* Missing Permission Impact Warning + Working vs Unavailable Feature Breakdown */}
      <div className={`rounded-2xl border p-4 ${surface}`}>
        <div className="flex items-center justify-between gap-2">
          <h4 className="text-sm font-semibold">Feature Availability Breakdown</h4>
          <button
            type="button"
            onClick={() => setShowCapabilitiesMatrix((v) => !v)}
            className="text-xs font-medium text-cyan-400 hover:underline"
          >
            {showCapabilitiesMatrix ? 'Hide Offline/Online Matrix' : 'Offline vs. Online'}
          </button>
        </div>

        <div className="mt-3 grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
          <div className={`rounded-xl border p-3 ${subtleSurface}`}>
            <div className="font-semibold text-emerald-400 flex items-center gap-1.5">
              <CheckCircle2 className="w-3.5 h-3.5" />
              Ready &amp; Working ({summary.workingFeatures.length})
            </div>
            <ul className={`mt-2 space-y-1 ${mutedText}`}>
              {summary.workingFeatures.slice(0, 6).map((feat) => (
                <li key={feat}>· {feat}</li>
              ))}
              {summary.workingFeatures.length === 0 && (
                <li>· Grant Microphone or Camera above to enable live features.</li>
              )}
            </ul>
          </div>

          <div className={`rounded-xl border p-3 ${subtleSurface}`}>
            <div className="font-semibold text-amber-400 flex items-center gap-1.5">
              <AlertTriangle className="w-3.5 h-3.5" />
              Unavailable Until Enabled ({summary.unavailableFeatures.length})
            </div>
            <ul className={`mt-2 space-y-1 ${mutedText}`}>
              {summary.unavailableFeatures.slice(0, 6).map((item) => (
                <li key={`${item.missingPermission}-${item.feature}`}>
                  · {item.feature}{' '}
                  <span className="opacity-75">({item.missingPermission})</span>
                </li>
              ))}
              {summary.unavailableFeatures.length === 0 && (
                <li>· All 15 permissions are active.</li>
              )}
            </ul>
          </div>
        </div>

        {showCapabilitiesMatrix && (
          <div className={`mt-3 rounded-xl border p-3 ${subtleSurface}`}>
            <p className="text-xs font-semibold mb-2">Offline vs. Online Capabilities</p>
            <div className="space-y-1.5 text-xs">
              {OFFLINE_ONLINE_CAPABILITIES.map((row) => (
                <div key={row.capability} className="flex items-start justify-between gap-2">
                  <span>{row.capability}</span>
                  <span
                    className={`shrink-0 inline-flex items-center gap-1 font-medium ${
                      row.offline ? 'text-emerald-400' : 'text-sky-400'
                    }`}
                  >
                    {row.offline ? <WifiOff className="w-3 h-3" /> : <Wifi className="w-3 h-3" />}
                    {row.offline ? 'Offline' : 'Online'}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Filter Tabs for All 15 Permissions */}
      <div className="flex flex-wrap items-center gap-1.5">
        {(
          [
            {id: 'all', label: `All (${summary.totalCount})`},
            {id: 'required_not_granted', label: `Required Missing (${summary.requiredMissingCount})`},
            {id: 'optional_permission', label: `Optional (${summary.optionalMissingCount})`},
            {id: 'granted', label: `Granted (${summary.grantedCount})`},
          ] as Array<{id: FilterKey; label: string}>
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setFilter(tab.id)}
            className={`min-h-[36px] rounded-lg px-3 py-1.5 text-xs font-medium transition ${
              filter === tab.id
                ? 'bg-cyan-500 text-slate-950 font-semibold'
                : isDarkMode
                  ? 'bg-slate-900 text-slate-300 border border-slate-800 hover:border-slate-700'
                  : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-50'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* All 15 Permissions List */}
      <div className="space-y-2.5" data-testid="permissions-list">
        {filteredItems.map((item) => {
          const statusColor =
            item.status === 'granted'
              ? 'text-emerald-400'
              : item.status === 'required_not_granted'
                ? 'text-amber-400'
                : 'text-sky-400';

          const statusCategoryLabel =
            item.status === 'granted'
              ? 'Granted'
              : item.status === 'required_not_granted'
                ? 'Required · Not Granted'
                : 'Optional Feature';

          return (
            <div
              key={item.def.id}
              data-testid={`permission-row-${item.def.id}`}
              className={`rounded-2xl border p-3.5 transition ${surface}`}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-3 min-w-0">
                  <div
                    className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border ${subtleSurface} ${statusColor}`}
                  >
                    {PERMISSION_ICONS[item.def.id]}
                  </div>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                      <span className="text-sm font-semibold">
                        {item.def.order}. {item.def.title}
                      </span>
                      <span className={`text-[11px] font-semibold ${statusColor}`}>
                        {item.displayBadge}
                      </span>
                      <span className={`text-[11px] ${mutedText}`}>
                        · {statusCategoryLabel}
                      </span>
                    </div>
                    <p className={`mt-1 text-xs leading-relaxed ${mutedText}`}>
                      {item.def.reason}
                    </p>
                    <p className={`mt-1 text-[11px] ${mutedText}`}>
                      {envInfo.isNativeAndroidApk ? item.def.minSdkNote : item.def.webNote}
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => void requestPermission(item.def.id)}
                  data-testid={`enable-permission-${item.def.id}`}
                  className={`shrink-0 min-h-[38px] rounded-xl px-3 py-1.5 text-xs font-semibold transition ${
                    item.isGranted
                      ? isDarkMode
                        ? 'border border-emerald-500/30 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20'
                        : 'border border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                      : 'bg-cyan-500 text-slate-950 hover:bg-cyan-400'
                  }`}
                >
                  {item.actionLabel}
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {/* Security & Privacy Controls */}
      <div className={`rounded-2xl border p-4 ${surface}`}>
        <div className="flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 text-emerald-400" />
          <h4 className="text-sm font-semibold">Security &amp; Privacy Controls</h4>
        </div>
        <p className={`mt-1 text-xs leading-relaxed ${mutedText}`}>
          Jarvis never bypasses lockscreens, biometric verification, OTP codes, or financial payment
          confirmations. Sensitive messaging actions always require recipient &amp; message confirmation.
        </p>

        <div className={`mt-3 rounded-xl border px-3 py-2 text-xs flex items-center justify-between ${subtleSurface}`}>
          <span className="flex items-center gap-2">
            <Sparkles className="w-3.5 h-3.5 text-cyan-400" />
            Screen Analysis Privacy Indicator
          </span>
          <span className={screenAnalysisActive ? 'font-semibold text-amber-400' : mutedText}>
            {screenAnalysisActive ? 'Active (Reading Screen)' : 'Idle (Not Reading)'}
          </span>
        </div>

        <div className="mt-3 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={onEmergencyStop}
            data-testid="security-emergency-stop-btn"
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-rose-600 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-rose-500"
          >
            <ShieldAlert className="w-3.5 h-3.5" />
            Emergency Stop
          </button>

          <button
            type="button"
            onClick={onToggleMicMute}
            className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-semibold transition ${subtleSurface}`}
          >
            {micMuted ? <MicOff className="w-3.5 h-3.5 text-amber-400" /> : <Mic className="w-3.5 h-3.5 text-cyan-400" />}
            {micMuted ? 'Unmute Mic' : 'Mute Mic'}
          </button>

          <button
            type="button"
            onClick={onClearHistory}
            className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-semibold transition ${subtleSurface}`}
          >
            <Trash2 className="w-3.5 h-3.5 text-rose-400" />
            Clear Assistant History
          </button>
        </div>
      </div>
    </div>
  );
};
