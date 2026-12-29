import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {
  ChevronDown,
  ChevronUp,
  ExternalLink,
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
import {ActiveSong, MediaControlOp, MediaControlSignal} from '../types';

interface SongPlayerBarProps {
  song: ActiveSong;
  controlSignal?: MediaControlSignal | null;
  ducked?: boolean;
  onPlaybackStateChange?: (isPlaying: boolean) => void;
  onNextTrack: () => void;
  onPrevTrack: () => void;
  onClose: () => void;
}

interface YTPlayerInstance {
  playVideo: () => void;
  pauseVideo: () => void;
  seekTo: (seconds: number, allowSeekAhead?: boolean) => void;
  mute: () => void;
  unMute: () => void;
  isMuted?: () => boolean;
  getPlayerState?: () => number;
  getIframe?: () => HTMLIFrameElement;
  setVolume: (volume: number) => void;
  loadVideoById: (videoId: string) => void;
  destroy: () => void;
}

interface YTNamespace {
  Player: new (
    element: HTMLElement | string,
    options: {
      width?: string | number;
      height?: string | number;
      videoId?: string;
      playerVars?: Record<string, string | number>;
      events?: {
        onReady?: (ev: {target: YTPlayerInstance}) => void;
        onStateChange?: (ev: {data: number; target: YTPlayerInstance}) => void;
      };
    }
  ) => YTPlayerInstance;
}

declare global {
  interface Window {
    YT?: YTNamespace;
    onYouTubeIframeAPIReady?: () => void;
  }
}

let ytApiPromise: Promise<YTNamespace | null> | null = null;

function loadYouTubeIframeApi(): Promise<YTNamespace | null> {
  if (typeof window === 'undefined') return Promise.resolve(null);
  if (window.YT && typeof window.YT.Player === 'function') {
    return Promise.resolve(window.YT);
  }
  if (ytApiPromise) return ytApiPromise;

  ytApiPromise = new Promise<YTNamespace | null>((resolve) => {
    const timeout = window.setTimeout(() => resolve(window.YT || null), 5000);
    const prevReady = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      window.clearTimeout(timeout);
      if (prevReady) prevReady();
      resolve(window.YT || null);
    };

    if (!document.querySelector('script[data-yt-iframe-api="true"]')) {
      const script = document.createElement('script');
      script.src = 'https://www.youtube.com/iframe_api';
      script.async = true;
      script.dataset.ytIframeApi = 'true';
      script.onerror = () => {
        window.clearTimeout(timeout);
        resolve(null);
      };
      document.head.appendChild(script);
    }
  });

  return ytApiPromise;
}

