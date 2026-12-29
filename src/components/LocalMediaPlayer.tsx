import React, {useCallback, useEffect, useRef, useState} from 'react';
import {
  Film,
  Image as ImageIcon,
  Music2,
  Pause,
  Play,
  RotateCcw,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {LocalMediaItem, MediaControlSignal} from '../types';

interface LocalMediaPlayerProps {
  item: LocalMediaItem;
  hasQueue: boolean;
  queuePositionLabel?: string;
  controlSignal?: MediaControlSignal | null;
  ducked?: boolean;
  onPlaybackStateChange?: (isPlaying: boolean) => void;
  onNext: () => void;
  onPrev: () => void;
  onClose: () => void;
}

function formatClock(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '0:00';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

export const LocalMediaPlayer: React.FC<LocalMediaPlayerProps> = ({
  item,
  hasQueue,
  queuePositionLabel,
  controlSignal,
  ducked = false,
  onPlaybackStateChange,
  onNext,
  onPrev,
  onClose,
}) => {
  const mediaRef = useRef<HTMLMediaElement | null>(null);
  const userPausedRef = useRef<boolean>(false);
  const userVolumeRef = useRef<number>(1);
  const duckedRef = useRef<boolean>(ducked);
  const focusRecoverHistoryRef = useRef<number[]>([]);
  const focusRecoverTimerRef = useRef<number | null>(null);
  const onPlaybackStateChangeRef = useRef(onPlaybackStateChange);

  const [isPlaying, setIsPlaying] = useState(item.kind !== 'image');
  const [isMuted, setIsMuted] = useState(false);
  const [needsTapToPlay, setNeedsTapToPlay] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);

  useEffect(() => {
    duckedRef.current = ducked;
  }, [ducked]);

  useEffect(() => {
    onPlaybackStateChangeRef.current = onPlaybackStateChange;
  }, [onPlaybackStateChange]);

  useEffect(() => {
    onPlaybackStateChangeRef.current?.(item.kind !== 'image' && isPlaying);
  }, [isPlaying, item.kind]);

  useEffect(() => {
    return () => {
      if (focusRecoverTimerRef.current !== null) {
        window.clearTimeout(focusRecoverTimerRef.current);
      }
    };
  }, []);

  // Smart audio ducking when Jarvis wakes or speaks over local MP3 / video
  useEffect(() => {
    const el = mediaRef.current;
    if (!el || item.kind === 'image') return;
    el.volume = ducked ? Math.min(0.15, userVolumeRef.current) : userVolumeRef.current;
  }, [ducked, item.kind]);

  // Auto-play whenever active local MP3 or Movie changes (always unmuted at full volume)
  useEffect(() => {
    userPausedRef.current = false;
    setCurrentTime(0);
    setDuration(0);
    setNeedsTapToPlay(false);
    if (item.kind === 'image') {
      setIsPlaying(false);
      return;
    }
    const el = mediaRef.current;
    if (!el) return;
    el.muted = false;
    el.volume = duckedRef.current ? Math.min(0.15, userVolumeRef.current) : userVolumeRef.current;
    el.currentTime = 0;
    setIsMuted(false);
    el.play()
      .then(() => {
        setIsPlaying(true);
        setNeedsTapToPlay(false);
      })
      .catch(() => {
        setIsPlaying(false);
        setNeedsTapToPlay(true);
      });
  }, [item.id, item.url, item.kind]);

  const handleTogglePlay = useCallback(() => {
    const el = mediaRef.current;
    if (!el) return;
    if (el.paused) {
      userPausedRef.current = false;
      el.muted = false;
      if (userVolumeRef.current < 0.2) userVolumeRef.current = 1;
      el.volume = duckedRef.current ? Math.min(0.15, userVolumeRef.current) : userVolumeRef.current;
      setIsMuted(false);
      el.play()
        .then(() => {
          setIsPlaying(true);
          setNeedsTapToPlay(false);
        })
        .catch(() => {});
    } else {
      userPausedRef.current = true;
      el.pause();
      setIsPlaying(false);
    }
  }, []);

  const handleReplay = useCallback(() => {
    const el = mediaRef.current;
    if (!el) return;
    userPausedRef.current = false;
    el.muted = false;
    el.volume = duckedRef.current ? Math.min(0.15, userVolumeRef.current) : userVolumeRef.current;
    setIsMuted(false);
    el.currentTime = 0;
    el.play()
      .then(() => setIsPlaying(true))
      .catch(() => {});
  }, []);

  const handleToggleMute = useCallback(() => {
    const el = mediaRef.current;
    if (!el) return;
    el.muted = !el.muted;
    setIsMuted(el.muted);
  }, []);

  const handleMediaPauseEvent = useCallback(() => {
    const el = mediaRef.current;
    // Recover unintended Android SpeechRecognition audio-focus pause when user didn't pause
    if (el && !userPausedRef.current && !el.ended) {
      const now = Date.now();
      focusRecoverHistoryRef.current = focusRecoverHistoryRef.current.filter(
        (ts) => now - ts < 15000
      );
      if (focusRecoverHistoryRef.current.length < 4) {
        focusRecoverHistoryRef.current.push(now);
        if (focusRecoverTimerRef.current !== null) {
          window.clearTimeout(focusRecoverTimerRef.current);
        }
        focusRecoverTimerRef.current = window.setTimeout(() => {
          focusRecoverTimerRef.current = null;
          if (!userPausedRef.current && mediaRef.current && mediaRef.current.paused && !mediaRef.current.ended) {
            mediaRef.current.play().catch(() => {});
          }
        }, 280);
        return;
      }
    }
    setIsPlaying(false);
  }, []);

  // Voice commands (pause, resume, replay, mute, volume)
  useEffect(() => {
    if (!controlSignal || item.kind === 'image') return;
    const el = mediaRef.current;
    if (!el) return;

    switch (controlSignal.op) {
      case 'pause':
        userPausedRef.current = true;
        el.pause();
        setIsPlaying(false);
        break;
      case 'resume':
        userPausedRef.current = false;
        el.muted = false;
        el.volume = duckedRef.current ? Math.min(0.15, userVolumeRef.current) : userVolumeRef.current;
        setIsMuted(false);
        el.play()
          .then(() => setIsPlaying(true))
          .catch(() => {});
        break;
      case 'replay':
        handleReplay();
        break;
      case 'mute':
        el.muted = true;
        setIsMuted(true);
        break;
      case 'unmute':
        el.muted = false;
        setIsMuted(false);
        break;
      case 'volume_up':
        el.muted = false;
        userVolumeRef.current = Math.min(1, userVolumeRef.current + 0.2);
        el.volume = duckedRef.current ? Math.min(0.15, userVolumeRef.current) : userVolumeRef.current;
        setIsMuted(false);
        break;
      case 'volume_down':
        userVolumeRef.current = Math.max(0.05, userVolumeRef.current - 0.2);
        el.volume = duckedRef.current ? Math.min(0.15, userVolumeRef.current) : userVolumeRef.current;
        break;
      default:
        break;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [controlSignal?.seq]);

  // Full Bluetooth Handsfree / Lock-Screen MediaSession controls for Phone MP3 & Movies!
  useEffect(() => {
    if (
      item.kind === 'image' ||
      typeof navigator === 'undefined' ||
      !('mediaSession' in navigator)
    ) {
      return;
    }
    try {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: item.title,
        artist: item.kind === 'video' ? 'Phone Movie' : 'Phone MP3 Song',
        album: item.folder || 'Jarvis Local Media',
      });
      navigator.mediaSession.playbackState = isPlaying ? 'playing' : 'paused';
      navigator.mediaSession.setActionHandler('play', () => {
        userPausedRef.current = false;
        mediaRef.current
          ?.play()
          .then(() => setIsPlaying(true))
          .catch(() => {});
      });
      navigator.mediaSession.setActionHandler('pause', () => {
        userPausedRef.current = true;
        mediaRef.current?.pause();
        setIsPlaying(false);
      });
      navigator.mediaSession.setActionHandler('stop', () => onClose());
      navigator.mediaSession.setActionHandler(
        'nexttrack',
        hasQueue ? () => onNext() : null
      );
      navigator.mediaSession.setActionHandler(
        'previoustrack',
        hasQueue ? () => onPrev() : () => handleReplay()
      );
      navigator.mediaSession.setActionHandler('seekbackward', () => {
        if (mediaRef.current) {
          mediaRef.current.currentTime = Math.max(
            0,
            mediaRef.current.currentTime - 10
          );
        }
      });
      navigator.mediaSession.setActionHandler('seekforward', () => {
        if (mediaRef.current) {
          mediaRef.current.currentTime = Math.min(
            mediaRef.current.duration || Infinity,
            mediaRef.current.currentTime + 10
          );
        }
      });
    } catch {
      // Optional MediaSession
    }
  }, [
    item.title,
    item.kind,
    item.folder,
    isPlaying,
    hasQueue,
    onNext,
    onPrev,
    onClose,
    handleReplay,
  ]);

  const progressPct = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;

  return (
    <section
      data-testid="jarvis-local-player"
      aria-label={`Local media ${item.title}`}
      className="mt-3.5 w-full max-w-lg overflow-hidden rounded-2xl border border-[#E5A23C]/45 bg-white/95 dark:bg-[#12161E]/95 text-left shadow-sm backdrop-blur-sm"
    >
      {/* Header Bar */}
      <div className="flex items-center justify-between gap-2 px-3.5 py-2.5 border-b border-zinc-200/80 dark:border-zinc-800/80">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#E5A23C]/15 text-[#C8841D] dark:text-[#E5A23C]">
            {item.kind === 'video' ? (
              <Film className="h-4 w-4" />
            ) : item.kind === 'image' ? (
              <ImageIcon className="h-4 w-4" />
            ) : (
              <Music2 className="h-4 w-4" />
            )}
          </div>
          <div className="min-w-0">
            <p className="text-xs sm:text-sm font-semibold text-zinc-900 dark:text-zinc-100 truncate">
              {item.title}
            </p>
            <p className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate">
              {item.kind === 'video'
                ? 'Phone Movie'
                : item.kind === 'image'
                  ? 'Phone Gallery'
                  : 'Phone MP3'}
              {queuePositionLabel ? ` · ${queuePositionLabel}` : ''}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-0.5 shrink-0">
          {hasQueue && (
            <button
              type="button"
              onClick={onPrev}
              aria-label="Previous media"
              className="flex h-8 w-8 items-center justify-center rounded-lg text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
            >
              <SkipBack className="h-3.5 w-3.5" />
            </button>
          )}

          {item.kind !== 'image' && (
            <button
              type="button"
              onClick={handleTogglePlay}
              aria-label={isPlaying ? 'Pause media' : 'Play media'}
              className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#E5A23C] text-zinc-950 hover:bg-[#D4912B] cursor-pointer"
            >
              {isPlaying ? (
                <Pause className="h-3.5 w-3.5 fill-current" />
              ) : (
                <Play className="h-3.5 w-3.5 fill-current" />
              )}
            </button>
          )}

          {hasQueue && (
            <button
              type="button"
              onClick={onNext}
              aria-label="Next media"
              className="flex h-8 w-8 items-center justify-center rounded-lg text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
            >
              <SkipForward className="h-3.5 w-3.5" />
            </button>
          )}

          {item.kind !== 'image' && (
            <>
              <button
                type="button"
                onClick={handleReplay}
                aria-label="Replay media from start"
                className="flex h-8 w-8 items-center justify-center rounded-lg text-zinc-500 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
              >
                <RotateCcw className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={handleToggleMute}
                aria-label={isMuted ? 'Unmute media' : 'Mute media'}
                className="flex h-8 w-8 items-center justify-center rounded-lg text-zinc-500 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
              >
                {isMuted ? (
                  <VolumeX className="h-3.5 w-3.5" />
                ) : (
                  <Volume2 className="h-3.5 w-3.5" />
                )}
              </button>
            </>
          )}

          <button
            type="button"
            onClick={onClose}
            aria-label="Close local media player"
            className="flex h-8 w-8 items-center justify-center rounded-lg text-zinc-500 dark:text-zinc-400 hover:bg-red-500/15 hover:text-red-500 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* One-Tap Sound Unlock Bar when browser blocks async voice autoplay */}
      {needsTapToPlay && item.kind !== 'image' && (
        <div className="flex items-center justify-between gap-2 border-b border-amber-500/25 bg-amber-500/10 px-3.5 py-2">
          <span className="text-xs font-medium text-amber-800 dark:text-amber-200">
            Awaz chalane ke liye tap karein
          </span>
          <button
            type="button"
            data-testid="local-sound-unlock"
            onClick={handleTogglePlay}
            className="inline-flex min-h-[32px] shrink-0 items-center gap-1.5 rounded-lg bg-sky-500 px-3 text-xs font-semibold text-slate-950 hover:bg-sky-400 cursor-pointer"
          >
            <Volume2 className="h-3.5 w-3.5" />
            <span>Awaz On</span>
          </button>
        </div>
      )}

      {/* Media Surface */}
      {item.kind === 'audio' && (
        <div className="px-4 py-3 space-y-2">
          <audio
            ref={(el) => {
              mediaRef.current = el;
            }}
            src={item.url}
            onPlay={() => {
              userPausedRef.current = false;
              setIsPlaying(true);
            }}
            onPause={handleMediaPauseEvent}
            onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
            onLoadedMetadata={(e) => setDuration(e.currentTarget.duration)}
            onEnded={() => {
              if (hasQueue) onNext();
              else setIsPlaying(false);
            }}
          />
          <input
            type="range"
            min={0}
            max={duration || 100}
            value={currentTime}
            aria-label="Seek audio position"
            onChange={(e) => {
              const t = Number(e.target.value);
              if (mediaRef.current) mediaRef.current.currentTime = t;
              setCurrentTime(t);
            }}
            style={{
              background: `linear-gradient(to right, #E5A23C ${progressPct}%, rgba(161,161,170,0.25) ${progressPct}%)`,
            }}
            className="h-1.5 w-full cursor-pointer appearance-none rounded-lg"
          />
          <div className="flex items-center justify-between font-mono text-[11px] tabular-nums text-zinc-500 dark:text-zinc-400">
            <span>{formatClock(currentTime)}</span>
            <span>{formatClock(duration)}</span>
          </div>
        </div>
      )}

      {item.kind === 'video' && (
        <div className="bg-black">
          <video
            ref={(el) => {
              mediaRef.current = el;
            }}
            src={item.url}
            controls
            playsInline
            onPlay={() => {
              userPausedRef.current = false;
              setIsPlaying(true);
            }}
            onPause={handleMediaPauseEvent}
            onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
            onLoadedMetadata={(e) => setDuration(e.currentTarget.duration)}
            onEnded={() => {
              if (hasQueue) onNext();
              else setIsPlaying(false);
            }}
            className="max-h-[240px] w-full object-contain"
          />
        </div>
      )}

      {item.kind === 'image' && (
        <div className="bg-black/95 flex items-center justify-center">
          <img
            src={item.url}
            alt={item.title}
            className="max-h-[260px] w-full object-contain"
          />
        </div>
      )}
    </section>
  );
};
