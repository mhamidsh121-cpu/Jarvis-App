import React, {useEffect, useState} from 'react';
import {
  ExternalLink,
  Flashlight,
  Radio,
  Sun,
} from 'lucide-react';

interface PocketBlackoutOverlayProps {
  open: boolean;
  wakeWord: string;
  directListen: boolean;
  onToggleDirectListen: () => void;
  isListening: boolean;
  isRecording: boolean;
  isTranscribing: boolean;
  isProcessing: boolean;
  wakeArmed: boolean;
  activeSecondsLeft: number;
  wakeLockActive: boolean;
  audioLevel: number;
  interimTranscript: string;
  lastReply: string;
  micError: string | null;
  flashlightOn: boolean;
  onTapTalk: () => void;
  onToggleFlashlight: () => void;
  onExit: () => void;
}

export const PocketBlackoutOverlay: React.FC<PocketBlackoutOverlayProps> = ({
  open,
  wakeWord,
  directListen,
  onToggleDirectListen,
  isListening,
  isRecording,
  isTranscribing,
  isProcessing,
  wakeArmed,
  activeSecondsLeft,
  wakeLockActive,
  interimTranscript,
  lastReply,
  micError,
  flashlightOn,
  onTapTalk,
  onToggleFlashlight,
  onExit,
}) => {
  const [clock, setClock] = useState('');

  useEffect(() => {
    if (!open) return;
    const updateClock = () => {
      setClock(
        new Date().toLocaleTimeString([], {
          hour: '2-digit',
          minute: '2-digit',
          hour12: true,
        })
      );
    };
    updateClock();
    const id = window.setInterval(updateClock, 15000);
    return () => window.clearInterval(id);
  }, [open]);

  if (!open) return null;

  const isAwake = wakeArmed || isRecording || isProcessing || isTranscribing;

  const statusHeadline = isTranscribing || isProcessing
    ? 'Jarvis jawab taiyar kar raha hai...'
    : isRecording
      ? 'Sun raha hoon, farmaiye...'
      : wakeArmed
        ? `Jarvis active · ${activeSecondsLeft}s`
        : isListening
          ? directListen
            ? 'Off-Screen Direct Listen ON'
            : `"${wakeWord}" bolein`
          : 'Kahin bhi tap karein';

  return (
    <div
      onClick={onTapTalk}
      role="dialog"
      aria-label="Jarvis Off-Screen Pocket Mode"
      className="fixed inset-0 z-50 flex flex-col items-center justify-between bg-black px-6 py-10 text-zinc-500 select-none"
    >
      {/* Dim Clock */}
      <div className="flex flex-col items-center text-center pt-2">
        <p className="font-mono text-5xl font-light tracking-tight tabular-nums text-zinc-600">
          {clock}
        </p>
        <p className="mt-2 text-xs text-zinc-700">
          Off-Screen Mode · {wakeLockActive ? 'Wake Lock Active' : 'AMOLED Blackout'}
        </p>
      </div>

      {/* Ultra-minimal dim Jarvis eyes — pitch black when standby, warm amber only when woken */}
      <div className="flex max-w-sm flex-col items-center text-center">
        <svg viewBox="0 0 200 100" className="h-24 w-48" aria-hidden="true">
          {isAwake ? (
            <g>
              <rect
                x="44"
                y="36"
                width="34"
                height="20"
                rx="10"
                fill="#E5A23C"
                fillOpacity="0.88"
              />
              <rect
                x="122"
                y="36"
                width="34"
                height="20"
                rx="10"
                fill="#E5A23C"
                fillOpacity="0.88"
              />
            </g>
          ) : (
            <g>
              <path
                d="M 46 48 Q 61 54 76 48"
                fill="none"
                stroke="#3F3F46"
                strokeWidth="2.8"
                strokeLinecap="round"
              />
              <path
                d="M 124 48 Q 139 54 154 48"
                fill="none"
                stroke="#3F3F46"
                strokeWidth="2.8"
                strokeLinecap="round"
              />
            </g>
          )}
        </svg>

        <p
          className={`mt-3 text-sm font-medium ${
            isAwake ? 'text-[#E5A23C]' : 'text-zinc-500'
          }`}
        >
          {statusHeadline}
        </p>

        {interimTranscript ? (
          <p className="mt-2 text-xs text-zinc-300">{interimTranscript}</p>
        ) : lastReply && isAwake ? (
          <p className="mt-2 text-xs text-zinc-500 line-clamp-2">{lastReply}</p>
        ) : (
          <p className="mt-2 text-xs text-zinc-700">
            &ldquo;{wakeWord}&rdquo; bol kar jagayein · 5 second khamoshi par auto sleep
          </p>
        )}

        {micError && (
          <div
            onClick={(e) => e.stopPropagation()}
            className="mt-4 w-full rounded-2xl border border-red-500/30 bg-red-500/10 p-3 text-center"
          >
            <p className="text-xs text-red-400">{micError}</p>
            <a
              href={typeof window !== 'undefined' ? window.location.href : '/'}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-2 inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-xl bg-zinc-900 border border-zinc-700 px-3 py-1.5 text-xs font-medium text-zinc-200"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              <span>Open Full Tab</span>
            </a>
          </div>
        )}
      </div>

      {/* Bottom Controls */}
      <div
        className="flex w-full max-w-sm items-center justify-between gap-2.5 pb-safe"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={onToggleDirectListen}
          className={`flex min-h-[46px] flex-1 items-center justify-center gap-1.5 rounded-xl border px-3 py-2.5 text-xs font-medium transition-colors ${
            directListen
              ? 'border-[#E5A23C]/60 bg-[#E5A23C]/12 text-[#E5A23C]'
              : 'border-zinc-900 bg-zinc-950 text-zinc-500 hover:text-zinc-300'
          }`}
        >
          <Radio className="h-4 w-4 shrink-0" />
          <span className="truncate">
            {directListen ? 'Direct ON' : 'Wake: Jarvis'}
          </span>
        </button>

        <button
          type="button"
          onClick={onToggleFlashlight}
          className={`flex min-h-[46px] flex-1 items-center justify-center gap-1.5 rounded-xl border px-3 py-2.5 text-xs font-medium transition-colors ${
            flashlightOn
              ? 'border-[#E5A23C] bg-[#E5A23C]/15 text-[#E5A23C]'
              : 'border-zinc-900 bg-zinc-950 text-zinc-500 hover:text-zinc-300'
          }`}
        >
          <Flashlight className="h-4 w-4 shrink-0" />
          <span className="truncate">{flashlightOn ? 'Torch On' : 'Torch'}</span>
        </button>

        <button
          type="button"
          onClick={onExit}
          className="flex min-h-[46px] flex-1 items-center justify-center gap-1.5 rounded-xl border border-zinc-900 bg-zinc-950 px-3 py-2.5 text-xs font-medium text-zinc-300 hover:bg-zinc-900 transition-colors"
        >
          <Sun className="h-4 w-4 shrink-0" />
          <span className="truncate">Wake Screen</span>
        </button>
      </div>
    </div>
  );
};
