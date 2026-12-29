import React, {useEffect, useRef, useState} from 'react';
import {createPortal} from 'react-dom';
import {
  Check,
  ExternalLink,
  Maximize2,
  Mic,
  MicOff,
  Minimize2,
  OctagonX,
  PictureInPicture2,
  Send,
  Shield,
  Volume2,
  X,
} from 'lucide-react';
import type {JarvisMood} from '../types';
import type {WhatsAppWorkflowState} from '../utils/androidOperatorEngine';
import {useHomeScreenOverlay} from '../hooks/useHomeScreenOverlay';

interface FloatingJarvisPanelProps {
  open: boolean;
  minimized: boolean;
  mood: JarvisMood;
  micMuted: boolean;
  currentCommand: string;
  currentAppLabel: string;
  screenAnalysisActive: boolean;
  whatsappWorkflow: WhatsAppWorkflowState;
  onMinimize: () => void;
  onExpand: () => void;
  onClose: () => void;
  onTapListen: () => void;
  onToggleMute: () => void;
  onEmergencyStop: () => void;
  onConfirmWhatsAppSend: () => void;
  onCancelWhatsAppSend: () => void;
  onSendQuickCommand?: (cmd: string) => void;
  onOpenAndroidSetup?: () => void;
}

const WAVE_BAR_HEIGHTS = [32, 68, 92, 54, 86, 44, 74, 38];