export const SongPlayerBar: React.FC<SongPlayerBarProps> = ({
  song,
  controlSignal,
  ducked = false,
  onPlaybackStateChange,
  onNextTrack,
  onPrevTrack,
  onClose,
}) => {
  // Dedicated non-React-mutated container owned cleanly by YouTube's official YT.Player
  const hostRef = useRef<HTMLDivElement | null>(null);
  const fallbackIframeRef = useRef<HTMLIFrameElement | null>(null);
  const ytPlayerRef = useRef<YTPlayerInstance | null>(null);
  const ytReadyRef = useRef<boolean>(false);
  const loadedVideoIdRef = useRef<string>(song.videoId);
  const pendingOpRef = useRef<MediaControlOp | null>(null);
  const onNextTrackRef = useRef(onNextTrack);
  const onPlaybackStateChangeRef = useRef(onPlaybackStateChange);
  const userPausedRef = useRef(false);
  const userMutedRef = useRef(false);
  const duckedRef = useRef(ducked);
  const soundCheckTimerRef = useRef<number | null>(null);
  const focusRecoverTimerRef = useRef<number | null>(null);
  const focusRecoverHistoryRef = useRef<number[]>([]);

  const [useFallbackIframe, setUseFallbackIframe] = useState(false);
  const [fallbackNonce, setFallbackNonce] = useState(0);
  const [isPlaying, setIsPlaying] = useState(true);
  const [isMuted, setIsMuted] = useState(false);
  const [needsSoundUnlock, setNeedsSoundUnlock] = useState(false);
  const [volume, setVolume] = useState(100);
  const volumeRef = useRef(100);
  const [expanded, setExpanded] = useState(true);
  const [replayCount, setReplayCount] = useState(0);
  const [statusBadge, setStatusBadge] = useState<string>('');

  useEffect(() => {
    volumeRef.current = volume;
  }, [volume]);

  useEffect(() => {
    duckedRef.current = ducked;
  }, [ducked]);

  useEffect(() => {
    onNextTrackRef.current = onNextTrack;
  }, [onNextTrack]);

  useEffect(() => {
    onPlaybackStateChangeRef.current = onPlaybackStateChange;
  }, [onPlaybackStateChange]);

  useEffect(() => {
    onPlaybackStateChangeRef.current?.(isPlaying);
  }, [isPlaying]);

  const hasQueue = song.queue && song.queue.length > 1;
  const trackLabel = hasQueue
    ? `${song.queueIndex + 1}/${song.queue.length}`
    : '';

  const fallbackEmbedUrl = useMemo(() => {
    const origin =
      typeof window !== 'undefined' && window.location?.origin
        ? `&origin=${encodeURIComponent(window.location.origin)}`
        : '';
    return `https://www.youtube.com/embed/${song.videoId}?autoplay=1&mute=0&playsinline=1&rel=0&enablejsapi=1${origin}`;
  }, [song.videoId]);

  const flashBadge = useCallback((label: string) => {
    setStatusBadge(label);
    window.setTimeout(() => {
      setStatusBadge((prev) => (prev === label ? '' : prev));
    }, 2400);
  }, []);

  const sendFallbackPostMessage = useCallback(
    (func: string, args: unknown[] = []) => {
      try {
        fallbackIframeRef.current?.contentWindow?.postMessage(
          JSON.stringify({event: 'command', func, args}),
          '*'
        );
      } catch {
        // Ignore cross-origin frame message failure
      }
    },
    []
  );

  const scheduleSoundVerification = useCallback((player: YTPlayerInstance) => {
    if (soundCheckTimerRef.current !== null) {
      window.clearTimeout(soundCheckTimerRef.current);
    }
    soundCheckTimerRef.current = window.setTimeout(() => {
      soundCheckTimerRef.current = null;
      if (userPausedRef.current || userMutedRef.current) return;
      try {
        const mutedNow = Boolean(player.isMuted?.());
        const stateNow =
          typeof player.getPlayerState === 'function'
            ? player.getPlayerState()
            : 1;
        if (mutedNow) {
          player.unMute();
          player.setVolume(100);
        }
        const stillMuted = Boolean(player.isMuted?.());
        // State 1 = PLAYING, 3 = BUFFERING; anything else (-1 unstarted, 2 paused, 5 cued) means autoplay was blocked
        const blocked = stillMuted || (stateNow !== 1 && stateNow !== 3);
        if (stillMuted) setIsMuted(true);
        if (stateNow !== 1 && stateNow !== 3) setIsPlaying(false);
        setNeedsSoundUnlock(blocked);
      } catch {
        // Ignore cross-origin query error
      }
    }, 1100);
  }, []);

  const runPlayerOp = useCallback(
    (op: MediaControlOp) => {
      const player = ytReadyRef.current ? ytPlayerRef.current : null;

      switch (op) {
        case 'pause':
          userPausedRef.current = true;
          setIsPlaying(false);
          setNeedsSoundUnlock(false);
          flashBadge('Paused');
          if (player) {
            try {
              player.pauseVideo();
            } catch {
              // Ignore
            }
          } else if (useFallbackIframe) {
            sendFallbackPostMessage('pauseVideo');
          } else {
            pendingOpRef.current = 'pause';
          }
          break;

        case 'resume':
          userPausedRef.current = false;
          userMutedRef.current = false;
          setIsPlaying(true);
          setIsMuted(false);
          setNeedsSoundUnlock(false);
          flashBadge('Playing');
          if (player) {
            try {
              player.unMute();
              player.setVolume(volume);
              player.playVideo();
            } catch {
              // Ignore
            }
          } else if (useFallbackIframe) {
            sendFallbackPostMessage('unMute');
            sendFallbackPostMessage('setVolume', [volume]);
            sendFallbackPostMessage('playVideo');
          } else {
            pendingOpRef.current = 'resume';
          }
          break;

        case 'replay':
          userPausedRef.current = false;
          userMutedRef.current = false;
          setReplayCount((c) => c + 1);
          setIsPlaying(true);
          setIsMuted(false);
          setNeedsSoundUnlock(false);
          flashBadge('Replaying 0:00');
          if (player) {
            try {
              player.unMute();
              player.setVolume(volume);
              player.seekTo(0, true);
              player.playVideo();
            } catch {
              // Ignore
            }
          } else if (useFallbackIframe) {
            sendFallbackPostMessage('unMute');
            sendFallbackPostMessage('setVolume', [volume]);
            sendFallbackPostMessage('seekTo', [0, true]);
            sendFallbackPostMessage('playVideo');
            setFallbackNonce((n) => n + 1);
          } else {
            pendingOpRef.current = 'replay';
          }
          break;

        case 'mute':
          userMutedRef.current = true;
          setIsMuted(true);
          flashBadge('Muted');
          if (player) {
            try {
              player.mute();
            } catch {
              // Ignore
            }
          } else if (useFallbackIframe) {
            sendFallbackPostMessage('mute');
          } else {
            pendingOpRef.current = 'mute';
          }
          break;

        case 'unmute':
          userMutedRef.current = false;
          setIsMuted(false);
          setNeedsSoundUnlock(false);
          flashBadge('Sound ON');
          if (player) {
            try {
              player.unMute();
              player.setVolume(volume);
              player.playVideo();
            } catch {
              // Ignore
            }
          } else if (useFallbackIframe) {
            sendFallbackPostMessage('unMute');
            sendFallbackPostMessage('setVolume', [volume]);
            sendFallbackPostMessage('playVideo');
          } else {
            pendingOpRef.current = 'unmute';
          }
          break;

        case 'volume_up': {
          const nextVol = Math.min(100, volume + 20);
          userMutedRef.current = false;
          setVolume(nextVol);
          setIsMuted(false);
          setNeedsSoundUnlock(false);
          flashBadge(`Vol ${nextVol}%`);
          if (player) {
            try {
              player.unMute();
              player.setVolume(nextVol);
            } catch {
              // Ignore
            }
          } else if (useFallbackIframe) {
            sendFallbackPostMessage('unMute');
            sendFallbackPostMessage('setVolume', [nextVol]);
          }
          break;
        }

        case 'volume_down': {
          const nextVol = Math.max(10, volume - 20);
          setVolume(nextVol);
          flashBadge(`Vol ${nextVol}%`);
          if (player) {
            try {
              player.setVolume(nextVol);
            } catch {
              // Ignore
            }
          } else if (useFallbackIframe) {
            sendFallbackPostMessage('setVolume', [nextVol]);
          }
          break;
        }

        default:
          break;
      }
    },
    [flashBadge, sendFallbackPostMessage, useFallbackIframe, volume]
  );

  // Mount YouTube's official YT.Player cleanly once inside hostRef (zero React/DOM conflicts!)
  useEffect(() => {
    let cancelled = false;
    const host = hostRef.current;
    if (!host) return;

    const mountTarget = document.createElement('div');
    mountTarget.style.width = '100%';
    mountTarget.style.height = '100%';
    host.innerHTML = '';
    host.appendChild(mountTarget);

    loadYouTubeIframeApi().then((YT) => {
      if (cancelled || !hostRef.current) return;
      if (!YT || typeof YT.Player !== 'function') {
        setUseFallbackIframe(true);
        return;
      }

      try {
        ytReadyRef.current = false;
        const initialId = loadedVideoIdRef.current;
        ytPlayerRef.current = new YT.Player(mountTarget, {
          width: '100%',
          height: '100%',
          videoId: initialId,
          playerVars: {
            autoplay: 1,
            mute: 0,
            playsinline: 1,
            rel: 0,
            enablejsapi: 1,
            origin: window.location.origin,
          },
          events: {
            onReady: (ev) => {
              if (cancelled) return;
              ytReadyRef.current = true;
              ytPlayerRef.current = ev.target;

              // Ensure dynamically created YouTube iframe has full autoplay + media permissions
              try {
                const iframe = ev.target.getIframe?.();
                if (iframe) {
                  iframe.setAttribute(
                    'allow',
                    'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture'
                  );
                }
              } catch {
                // Ignore
              }

              // If the user switched tracks before onReady fired, load the latest videoId!
              if (loadedVideoIdRef.current !== initialId) {
                try {
                  ev.target.loadVideoById(loadedVideoIdRef.current);
                } catch {
                  // Ignore
                }
              }

              // Execute any voice command queued during initialization (e.g. instant pause/replay)
              const pending = pendingOpRef.current;
              pendingOpRef.current = null;
              if (pending === 'pause') {
                userPausedRef.current = true;
                try {
                  ev.target.pauseVideo();
                } catch {
                  // Ignore
                }
              } else if (pending === 'replay') {
                try {
                  ev.target.unMute();
                  ev.target.setVolume(100);
                  ev.target.seekTo(0, true);
                  ev.target.playVideo();
                  scheduleSoundVerification(ev.target);
                } catch {
                  // Ignore
                }
              } else if (pending === 'mute') {
                userMutedRef.current = true;
                try {
                  ev.target.mute();
                } catch {
                  // Ignore
                }
              } else {
                try {
                  ev.target.unMute();
                  ev.target.setVolume(100);
                  ev.target.playVideo();
                  scheduleSoundVerification(ev.target);
                } catch {
                  // Autoplay handled by playerVars
                }
              }
            },
            onStateChange: (ev) => {
              if (cancelled) return;
              // 0 = ENDED, 1 = PLAYING, 2 = PAUSED
              if (ev.data === 1) {
                userPausedRef.current = false;
                setIsPlaying(true);
                if (!userMutedRef.current) {
                  try {
                    if (ev.target.isMuted?.()) {
                      ev.target.unMute();
                      ev.target.setVolume(100);
                    }
                    const mutedAfter = Boolean(ev.target.isMuted?.());
                    setIsMuted(mutedAfter);
                    setNeedsSoundUnlock(mutedAfter);
                  } catch {
                    setNeedsSoundUnlock(false);
                  }
                } else {
                  setNeedsSoundUnlock(false);
                }
              } else if (ev.data === 2) {
                // ANDROID AUDIO-FOCUS GUARD: If Android SpeechRecognition briefly stole focus
                // and paused the song without the user requesting pause, smoothly auto-resume!
                if (!userPausedRef.current) {
                  const now = Date.now();
                  focusRecoverHistoryRef.current =
                    focusRecoverHistoryRef.current.filter((ts) => now - ts < 15000);
                  if (focusRecoverHistoryRef.current.length < 4) {
                    focusRecoverHistoryRef.current.push(now);
                    if (focusRecoverTimerRef.current !== null) {
                      window.clearTimeout(focusRecoverTimerRef.current);
                    }
                    focusRecoverTimerRef.current = window.setTimeout(() => {
                      focusRecoverTimerRef.current = null;
                      if (!cancelled && !userPausedRef.current && ytReadyRef.current) {
                        try {
                          ev.target.setVolume(
                            duckedRef.current ? Math.min(15, volumeRef.current) : volumeRef.current
                          );
                          ev.target.playVideo();
                        } catch {
                          // Ignore
                        }
                      }
                    }, 280);
                    return;
                  }
                }
                setIsPlaying(false);
              } else if (ev.data === 0) {
                onNextTrackRef.current();
              }
            },
          },
        });
      } catch {
        setUseFallbackIframe(true);
      }
    });

    return () => {
      cancelled = true;
      ytReadyRef.current = false;
      if (soundCheckTimerRef.current !== null) {
        window.clearTimeout(soundCheckTimerRef.current);
        soundCheckTimerRef.current = null;
      }
      if (focusRecoverTimerRef.current !== null) {
        window.clearTimeout(focusRecoverTimerRef.current);
        focusRecoverTimerRef.current = null;
      }
      try {
        ytPlayerRef.current?.destroy();
      } catch {
        // Ignore
      }
      ytPlayerRef.current = null;
      if (host) {
        host.innerHTML = '';
      }
    };
  }, [scheduleSoundVerification]);

  // REAL-JARVIS SMART AUDIO DUCKING:
  // When Jarvis wakes up ("Jarvis...") or speaks during a song, lower song volume to 15%
  // so Jarvis hears commands crystal-clearly, then smoothly restore full volume right after!
  useEffect(() => {
    if (userMutedRef.current) return;
    const targetVol = ducked ? Math.min(15, volumeRef.current) : volumeRef.current;
    const player = ytReadyRef.current ? ytPlayerRef.current : null;
    if (player) {
      try {
        player.setVolume(targetVol);
      } catch {
        // Ignore
      }
    } else if (useFallbackIframe) {
      sendFallbackPostMessage('setVolume', [targetVol]);
    }
  }, [ducked, sendFallbackPostMessage, useFallbackIframe]);

  // Seamless track switching via YT.Player.loadVideoById (keeps mobile autoplay unlocked!)
  useEffect(() => {
    userPausedRef.current = false;
    userMutedRef.current = false;
    setIsPlaying(true);
    setIsMuted(false);
    setNeedsSoundUnlock(false);
    setStatusBadge('');
    if (loadedVideoIdRef.current !== song.videoId) {
      loadedVideoIdRef.current = song.videoId;
      if (ytReadyRef.current && ytPlayerRef.current) {
        try {
          ytPlayerRef.current.unMute();
          ytPlayerRef.current.setVolume(volumeRef.current);
          ytPlayerRef.current.loadVideoById(song.videoId);
          scheduleSoundVerification(ytPlayerRef.current);
        } catch {
          // Ignore
        }
      } else if (useFallbackIframe) {
        setFallbackNonce((n) => n + 1);
      }
    }
  }, [
    scheduleSoundVerification,
    song.videoId,
    song.startedAt,
    useFallbackIframe,
  ]);

  const handleTogglePlay = useCallback(() => {
    runPlayerOp(isPlaying ? 'pause' : 'resume');
  }, [isPlaying, runPlayerOp]);

  const handleReplay = useCallback(() => {
    runPlayerOp('replay');
  }, [runPlayerOp]);

  const handleToggleMute = useCallback(() => {
    runPlayerOp(isMuted ? 'unmute' : 'mute');
  }, [isMuted, runPlayerOp]);

  const handleUnlockSound = useCallback(() => {
    userPausedRef.current = false;
    userMutedRef.current = false;
    setIsMuted(false);
    setIsPlaying(true);
    setNeedsSoundUnlock(false);
    const player = ytReadyRef.current ? ytPlayerRef.current : null;
    if (player) {
      try {
        player.unMute();
        player.setVolume(100);
        player.playVideo();
      } catch {
        // Ignore
      }
    } else if (useFallbackIframe) {
      sendFallbackPostMessage('unMute');
      sendFallbackPostMessage('setVolume', [100]);
      sendFallbackPostMessage('playVideo');
    }
    setVolume(100);
    flashBadge('Sound ON');
  }, [flashBadge, sendFallbackPostMessage, useFallbackIframe]);

  // Execute Jarvis voice music controls immediately (pause, resume, replay, mute, volume)
  useEffect(() => {
    if (!controlSignal) return;
    runPlayerOp(controlSignal.op);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [controlSignal?.seq]);

  // Lock-Screen & Media Key Controls via MediaSession
  useEffect(() => {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) {
      return;
    }
    try {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: song.title,
        artist: song.channel || 'Jarvis Music Player',
        album: trackLabel ? `Jarvis Queue · ${trackLabel}` : 'Jarvis Direct Play',
        artwork: song.thumbnailUrl
          ? [{src: song.thumbnailUrl, sizes: '480x360', type: 'image/jpeg'}]
          : undefined,
      });
      navigator.mediaSession.playbackState = isPlaying ? 'playing' : 'paused';
      navigator.mediaSession.setActionHandler('play', () =>
        runPlayerOp('resume')
      );
      navigator.mediaSession.setActionHandler('pause', () =>
        runPlayerOp('pause')
      );
      navigator.mediaSession.setActionHandler('stop', () => onClose());
      navigator.mediaSession.setActionHandler(
        'nexttrack',
        hasQueue ? () => onNextTrack() : null
      );
      navigator.mediaSession.setActionHandler(
        'previoustrack',
        hasQueue ? () => onPrevTrack() : () => runPlayerOp('replay')
      );
      navigator.mediaSession.setActionHandler('seekbackward', () => {
        runPlayerOp('replay');
      });
    } catch {
      // Optional MediaSession integration
    }
  }, [
    song.title,
    song.channel,
    song.thumbnailUrl,
    trackLabel,
    isPlaying,
    hasQueue,
    runPlayerOp,
    onNextTrack,
    onPrevTrack,
    onClose,
  ]);

  return (
    <section
      data-testid="jarvis-song-player"
      data-playback-state={isPlaying ? 'playing' : 'paused'}
      data-replay-count={replayCount}
      data-video-id={song.videoId}
      aria-label={`Now playing ${song.title}`}
      className="mt-3.5 w-full max-w-lg overflow-hidden rounded-2xl border border-sky-500/35 bg-white/95 dark:bg-[#0B1220]/95 text-left shadow-sm backdrop-blur-sm"
    >
      {/* Top Track Header & Voice/Media Controls */}
      <div className="flex flex-col gap-2 px-3.5 py-2.5 border-b border-zinc-200/80 dark:border-sky-500/20 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center justify-between gap-2.5 min-w-0 sm:flex-1">
          <div className="flex items-center gap-2.5 min-w-0 flex-1">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-sky-500/15 text-sky-600 dark:text-sky-400">
              <Music2 className="h-4 w-4" />
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-xs sm:text-sm font-semibold text-zinc-900 dark:text-slate-100 truncate">
                {song.title}
              </p>
              <p className="text-[11px] text-zinc-500 dark:text-slate-400 truncate">
                {song.channel || 'YouTube'}
                {trackLabel ? ` · Track ${trackLabel}` : ' · Direct Play'}
                {statusBadge
                  ? ` · ${statusBadge}`
                  : !isPlaying
                    ? ' · Paused'
                    : ''}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Stop and close song player"
            className="flex sm:hidden h-8 w-8 shrink-0 items-center justify-center rounded-lg text-zinc-500 dark:text-slate-400 hover:bg-red-500/15 hover:text-red-500 transition-colors cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex items-center justify-between sm:justify-end gap-1 shrink-0">
          <div className="flex items-center gap-1">
            {hasQueue && (
              <button
                type="button"
                onClick={onPrevTrack}
                aria-label="Previous song"
                title="Previous Song"
                className="flex h-8 w-8 items-center justify-center rounded-lg text-zinc-600 dark:text-slate-300 hover:bg-zinc-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <SkipBack className="h-3.5 w-3.5" />
              </button>
            )}

            <button
              type="button"
              onClick={handleTogglePlay}
              aria-label={isPlaying ? 'Pause song' : 'Play song'}
              className="flex h-8 w-8 items-center justify-center rounded-lg bg-sky-500 text-slate-950 hover:bg-sky-400 transition-colors cursor-pointer"
            >
              {isPlaying ? (
                <Pause className="h-3.5 w-3.5 fill-current" />
              ) : (
                <Play className="h-3.5 w-3.5 fill-current" />
              )}
            </button>

            {hasQueue && (
              <button
                type="button"
                onClick={onNextTrack}
                aria-label="Next song"
                title="Next Song"
                className="flex h-8 w-8 items-center justify-center rounded-lg text-zinc-600 dark:text-slate-300 hover:bg-zinc-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <SkipForward className="h-3.5 w-3.5" />
              </button>
            )}

            <button
              type="button"
              onClick={handleReplay}
              aria-label="Replay song from start"
              title="Replay"
              className="flex h-8 w-8 items-center justify-center rounded-lg text-zinc-500 dark:text-slate-400 hover:bg-zinc-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              <RotateCcw className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={handleToggleMute}
              aria-label={isMuted ? 'Unmute song' : 'Mute song'}
              title={isMuted ? 'Awaz On Karein' : 'Mute'}
              className={`flex h-8 w-8 items-center justify-center rounded-lg transition-colors cursor-pointer ${
                isMuted || needsSoundUnlock
                  ? 'bg-amber-500/20 text-amber-600 dark:text-amber-300'
                  : 'text-zinc-500 dark:text-slate-400 hover:bg-zinc-100 dark:hover:bg-slate-800'
              }`}
            >
              {isMuted ? (
                <VolumeX className="h-3.5 w-3.5" />
              ) : (
                <Volume2 className="h-3.5 w-3.5" />
              )}
            </button>

            <button
              type="button"
              onClick={() => setExpanded((v) => !v)}
              aria-label={expanded ? 'Minimize video frame' : 'Expand video frame'}
              className="flex h-8 w-8 items-center justify-center rounded-lg text-zinc-500 dark:text-slate-400 hover:bg-zinc-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              {expanded ? (
                <ChevronUp className="h-3.5 w-3.5" />
              ) : (
                <ChevronDown className="h-3.5 w-3.5" />
              )}
            </button>

            <a
              href={song.watchUrl}
              target="_blank"
              rel="noopener noreferrer"
              aria-label="Open song on YouTube"
              title="Open on YouTube"
              className="flex h-8 w-8 items-center justify-center rounded-lg text-zinc-500 dark:text-slate-400 hover:bg-zinc-100 dark:hover:bg-slate-800"
            >
              <ExternalLink className="h-3.5 w-3.5" />
            </a>

            <button
              type="button"
              onClick={onClose}
              aria-label="Stop and close song player"
              className="hidden sm:flex h-8 w-8 items-center justify-center rounded-lg text-zinc-500 dark:text-slate-400 hover:bg-red-500/15 hover:text-red-500 transition-colors cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      </div>

      {/* One-Tap Sound Unlock Bar (appears automatically if browser autoplay policy muted/paused voice-launched audio) */}
      {needsSoundUnlock && (
        <div className="flex items-center justify-between gap-2 border-b border-amber-500/25 bg-amber-500/10 px-3.5 py-2">
          <span className="text-xs font-medium text-amber-800 dark:text-amber-200">
            Browser ne autoplay mute kiya — awaz chalane ke liye tap karein
          </span>
          <button
            type="button"
            data-testid="song-sound-unlock"
            onClick={handleUnlockSound}
            className="inline-flex min-h-[32px] shrink-0 items-center gap-1.5 rounded-lg bg-sky-500 px-3 text-xs font-semibold text-slate-950 hover:bg-sky-400 cursor-pointer"
          >
            <Volume2 className="h-3.5 w-3.5" />
            <span>Awaz On</span>
          </button>
        </div>
      )}

      {/* Embedded Autoplay YouTube Player (clean dedicated host owned by YT.Player API) */}
      <div
        className={`relative w-full bg-black transition-all duration-200 ${
          expanded ? 'aspect-video max-h-[205px]' : 'h-0 overflow-hidden'
        }`}
      >
        {!useFallbackIframe ? (
          <div ref={hostRef} className="h-full w-full" />
        ) : (
          <iframe
            ref={fallbackIframeRef}
            key={`${song.videoId}-${fallbackNonce}`}
            src={fallbackEmbedUrl}
            title={song.title}
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
            allowFullScreen
            referrerPolicy="strict-origin-when-cross-origin"
            className="h-full w-full border-0"
          />
        )}
      </div>
    </section>
  );
};
