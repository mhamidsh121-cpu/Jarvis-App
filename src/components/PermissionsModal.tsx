import React from 'react';
import {ShieldCheck, X} from 'lucide-react';
import {PermissionsAccessDashboard} from './PermissionsAccessDashboard';

interface PermissionsModalProps {
  open: boolean;
  onClose: () => void;
  isDarkMode?: boolean;
  micMuted?: boolean;
  screenAnalysisActive?: boolean;
  onToggleMicMute?: () => void;
  onEmergencyStop?: () => void;
  onClearHistory?: () => void;
  onLaunchFloatingPanel?: () => void;
  onOpenAndroidSetup?: () => void;
  // Kept optional for backwards-compatible callers
  micState?: unknown;
  cameraState?: unknown;
  isChecking?: boolean;
  isRequestingMic?: boolean;
  isRequestingCamera?: boolean;
  micTesting?: boolean;
  micLevel?: number;
  lastError?: string | null;
  onRequestMic?: () => void;
  onRequestCamera?: () => void;
  onRefresh?: () => void;
  onStartMicTest?: () => void;
  onStopMicTest?: () => void;
}

export const PermissionsModal: React.FC<PermissionsModalProps> = ({
  open,
  onClose,
  isDarkMode = true,
  micMuted = false,
  screenAnalysisActive = false,
  onToggleMicMute,
  onEmergencyStop,
  onClearHistory,
  onLaunchFloatingPanel,
  onOpenAndroidSetup,
}) => {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-950/75 p-3 sm:p-5 backdrop-blur-md"
      role="dialog"
      aria-modal="true"
      aria-label="Permissions and Access"
    >
      <div
        className={`flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-3xl border shadow-2xl ${
          isDarkMode
            ? 'border-slate-800 bg-slate-950 text-slate-100'
            : 'border-slate-200 bg-slate-50 text-slate-900'
        }`}
      >
        <div
          className={`flex items-center justify-between border-b px-5 py-3.5 ${
            isDarkMode ? 'border-slate-800' : 'border-slate-200'
          }`}
        >
          <div className="flex items-center gap-2.5">
            <ShieldCheck className="w-5 h-5 text-cyan-400" />
            <h2 className="text-sm font-semibold tracking-tight">
              Permissions &amp; Access Manager
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Permissions Manager"
            className="flex h-9 w-9 items-center justify-center rounded-xl text-slate-400 transition hover:bg-slate-800/60 hover:text-white"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 sm:p-5">
          <PermissionsAccessDashboard
            isDarkMode={isDarkMode}
            micMuted={micMuted}
            screenAnalysisActive={screenAnalysisActive}
            onToggleMicMute={() => onToggleMicMute?.()}
            onEmergencyStop={() => onEmergencyStop?.()}
            onClearHistory={() => onClearHistory?.()}
            onLaunchFloatingPanel={() => {
              onClose();
              onLaunchFloatingPanel?.();
            }}
            onOpenAndroidSetup={() => {
              onClose();
              onOpenAndroidSetup?.();
            }}
          />
        </div>
      </div>
    </div>
  );
};