export const FloatingJarvisPanel: React.FC<FloatingJarvisPanelProps> = ({
  open,
  minimized,
  mood,
  micMuted,
  currentCommand,
  currentAppLabel,
  screenAnalysisActive,
  whatsappWorkflow,
  onMinimize,
  onExpand,
  onClose,
  onTapListen,
  onToggleMute,
  onEmergencyStop,
  onConfirmWhatsAppSend,
  onCancelWhatsAppSend,
  onSendQuickCommand,
  onOpenAndroidSetup,
}) => {
  const [quickInput, setQuickInput] = useState('');
  const [pos, setPos] = useState<{x: number; y: number}>(() => ({
    x: typeof window !== 'undefined' ? Math.max(16, window.innerWidth - 336) : 20,
    y: 84,
  }));
  const dragRef = useRef<{
    dragging: boolean;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
    moved: boolean;
  }>({dragging: false, startX: 0, startY: 0, origX: 0, origY: 0, moved: false});

  const whatsappSummary =
    whatsappWorkflow.stage !== 'idle'
      ? `WhatsApp (${whatsappWorkflow.contactName || 'chat'}): ${whatsappWorkflow.messageText || whatsappWorkflow.stage}`
      : undefined;

  const {
    transport,
    pipContainer,
    osFloatingActive,
    osFloatingType,
    overlayNotice,
    launchOsHomeScreenOverlay,
    closeOsOverlay,
  } = useHomeScreenOverlay({
    open,
    minimized,
    mood,
    micMuted,
    currentCommand,
    currentAppLabel,
    whatsappStatus: whatsappSummary,
    onPiPActionListen: onTapListen,
    onClosedFromOS: () => {
      // Keep in-app panel intact if user simply docks back from OS PiP window
    },
  });

  // Clamp in-app position inside viewport on resize
  useEffect(() => {
    const clamp = () => {
      const panelWidth = minimized ? 64 : 320;
      const panelHeight = minimized ? 64 : 320;
      setPos((prev) => ({
        x: Math.min(Math.max(12, prev.x), Math.max(12, window.innerWidth - panelWidth - 12)),
        y: Math.min(Math.max(12, prev.y), Math.max(12, window.innerHeight - panelHeight - 12)),
      }));
    };
    clamp();
    window.addEventListener('resize', clamp);
    return () => window.removeEventListener('resize', clamp);
  }, [minimized]);

  if (!open) return null;

  const handlePointerDown = (e: React.PointerEvent<HTMLElement>) => {
    if ((e.target as HTMLElement).closest('button, input, form')) return;
    dragRef.current = {
      dragging: true,
      startX: e.clientX,
      startY: e.clientY,
      origX: pos.x,
      origY: pos.y,
      moved: false,
    };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLElement>) => {
    if (!dragRef.current.dragging) return;
    const dx = e.clientX - dragRef.current.startX;
    const dy = e.clientY - dragRef.current.startY;
    if (Math.abs(dx) > 4 || Math.abs(dy) > 4) {
      dragRef.current.moved = true;
    }
    const width = minimized ? 64 : 320;
    const height = minimized ? 64 : 320;
    const nextX = Math.min(
      Math.max(10, dragRef.current.origX + dx),
      Math.max(10, window.innerWidth - width - 10),
    );
    const nextY = Math.min(
      Math.max(10, dragRef.current.origY + dy),
      Math.max(10, window.innerHeight - height - 10),
    );
    setPos({x: nextX, y: nextY});
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLElement>) => {
    if (!dragRef.current.dragging) return;
    dragRef.current.dragging = false;
    try {
      (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
    } catch {
      // Ignore release errors
    }
  };

  const handleQuickSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = quickInput.trim();
    if (!trimmed) return;
    setQuickInput('');
    onSendQuickCommand?.(trimmed);
  };

  const isListening = mood === 'listening' || mood === 'active';
  const isSpeaking = mood === 'speaking';
  const isThinking = mood === 'thinking';

  const statusText = micMuted
    ? 'Microphone Muted'
    : isListening
      ? 'Listening for command…'
      : isSpeaking
        ? 'J.A.R.V.I.S. Speaking'
        : isThinking
          ? 'Processing task…'
          : 'Standby · Say "Hey Jarvis"';

  const renderPanelContent = (isInsideOsPiP: boolean) => {
    if (minimized) {
      return (
        <div
          className={
            isInsideOsPiP
              ? 'flex h-screen w-screen items-center justify-center bg-[#040B16]'
              : ''
          }
        >
          <button
            type="button"
            onClick={() => {
              if (isInsideOsPiP || !dragRef.current.moved) onExpand();
            }}
            aria-label="Expand Floating Jarvis Panel"
            className={`relative flex h-16 w-16 items-center justify-center rounded-full border-2 bg-slate-950/95 text-cyan-200 shadow-[0_12px_32px_rgba(6,182,212,0.45)] backdrop-blur-md transition hover:scale-105 ${
              isListening
                ? 'border-cyan-400'
                : isSpeaking
                  ? 'border-emerald-400'
                  : 'border-cyan-500/75'
            }`}
          >
            <span className="text-lg font-bold tracking-wider">J</span>
            <Maximize2 className="absolute -bottom-0.5 -right-0.5 h-4 w-4 rounded-full bg-cyan-500 p-0.5 text-slate-950" />
          </button>
        </div>
      );
    }

    return (
      <div
        className={`${
          isInsideOsPiP
            ? 'h-full w-full rounded-none border-0 bg-[#050E1C] p-3.5'
            : 'w-[320px] max-w-[calc(100vw-20px)] rounded-2xl border border-cyan-400/45 bg-slate-950/94 p-3.5 shadow-[0_20px_50px_rgba(2,6,23,0.78)] backdrop-blur-xl'
        } text-slate-100 select-none`}
      >
        {/* Top Header & Window Controls */}
        <div className="flex items-center justify-between gap-2 cursor-grab active:cursor-grabbing">
          <div className="flex items-center gap-2 min-w-0">
            <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-cyan-400/60 bg-cyan-500/15 text-xs font-bold text-cyan-300">
              J
            </div>
            <div className="min-w-0">
              <div className="text-[11px] font-semibold uppercase tracking-[0.14em] text-cyan-300 truncate">
                {isInsideOsPiP || osFloatingActive
                  ? 'Home Screen Active'
                  : 'Home Screen Mode'}
              </div>
              <div className="text-[11px] text-slate-400 truncate">
                App: {currentAppLabel || 'J.A.R.V.I.S.'}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={onMinimize}
              data-testid="floating-panel-minimize-btn"
              aria-label="Minimize floating panel"
              className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-300 transition hover:bg-slate-800 hover:text-white"
            >
              <Minimize2 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => {
                void closeOsOverlay();
                onClose();
              }}
              data-testid="floating-panel-close-btn"
              aria-label="Close floating panel"
              className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-300 transition hover:bg-rose-500/20 hover:text-rose-300"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* REAL OS Home Screen Pop-Out Bar (stays floating even when app is minimized!) */}
        {!isInsideOsPiP && (
          <div className="mt-2.5 flex items-center gap-1.5">
            <button
              type="button"
              data-testid="floating-popout-homescreen-btn"
              onClick={() => {
                if (osFloatingActive) {
                  void closeOsOverlay();
                } else {
                  void launchOsHomeScreenOverlay();
                }
              }}
              className={`flex-1 inline-flex min-h-[36px] items-center justify-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-[11px] font-semibold transition ${
                osFloatingActive
                  ? 'border-emerald-400/50 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/25'
                  : 'border-cyan-400/45 bg-cyan-500/15 text-cyan-200 hover:bg-cyan-500/25'
              }`}
            >
              <PictureInPicture2 className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">
                {osFloatingActive
                  ? osFloatingType === 'native-android-overlay'
                    ? 'Android Home Overlay ON'
                    : 'Floating on Home Screen (Stop)'
                  : transport.mode === 'native-android-overlay'
                    ? 'Float on Android Home Screen'
                    : 'Pop Out to Home Screen'}
              </span>
            </button>

            {transport.mode !== 'native-android-overlay' && onOpenAndroidSetup && (
              <button
                type="button"
                onClick={onOpenAndroidSetup}
                title="Install Native Android APK for permanent circular Home Screen overlay"
                className="flex min-h-[36px] items-center gap-1 rounded-xl border border-slate-700 bg-slate-900 px-2.5 text-[11px] font-medium text-slate-300 hover:border-cyan-500/50 hover:text-cyan-200"
              >
                <ExternalLink className="w-3 h-3" />
                APK
              </button>
            )}
          </div>
        )}

        {/* Live Status & Voice Waveform */}
        <div className="mt-2.5 rounded-xl border border-slate-800 bg-slate-900/80 px-3 py-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-cyan-200 flex items-center gap-1.5">
              {isSpeaking ? (
                <Volume2 className="w-3.5 h-3.5 text-emerald-400" />
              ) : (
                <Mic className={`w-3.5 h-3.5 ${micMuted ? 'text-amber-400' : 'text-cyan-400'}`} />
              )}
              {statusText}
            </span>

            <div className="flex items-end gap-0.5 h-5" aria-hidden="true">
              {WAVE_BAR_HEIGHTS.map((h, i) => (
                <span
                  key={i}
                  className={`w-1 rounded-full transition-all duration-300 ${
                    isSpeaking
                      ? 'bg-emerald-400 animate-pulse'
                      : isListening
                        ? 'bg-cyan-400 animate-pulse'
                        : 'bg-slate-600'
                  }`}
                  style={{
                    height: `${isListening || isSpeaking ? Math.max(24, h) : 24}%`,
                    animationDelay: `${i * 70}ms`,
                  }}
                />
              ))}
            </div>
          </div>

          <p className="mt-2 text-xs text-slate-200 line-clamp-2" data-testid="floating-current-command">
            {currentCommand || 'Say "WhatsApp kholo", "minimize", or tap Listen.'}
          </p>

          {screenAnalysisActive && (
            <div className="mt-1.5 flex items-center gap-1.5 text-[11px] font-medium text-amber-300">
              <Shield className="w-3.5 h-3.5" />
              Screen Analysis Active · Protected fields skipped
            </div>
          )}
        </div>

        {/* Multi-Step WhatsApp Confirmation Card */}
        {whatsappWorkflow.stage !== 'idle' && (
          <div
            data-testid="floating-whatsapp-workflow-card"
            className="mt-2.5 rounded-xl border border-emerald-500/35 bg-emerald-950/40 p-2.5 text-xs"
          >
            <div className="flex items-center justify-between text-[11px] font-semibold text-emerald-300">
              <span>WhatsApp Task · {whatsappWorkflow.stage.replace('_', ' ')}</span>
              {whatsappWorkflow.contactName && <span>To: {whatsappWorkflow.contactName}</span>}
            </div>
            {whatsappWorkflow.messageText && (
              <p className="mt-1 text-slate-200">"{whatsappWorkflow.messageText}"</p>
            )}
            {whatsappWorkflow.pendingConfirmation && (
              <div className="mt-2 flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={onConfirmWhatsAppSend}
                  data-testid="floating-confirm-whatsapp-btn"
                  className="flex-1 inline-flex items-center justify-center gap-1 rounded-lg bg-emerald-500 px-2.5 py-1.5 text-[11px] font-semibold text-slate-950 hover:bg-emerald-400"
                >
                  <Check className="w-3.5 h-3.5" />
                  Confirm Send
                </button>
                <button
                  type="button"
                  onClick={onCancelWhatsAppSend}
                  className="rounded-lg border border-slate-700 px-2.5 py-1.5 text-[11px] font-medium text-slate-300 hover:bg-slate-800"
                >
                  Cancel
                </button>
              </div>
            )}
          </div>
        )}

        {/* Quick Command Input (Works right inside OS Home Screen floating window when minimized!) */}
        {onSendQuickCommand && (
          <form onSubmit={handleQuickSubmit} className="mt-2.5 flex items-center gap-1.5">
            <input
              type="text"
              value={quickInput}
              onChange={(e) => setQuickInput(e.target.value)}
              placeholder="Command Jarvis from Home Screen…"
              data-testid="floating-quick-input"
              className="min-w-0 flex-1 rounded-xl border border-slate-700 bg-slate-900/90 px-2.5 py-1.5 text-xs text-slate-100 placeholder:text-slate-500 focus:border-cyan-400 focus:outline-none"
            />
            <button
              type="submit"
              aria-label="Send quick command"
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-cyan-500/20 text-cyan-300 hover:bg-cyan-500 hover:text-slate-950 transition"
            >
              <Send className="w-3.5 h-3.5" />
            </button>
          </form>
        )}

        {/* Quick Action Row */}
        <div className="mt-2.5 flex items-center gap-1.5">
          <button
            type="button"
            onClick={onTapListen}
            className="flex-1 inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-xl bg-cyan-500 px-3 py-2 text-xs font-semibold text-slate-950 transition hover:bg-cyan-400"
          >
            <Mic className="w-3.5 h-3.5" />
            {isListening ? 'Listening' : 'Listen'}
          </button>
          <button
            type="button"
            onClick={onToggleMute}
            aria-label={micMuted ? 'Unmute Microphone' : 'Mute Microphone'}
            className="flex min-h-[38px] min-w-[38px] items-center justify-center rounded-xl border border-slate-700 bg-slate-900 text-slate-200 transition hover:border-cyan-500/50"
          >
            {micMuted ? <MicOff className="w-3.5 h-3.5 text-amber-400" /> : <Mic className="w-3.5 h-3.5" />}
          </button>
          <button
            type="button"
            onClick={onEmergencyStop}
            data-testid="floating-emergency-stop-btn"
            aria-label="Emergency Stop"
            className="flex min-h-[38px] min-w-[38px] items-center justify-center rounded-xl bg-rose-600 text-white transition hover:bg-rose-500"
          >
            <OctagonX className="w-4 h-4" />
          </button>
        </div>

        {/* Honest Transport / Status Notice */}
        {(overlayNotice || !isInsideOsPiP) && (
          <p
            data-testid="floating-transport-hint"
            className="mt-2 text-[10px] leading-snug text-slate-400"
          >
            {overlayNotice || transport.shortHint}
          </p>
        )}
      </div>
    );
  };

  // When popped out into a REAL OS Always-On-Top Document PiP window, render directly inside that OS window!
  if (pipContainer) {
    return (
      <>
        {createPortal(renderPanelContent(true), pipContainer)}
        <div
          data-testid="floating-popout-active-pill"
          style={{left: pos.x, top: pos.y}}
          className="fixed z-[90] flex items-center gap-2 rounded-2xl border border-emerald-400/50 bg-slate-950/92 px-3 py-2 text-xs text-emerald-200 shadow-lg backdrop-blur-md"
        >
          <PictureInPicture2 className="w-4 h-4 text-emerald-400" />
          <span>Floating on Home Screen</span>
          <button
            type="button"
            onClick={() => void closeOsOverlay()}
            className="rounded-lg border border-slate-700 px-2 py-0.5 text-[11px] text-slate-200 hover:bg-slate-800"
          >
            Dock Back
          </button>
        </div>
      </>
    );
  }

  // Standard draggable floating orb / panel inside viewport (with 1-tap Pop Out to OS Home Screen)
  return (
    <div
      data-testid={minimized ? 'floating-jarvis-orb' : 'floating-jarvis-panel'}
      style={{left: pos.x, top: pos.y}}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      className="fixed z-[90] touch-none select-none"
    >
      {renderPanelContent(false)}
    </div>
  );
};
