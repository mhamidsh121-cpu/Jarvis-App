import {useCallback, useEffect, useRef, useState} from 'react';
import {
  ConversationMode,
  GeminiVoiceName,
  LanguageMode,
  WakeSensitivity,
} from '../types';
import {hardware} from '../services/deviceHardware';
import {
  blobToGeminiAudio,
  pickSupportedAudioMime,
} from '../services/audioRecorder';
import {
  detectWakeAcrossAlternatives,
  detectWakeWord,
} from '../utils/fastCommandRouter';
import {pickBestMaleVoice} from '../utils/maleVoicePicker';
import {humanVoicePlayer} from '../services/humanVoicePlayer';
import {
  computeSpeechBandMetrics,
  computeTimeDomainRms,
  createInitialVadState,
  evaluateVadFrame,
  rmsToMeterLevel,
  VadState,
} from '../utils/audioVad';
import {
  createNoiseFilteredMicChain,
  NoiseFilteredMicChain,
} from '../services/noiseFilterAudio';
import {
  getAssistantTimeouts,
  getOptimalAudioBitrate,
} from '../utils/networkSpeed';
import {
  computeSpeechCommitDelayMs,
  mergeSpeechRecognitionSegments,
  normalizeRecognizedSpeech,
  pickBestSpeechAlternative,
} from '../utils/voiceTranscriptPicker';
import {
  isInterruptCommand,
  isLikelySelfEcho,
  isSleepCommand,
  isUnclearTranscript,
} from '../utils/echoGuard';
import {
  isMobileAudioRoutingDevice,
  PERMANENT_JARVIS_VOICE,
  resolveEffectiveWakeSensitivity,
  shouldKeepWakeWordListenerDuringMedia,
  shouldPauseContinuousMicForMedia,
  shouldRecycleWakeListener,
  splitSpeechSentences,
  VOICE_ROUTE_SETTLE_MS,
} from '../utils/voiceAudioHelpers';
import {
  extractFrameFeaturesFromAnalyser,
  OwnerVoiceProfile,
  RollingVoiceSampleBuffer,
  SpeakerVoiceSignature,
  verifySpeakerVoice,
  VoiceLockStrictness,
} from '../utils/voiceBiometrics';
import {extractSpeakerSignatureFromBlob} from '../services/voiceprintCapture';
import {
  createInitialWakeCycleState,
  transitionWakeCycle,
  WAKE_COMMAND_WINDOW_MS,
  WAKE_COMMAND_WINDOW_SECONDS,
  WakeCycleState,
} from '../utils/wakeCycleStateMachine';
import {detectDeviceRuntimeProfile} from '../utils/devicePerformance';
import {VoiceAntiReplayGuard} from '../utils/securityEngine';

interface SpeechRecognitionAlternativeLike {
  transcript?: string;
}

interface SpeechRecognitionResultLike {
  isFinal?: boolean;
  length: number;
  [index: number]: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  resultIndex?: number;
  results: {
    length: number;
    [index: number]: SpeechRecognitionResultLike;
  };
}

interface SpeechRecognitionErrorEventLike {
  error?: string;
}

interface SpeechRecognitionLike {
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  lang: string;
  onresult: ((e: SpeechRecognitionEventLike) => void) | null;
  onerror: ((e: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

function getBrowserSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
}

export const ACTIVE_TIMEOUT_SECONDS = WAKE_COMMAND_WINDOW_SECONDS;
const ACTIVE_TIMEOUT_MS = WAKE_COMMAND_WINDOW_MS;

function recognitionLangFor(lang: LanguageMode): string {
  if (lang === 'english') return 'en-US';
  if (lang === 'urdu') return 'ur-PK';
  if (lang === 'hindi') return 'hi-IN';
  return 'en-IN';
}

function listeningPromptFor(lang: LanguageMode): string {
  if (lang === 'urdu') return 'جی، میں سن رہا ہوں...';
  if (lang === 'hindi') return 'जी, मैं सुन रहा हूँ...';
  if (lang === 'punjabi') return 'Ji dasso, main sun reha haan...';
  if (lang === 'english') return "Yes, I'm listening...";
  return 'Ji farmaiye, sun raha hoon...';
}

function repeatPromptFor(lang: LanguageMode): string {
  if (lang === 'urdu') return 'معذرت، آواز صاف نہیں آئی — براہِ کرم دوبارہ بولیں۔';
  if (lang === 'hindi') return 'माफ़ कीजिए, समझ नहीं आया — कृपया दोबारा बोलिए।';
  if (lang === 'punjabi') return 'Maaf karna, saaf sunai nahi ditta — dobara bolo.';
  if (lang === 'english') return "I didn't catch that — please repeat your command.";
  return 'Command saaf samajh nahi aayi — please dobara bolein.';
}

function transcribingPromptFor(lang: LanguageMode): string {
  if (lang === 'urdu') return 'آواز سمجھ رہا ہوں...';
  if (lang === 'hindi') return 'आवाज़ समझ रहा हूँ...';
  if (lang === 'punjabi') return 'Awaaz samajh reha haan...';
  if (lang === 'english') return 'Understanding your voice...';
  return 'Awaaz samajh raha hoon...';
}

function formatMicOpenError(err: unknown): string {
  const domName = err instanceof DOMException ? err.name : '';
  const msg = err instanceof Error ? err.message.toLowerCase() : '';
  const inIframe =
    typeof window !== 'undefined' &&
    (() => {
      try {
        return window.self !== window.top;
      } catch {
        return true;
      }
    })();

  if (
    domName === 'NotAllowedError' ||
    domName === 'PermissionDeniedError' ||
    msg.includes('permission') ||
    msg.includes('denied')
  ) {
    return inIframe
      ? 'Preview window mein mic block hai. "Full Tab Mein Kholein" ya "Allow Mic" par tap karein.'
      : 'Microphone permission blocked hai. Browser ke address bar ya settings se Microphone Allow karein.';
  }
  if (domName === 'NotFoundError' || domName === 'DevicesNotFoundError') {
    return 'Is device par koi microphone nahi mila. Headphones ya mic check karein.';
  }
  if (domName === 'NotReadableError' || domName === 'TrackStartError') {
    return 'Microphone kisi aur app mein use ho raha hai. Usay band karke dobara tap karein.';
  }
  return 'Microphone on nahi ho saka. Please "Allow Mic" dabayein ya Full Tab mein kholein.';
}

export function useVoiceAssistant(options: {
  language: LanguageMode;
  alwaysListen: boolean;
  noiseShield?: boolean;
  wakeSensitivity?: WakeSensitivity;
  directListenWithoutWakeWord: boolean;
  voiceReplyEnabled: boolean;
  useGeminiVoice: boolean;
  geminiVoice: GeminiVoiceName;
  wakeWord: string;
  assistantName: string;
  isProcessing: boolean;
  isMediaPlaying?: boolean;
  ownerVoiceLockEnabled?: boolean;
  ownerVoiceProfile?: OwnerVoiceProfile | null;
  voiceLockStrictness?: VoiceLockStrictness;
  onCommandCaptured: (transcript: string) => void;
  onMicPermissionChange?: () => void;
}) {
  const {
    language,
    alwaysListen,
    noiseShield = true,
    wakeSensitivity = 'balanced',
    directListenWithoutWakeWord,
    voiceReplyEnabled,
    useGeminiVoice,
    geminiVoice,
    wakeWord,
    assistantName,
    isProcessing,
    isMediaPlaying = false,
    ownerVoiceLockEnabled = false,
    ownerVoiceProfile = null,
    voiceLockStrictness = 'strict',
    onCommandCaptured,
    onMicPermissionChange,
  } = options;

  const [isListening, setIsListening] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [audioLevel, setAudioLevel] = useState(0);
  const [interimTranscript, setInterimTranscript] = useState('');
  const [micError, setMicError] = useState<string | null>(null);
  const [wakeArmed, setWakeArmed] = useState(false);
  const [conversationMode, setConversationMode] =
    useState<ConversationMode>('sleep');
  const [activeSecondsLeft, setActiveSecondsLeft] = useState(0);
  const [activeMicLabel, setActiveMicLabel] = useState<string>('');
  const [voiceLockNotice, setVoiceLockNotice] = useState<string | null>(null);
  const [lastVoiceVerify, setLastVoiceVerify] = useState<{
    status: 'idle' | 'verified' | 'rejected';
    score: number;
    at: number;
  }>({status: 'idle', score: 0, at: 0});

  // Universal Real-Mic Hardware Refs (works on Chrome, Android, iOS Safari, Brave, Edge, Firefox)
  const streamRef = useRef<MediaStream | null>(null);
  const recordingStreamRef = useRef<MediaStream | null>(null);
  const noiseChainRef = useRef<NoiseFilteredMicChain | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const rafRef = useRef<number | null>(null);
  const vadStateRef = useRef<VadState>(createInitialVadState(Date.now()));
  const lastFrameAtRef = useRef<number>(Date.now());
  const discardNextRecordingRef = useRef<boolean>(false);
  const noiseShieldRef = useRef<boolean>(noiseShield);
  const wakeSensitivityRef = useRef<WakeSensitivity>(wakeSensitivity);
  const conversationModeRef = useRef<ConversationMode>('sleep');
  const lastWakeEventAtRef = useRef<number>(0);

  const modeRef = useRef<'off' | 'single' | 'handsfree'>('off');
  const alwaysListenRef = useRef(alwaysListen);
  const isSpeakingRef = useRef(false);
  const isProcessingRef = useRef(isProcessing);
  const isMediaPlayingRef = useRef(isMediaPlaying);
  const isTranscribingRef = useRef(false);

  useEffect(() => {
    isMediaPlayingRef.current = isMediaPlaying;
  }, [isMediaPlaying]);
  const wakeActiveUntilRef = useRef<number>(0);
  const countdownIntervalRef = useRef<number | null>(null);
  const audioElRef = useRef<HTMLAudioElement | null>(null);

  const onCommandRef = useRef(onCommandCaptured);
  const languageRef = useRef(language);
  const directNoWakeRef = useRef(directListenWithoutWakeWord);
  const wakeWordRef = useRef(wakeWord);
  const assistantNameRef = useRef(assistantName);
  const lastDispatchedRef = useRef<{text: string; at: number}>({text: '', at: 0});
  const ttsCooldownUntilRef = useRef<number>(0);
  const echoGuardUntilRef = useRef<number>(0);
  const lastSpokenTextRef = useRef<string>('');
  const lastSpokeEndedAtRef = useRef<number>(0);
  const lastWakeCueAtRef = useRef<number>(0);
  const sleepPendingRef = useRef<boolean>(false);
  const wakeCycleRef = useRef<WakeCycleState>(createInitialWakeCycleState());
  const pendingSpeechRef = useRef<boolean>(false);
  const speakingWakeAckRef = useRef<boolean>(false);
  const prevIsProcessingRef = useRef<boolean>(false);

  // On-device Owner Voiceprint Biometric Lock refs
  const ownerVoiceLockRef = useRef<boolean>(ownerVoiceLockEnabled);
  const ownerVoiceProfileRef = useRef<OwnerVoiceProfile | null>(ownerVoiceProfile);
  const voiceLockStrictnessRef = useRef<VoiceLockStrictness>(voiceLockStrictness);
  const rollingVoiceBufferRef = useRef<RollingVoiceSampleBuffer>(
    new RollingVoiceSampleBuffer(4500, 150)
  );
  const lastBioSampleAtRef = useRef<number>(0);
  const voiceLockNoticeTimerRef = useRef<number | null>(null);

  // Layer A: Instant local wake-word & command turbo listener (~100ms, 0 bytes network on supported browsers)
  const turboWakeRecRef = useRef<SpeechRecognitionLike | null>(null);
  const turboWakeStartedAtRef = useRef<number>(0);
  const hasPendingInterimRef = useRef<boolean>(false);
  const bargeInRecRef = useRef<SpeechRecognitionLike | null>(null);
  const turboWakeDisabledRef = useRef<boolean>(false);
  const turboWakeRestartTimerRef = useRef<number | null>(null);
  const turboWakeLastErrorRef = useRef<string>('');
  const turboWakeLangRef = useRef<string>('');
  const interimCommitTimerRef = useRef<number | null>(null);
  const pendingWakeAckRef = useRef<boolean>(false);
  const wakeAckTimerRef = useRef<number | null>(null);
  const singleSpeechActiveRef = useRef<boolean>(false);
  const speechMeterTimerRef = useRef<number | null>(null);
  const speakSeqRef = useRef<number>(0);
  const browserSpeakTimerRef = useRef<number | null>(null);
  const lockedBrowserVoiceNameRef = useRef<Record<string, string>>({});
  const speakRef = useRef<
    (
      text: string,
      overrideVoice?: GeminiVoiceName,
      opts?: {instant?: boolean}
    ) => Promise<void>
  >(async () => {});

  const isInIframe =
    typeof window !== 'undefined' &&
    (() => {
      try {
        return window.self !== window.top;
      } catch {
        return true;
      }
    })();

  useEffect(() => {
    alwaysListenRef.current = alwaysListen;
  }, [alwaysListen]);
  useEffect(() => {
    noiseShieldRef.current = noiseShield;
  }, [noiseShield]);
  useEffect(() => {
    wakeSensitivityRef.current = wakeSensitivity;
  }, [wakeSensitivity]);
  useEffect(() => {
    isProcessingRef.current = isProcessing;
  }, [isProcessing]);
  useEffect(() => {
    onCommandRef.current = onCommandCaptured;
  }, [onCommandCaptured]);
  useEffect(() => {
    languageRef.current = language;
  }, [language]);
  useEffect(() => {
    directNoWakeRef.current = directListenWithoutWakeWord;
  }, [directListenWithoutWakeWord]);
  useEffect(() => {
    wakeWordRef.current = wakeWord;
  }, [wakeWord]);
  useEffect(() => {
    assistantNameRef.current = assistantName;
  }, [assistantName]);
  useEffect(() => {
    ownerVoiceLockRef.current = ownerVoiceLockEnabled;
  }, [ownerVoiceLockEnabled]);
  useEffect(() => {
    ownerVoiceProfileRef.current = ownerVoiceProfile;
  }, [ownerVoiceProfile]);
  useEffect(() => {
    voiceLockStrictnessRef.current = voiceLockStrictness;
  }, [voiceLockStrictness]);

  const isOwnerVoiceLockActive = useCallback(() => {
    return Boolean(ownerVoiceLockRef.current && ownerVoiceProfileRef.current);
  }, []);

  const flashVoiceLockRejected = useCallback((score: number) => {
    const ownerLabel = ownerVoiceProfileRef.current?.ownerName || 'Owner';
    const lang = languageRef.current;
    const msg =
      lang === 'english'
        ? `Voice Lock: Only ${ownerLabel}'s voice can activate Jarvis (${score}% match)`
        : lang === 'urdu'
          ? `وائس لاک: صرف ${ownerLabel} کی آواز سے جاروس ایکٹیو ہوگا (${score}%)`
          : lang === 'hindi'
            ? `वॉइस लॉक: सिर्फ़ ${ownerLabel} की आवाज़ से जार्विस एक्टिव होगा (${score}%)`
            : lang === 'punjabi'
              ? `Voice Lock: Sirf ${ownerLabel} di awaaz naal hi Jarvis chalega (${score}%)`
              : `Voice Lock: Sirf ${ownerLabel} ki awaz se hi Jarvis active hoga (${score}% match)`;
    setLastVoiceVerify({status: 'rejected', score, at: Date.now()});
    setVoiceLockNotice(msg);
    setInterimTranscript('');
    hardware.vibrate('short');
    if (voiceLockNoticeTimerRef.current !== null) {
      window.clearTimeout(voiceLockNoticeTimerRef.current);
    }
    voiceLockNoticeTimerRef.current = window.setTimeout(() => {
      voiceLockNoticeTimerRef.current = null;
      setVoiceLockNotice(null);
    }, 3400);
  }, []);

  const replayGuardRef = useRef<VoiceAntiReplayGuard>(new VoiceAntiReplayGuard());

  const verifyOwnerVoiceGate = useCallback(
    (explicitSignature?: SpeakerVoiceSignature | null): boolean => {
      if (!ownerVoiceLockRef.current || !ownerVoiceProfileRef.current) {
        return true;
      }
      const sig =
        explicitSignature ?? rollingVoiceBufferRef.current.getRecentSignature(3400);
      const res = verifySpeakerVoice(
        sig,
        ownerVoiceProfileRef.current,
        voiceLockStrictnessRef.current
      );
      if (res.matched && sig) {
        const antiReplayVec = sig.mfcc && sig.mfcc.length > 0 ? sig.mfcc : sig.mel;
        const replayCheck = replayGuardRef.current.checkAndRecord(
          antiReplayVec,
          sig.medianPitchHz,
          sig.voicedFrameCount
        );
        if (replayCheck.isReplay) {
          setLastVoiceVerify({status: 'rejected', score: 0, at: Date.now()});
          setVoiceLockNotice(
            languageRef.current === 'english'
              ? 'Voice Security: Recorded replay blocked — please speak live.'
              : 'Voice Security: Recorded replay block kar diya gaya — live bolein.'
          );
          hardware.vibrate('short');
          return false;
        }
        setLastVoiceVerify({status: 'verified', score: res.score, at: Date.now()});
        setVoiceLockNotice(null);
        return true;
      }
      flashVoiceLockRejected(res.score);
      return false;
    },
    [flashVoiceLockRejected]
  );

  // Preload browser voices early so offline fallback male speech is instant
  useEffect(() => {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.getVoices();
      const onVoices = () => window.speechSynthesis.getVoices();
      window.speechSynthesis.addEventListener?.('voiceschanged', onVoices);
      return () => {
        window.speechSynthesis.removeEventListener?.('voiceschanged', onVoices);
      };
    }
  }, []);

  const speechSupported =
    typeof navigator !== 'undefined' &&
    Boolean(navigator.mediaDevices && navigator.mediaDevices.getUserMedia);

  const clearWakeTimers = useCallback(() => {
    if (countdownIntervalRef.current !== null) {
      window.clearInterval(countdownIntervalRef.current);
      countdownIntervalRef.current = null;
    }
  }, []);

  const disarmWake = useCallback(
    (playSleepCue = false) => {
      clearWakeTimers();
      wakeActiveUntilRef.current = 0;
      wakeCycleRef.current = createInitialWakeCycleState();
      speakingWakeAckRef.current = false;
      conversationModeRef.current = 'sleep';
      setConversationMode('sleep');
      setWakeArmed(false);
      setActiveSecondsLeft(0);
      setInterimTranscript('');
      if (playSleepCue) {
        hardware.playTone('sleep');
      }
      // If a silent/music command skipped TTS and returned Jarvis to Inactive,
      // gently re-arm SpeechRecognition wake listening so the owner can immediately say "Jarvis"
      // again to pause, replay, skip, or control playback!
      if (
        shouldKeepWakeWordListenerDuringMedia(
          alwaysListenRef.current,
          modeRef.current
        ) &&
        !turboWakeRecRef.current &&
        turboWakeRestartTimerRef.current === null &&
        !isSpeakingRef.current &&
        !isProcessingRef.current &&
        !isTranscribingRef.current
      ) {
        turboWakeRestartTimerRef.current = window.setTimeout(() => {
          turboWakeRestartTimerRef.current = null;
          if (
            alwaysListenRef.current &&
            modeRef.current === 'handsfree' &&
            !isSpeakingRef.current &&
            !isProcessingRef.current &&
            !isTranscribingRef.current &&
            !turboWakeRecRef.current
          ) {
            startTurboWakeRef.current();
          }
        }, 420);
      }
    },
    [clearWakeTimers]
  );

  const markExecutingCommand = useCallback(() => {
    clearWakeTimers();
    wakeActiveUntilRef.current = 0;
    speakingWakeAckRef.current = false;
    wakeCycleRef.current = {mode: 'active', phase: 'executing_command'};
    conversationModeRef.current = 'active';
    setConversationMode('active');
    setWakeArmed(true);
    setActiveSecondsLeft(0);
  }, [clearWakeTimers]);

  const stopBargeInListener = useCallback(() => {
    const rec = bargeInRecRef.current;
    bargeInRecRef.current = null;
    if (rec) {
      rec.onresult = null;
      rec.onerror = null;
      rec.onend = null;
      try {
        rec.abort();
      } catch {
        try {
          rec.stop();
        } catch {
          // Ignore
        }
      }
    }
  }, []);

  const clearInterimCommitTimer = useCallback(() => {
    if (interimCommitTimerRef.current !== null) {
      window.clearTimeout(interimCommitTimerRef.current);
      interimCommitTimerRef.current = null;
    }
    if (wakeAckTimerRef.current !== null) {
      window.clearTimeout(wakeAckTimerRef.current);
      wakeAckTimerRef.current = null;
    }
  }, []);

  const stopTurboWake = useCallback(() => {
    clearInterimCommitTimer();
    singleSpeechActiveRef.current = false;
    if (turboWakeRestartTimerRef.current !== null) {
      window.clearTimeout(turboWakeRestartTimerRef.current);
      turboWakeRestartTimerRef.current = null;
    }
    const rec = turboWakeRecRef.current;
    turboWakeRecRef.current = null;
    turboWakeLangRef.current = '';
    if (rec) {
      rec.onresult = null;
      rec.onerror = null;
      rec.onend = null;
      try {
        rec.abort();
      } catch {
        try {
          rec.stop();
        } catch {
          // Ignore stop errors
        }
      }
    }
  }, [clearInterimCommitTimer]);

  const releaseRawMicStream = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      try {
        discardNextRecordingRef.current = true;
        recorderRef.current.onstop = null;
        recorderRef.current.stop();
      } catch {
        // Ignore
      }
    }
    recorderRef.current = null;
    chunksRef.current = [];
    setIsRecording(false);

    if (noiseChainRef.current) {
      noiseChainRef.current.dispose();
      noiseChainRef.current = null;
    } else if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => {});
    }
    audioCtxRef.current = null;
    analyserRef.current = null;
    recordingStreamRef.current = null;

    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setAudioLevel(0);
  }, []);

  const releaseMicHardware = useCallback(() => {
    stopTurboWake();
    stopBargeInListener();
    if (speechMeterTimerRef.current !== null) {
      window.clearTimeout(speechMeterTimerRef.current);
      speechMeterTimerRef.current = null;
    }
    releaseRawMicStream();
  }, [releaseRawMicStream, stopBargeInListener, stopTurboWake]);

  const stopListening = useCallback(() => {
    modeRef.current = 'off';
    stopTurboWake();
    stopBargeInListener();
    clearWakeTimers();
    releaseMicHardware();
    wakeCycleRef.current = createInitialWakeCycleState();
    speakingWakeAckRef.current = false;
    conversationModeRef.current = 'sleep';
    setConversationMode('sleep');
    setIsListening(false);
    setIsRecording(false);
    setInterimTranscript('');
    setWakeArmed(false);
    setActiveSecondsLeft(0);
  }, [clearWakeTimers, releaseMicHardware, stopBargeInListener, stopTurboWake]);

  const stopSpeakingInternal = useCallback(
    (keepWakePhase = false) => {
      speakSeqRef.current += 1;
      pendingSpeechRef.current = false;
      if (!keepWakePhase) {
        speakingWakeAckRef.current = false;
      }
      if (browserSpeakTimerRef.current !== null) {
        window.clearTimeout(browserSpeakTimerRef.current);
        browserSpeakTimerRef.current = null;
      }
      stopBargeInListener();
      humanVoicePlayer.stop();
      if (audioElRef.current) {
        audioElRef.current.pause();
        audioElRef.current.currentTime = 0;
        audioElRef.current = null;
      }
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
      if (isSpeakingRef.current) {
        lastSpokeEndedAtRef.current = Date.now();
        echoGuardUntilRef.current = Date.now() + 450;
      }
      isSpeakingRef.current = false;
      setIsSpeaking(false);
      setAudioLevel(0);
      // If owner interrupted Jarvis's command answer, return cleanly to inactive sleep mode
      if (!keepWakePhase && wakeCycleRef.current.phase === 'executing_command') {
        const next = transitionWakeCycle(wakeCycleRef.current, {
          type: 'COMMAND_WORK_FINISHED',
        });
        wakeCycleRef.current = next.state;
        disarmWake(false);
      }
    },
    [disarmWake, stopBargeInListener]
  );

  const stopSpeaking = useCallback(() => {
    stopSpeakingInternal(false);
  }, [stopSpeakingInternal]);

  const startBargeInListener = useCallback(() => {
    // CRITICAL MOBILE AUDIO FIX:
    // On Android/iOS phones and Bluetooth headsets, opening SpeechRecognition while TTS is playing
    // switches OS audio routing from 48kHz A2DP media speaker into muffled 8kHz SCO call mode,
    // which severely distorts Jarvis's voice. Skip simultaneous mic barge-in on mobile devices
    // (users still have instant one-tap Stop on the HUD core + clean post-speech mic resume).
    if (
      isMobileAudioRoutingDevice() ||
      turboWakeDisabledRef.current ||
      bargeInRecRef.current ||
      !isSpeakingRef.current
    ) {
      return;
    }
    const Ctor = getBrowserSpeechRecognitionCtor();
    if (!Ctor) return;
    try {
      const rec = new Ctor();
      rec.continuous = true;
      rec.interimResults = true;
      rec.maxAlternatives = 2;
      rec.lang = recognitionLangFor(languageRef.current);

      rec.onresult = (event) => {
        if (!isSpeakingRef.current) return;
        const startIdx =
          typeof event.resultIndex === 'number' ? event.resultIndex : 0;
        for (let i = startIdx; i < event.results.length; i++) {
          const item = event.results[i];
          const text = (item?.[0]?.transcript || '').trim();
          if (text && isInterruptCommand(text, wakeWordRef.current)) {
            stopSpeaking();
            hardware.playTone('sleep');
            return;
          }
        }
      };

      rec.onerror = () => {
        // Ignore transient barge-in errors quietly
      };

      rec.onend = () => {
        if (bargeInRecRef.current === rec) {
          bargeInRecRef.current = null;
        }
      };

      bargeInRecRef.current = rec;
      rec.start();
    } catch {
      bargeInRecRef.current = null;
    }
  }, [stopSpeaking]);

  const armWakeForWindow = useCallback(
    (playWakeCue = true) => {
      clearWakeTimers();
      const now = Date.now();
      wakeActiveUntilRef.current = now + ACTIVE_TIMEOUT_MS;
      wakeCycleRef.current = {mode: 'active', phase: 'awaiting_command'};
      conversationModeRef.current = 'active';
      sleepPendingRef.current = false;
      setConversationMode('active');
      setWakeArmed(true);
      setActiveSecondsLeft(ACTIVE_TIMEOUT_SECONDS);
      if (playWakeCue && now - lastWakeCueAtRef.current > 1500) {
        lastWakeCueAtRef.current = now;
        hardware.playTone('wake');
        hardware.vibrate('short');
      }

      countdownIntervalRef.current = window.setInterval(() => {
        if (
          isProcessingRef.current ||
          isSpeakingRef.current ||
          isTranscribingRef.current ||
          wakeCycleRef.current.phase === 'executing_command'
        ) {
          return;
        }
        const remMs = wakeActiveUntilRef.current - Date.now();
        if (remMs <= 0) {
          const timeoutNext = transitionWakeCycle(wakeCycleRef.current, {
            type: 'AWAITING_COMMAND_TIMEOUT',
          });
          wakeCycleRef.current = timeoutNext.state;
          disarmWake(timeoutNext.playSleepCue);
          if (modeRef.current === 'single') {
            if (recorderRef.current?.state === 'recording') {
              discardNextRecordingRef.current = !vadStateRef.current.speechDetected;
              try {
                recorderRef.current.stop();
              } catch {
                // Ignore
              }
            }
            const canRunLayerA =
              !turboWakeDisabledRef.current &&
              Boolean(getBrowserSpeechRecognitionCtor());
            if (alwaysListenRef.current && (streamRef.current || canRunLayerA)) {
              modeRef.current = 'handsfree';
              if (canRunLayerA) {
                startTurboWakeRef.current();
              }
            } else {
              modeRef.current = 'off';
              setIsListening(false);
              window.setTimeout(() => {
                if (modeRef.current === 'off') releaseMicHardware();
              }, 300);
            }
          }
        } else {
          setActiveSecondsLeft(Math.ceil(remMs / 1000));
        }
      }, 250);
    },
    [clearWakeTimers, disarmWake, releaseMicHardware]
  );

  const dispatchCommandSafe = useCallback(
    (rawText: string) => {
      const cleaned = rawText.trim();
      if (cleaned.length < 2) return;
      const now = Date.now();

      // Reject Jarvis's own trailing voice echo from ever becoming a new command!
      if (
        isLikelySelfEcho(
          cleaned,
          lastSpokenTextRef.current,
          now - lastSpokeEndedAtRef.current < 1600
        )
      ) {
        return;
      }

      if (
        lastDispatchedRef.current.text.toLowerCase() === cleaned.toLowerCase() &&
        now - lastDispatchedRef.current.at < 2200
      ) {
        return;
      }
      clearInterimCommitTimer();
      hasPendingInterimRef.current = false;
      lastDispatchedRef.current = {text: cleaned, at: now};

      if (isSleepCommand(cleaned, wakeWordRef.current)) {
        // Explicit "Go to sleep" / "Stop listening" / "Good night Jarvis" -> return to INACTIVE SLEEP MODE
        sleepPendingRef.current = true;
        disarmWake(false);
      } else {
        // Strict single-command cycle: mark command as executing so Jarvis automatically
        // returns to INACTIVE (sleep) mode as soon as this command & reply finish!
        markExecutingCommand();
      }

      setInterimTranscript('');
      hardware.vibrate('short');
      onCommandRef.current(cleaned);
    },
    [clearInterimCommitTimer, disarmWake, markExecutingCommand]
  );

  const extractBestAlternative = useCallback(
    (resItem: SpeechRecognitionResultLike | undefined): string => {
      if (!resItem || !resItem.length) return '';
      const alts: string[] = [];
      const count = Math.min(5, resItem.length);
      for (let j = 0; j < count; j++) {
        const t = (resItem[j]?.transcript || '').trim();
        if (t) alts.push(t);
      }
      const effectiveSens = resolveEffectiveWakeSensitivity(
        wakeSensitivityRef.current,
        isMediaPlayingRef.current
      );
      return pickBestSpeechAlternative(
        alts,
        wakeWordRef.current,
        assistantNameRef.current,
        effectiveSens
      );
    },
    []
  );

  const startTurboWakeRef = useRef<() => void>(() => {});

  const startTurboWake = useCallback(() => {
    if (
      turboWakeDisabledRef.current ||
      !alwaysListenRef.current ||
      modeRef.current !== 'handsfree' ||
      isSpeakingRef.current ||
      isProcessingRef.current ||
      isTranscribingRef.current ||
      turboWakeRecRef.current ||
      (isOwnerVoiceLockActive() && isMobileAudioRoutingDevice())
    ) {
      return;
    }

    const Ctor = getBrowserSpeechRecognitionCtor();
    if (!Ctor) {
      turboWakeDisabledRef.current = true;
      return;
    }

    try {
      const rec = new Ctor();
      const targetLang = recognitionLangFor(languageRef.current);
      rec.continuous = true;
      rec.interimResults = true;
      rec.maxAlternatives = 5;
      rec.lang = targetLang;

      // Accumulates multi-clause final segments within one hands-free utterance
      // so natural mid-sentence pauses never chop a user's command in half.
      let activeFinalParts: string[] = [];
      let pendingCommitText = '';
      let ownerVerifiedForUtterance = false;

      const discardStaleLayerB = () => {
        if (recorderRef.current && recorderRef.current.state === 'recording') {
          discardNextRecordingRef.current = true;
          try {
            recorderRef.current.stop();
          } catch {
            // Ignore
          }
        }
      };

      const pulseVoiceMeter = (textLen: number) => {
        if (isSpeakingRef.current) return;
        setAudioLevel(Math.min(92, 42 + textLen * 2));
        if (speechMeterTimerRef.current !== null) {
          window.clearTimeout(speechMeterTimerRef.current);
        }
        speechMeterTimerRef.current = window.setTimeout(() => {
          speechMeterTimerRef.current = null;
          if (!isSpeakingRef.current && !streamRef.current) {
            setAudioLevel(0);
          }
        }, 420);
      };

      const scheduleStableCommit = (cmdText: string, isFinal: boolean) => {
        clearInterimCommitTimer();
        const trimmed = normalizeRecognizedSpeech(cmdText);
        if (trimmed.length < 2) return;
        pendingCommitText = trimmed;
        const settleMs = computeSpeechCommitDelayMs(trimmed, isFinal);
        interimCommitTimerRef.current = window.setTimeout(() => {
          interimCommitTimerRef.current = null;
          if (
            turboWakeRecRef.current !== rec ||
            isSpeakingRef.current ||
            isProcessingRef.current ||
            isTranscribingRef.current
          ) {
            return;
          }
          // Airtight Owner Voice Lock check before dispatching any command (including interim-only commits)
          if (
            isOwnerVoiceLockActive() &&
            !ownerVerifiedForUtterance &&
            !verifyOwnerVoiceGate()
          ) {
            activeFinalParts = [];
            pendingCommitText = '';
            pendingWakeAckRef.current = false;
            return;
          }
          const toDispatch = pendingCommitText;
          activeFinalParts = [];
          pendingCommitText = '';
          ownerVerifiedForUtterance = false;
          pendingWakeAckRef.current = false;
          discardStaleLayerB();
          stopTurboWake();
          dispatchCommandSafe(toDispatch);
        }, settleMs);
      };

      // Instant 0ms wake activation — never wait 240ms or wipe activeFinalParts while
      // the owner is already speaking their command right after saying "Jarvis".
      const activateWakeImmediately = () => {
        pendingWakeAckRef.current = false;
        const wakeOnly = transitionWakeCycle(wakeCycleRef.current, {
          type: 'WAKE_ONLY',
          ownerVerified: true,
        });
        wakeCycleRef.current = wakeOnly.state;
        armWakeForWindow(true);
      };

      rec.onresult = (event) => {
        lastWakeEventAtRef.current = Date.now();
        if (
          isSpeakingRef.current ||
          isProcessingRef.current ||
          isTranscribingRef.current ||
          Date.now() < echoGuardUntilRef.current
        ) {
          return;
        }

        const startIdx = typeof event.resultIndex === 'number' ? event.resultIndex : 0;
        const finalSegments: string[] = [];
        const interimSegments: string[] = [];
        const allAlternatives: string[] = [];
        const finalAlternatives: string[] = [];
        for (let i = startIdx; i < event.results.length; i++) {
          const resItem = event.results[i];
          const text = extractBestAlternative(resItem);
          const altCount = Math.min(5, resItem?.length || 0);
          for (let j = 0; j < altCount; j++) {
            const altText = normalizeRecognizedSpeech(resItem[j]?.transcript || '');
            if (altText) {
              allAlternatives.push(altText);
              if (resItem.isFinal) finalAlternatives.push(altText);
            }
          }
          if (!text) continue;
          if (resItem.isFinal) {
            finalSegments.push(text);
          } else {
            interimSegments.push(text);
          }
        }

        const finalChunk = normalizeRecognizedSpeech(
          mergeSpeechRecognitionSegments(finalSegments)
        );
        const interimChunk = normalizeRecognizedSpeech(
          mergeSpeechRecognitionSegments(interimSegments)
        );

        const now = Date.now();
        hasPendingInterimRef.current = Boolean(interimChunk && !finalChunk);
        const combined = normalizeRecognizedSpeech(
          mergeSpeechRecognitionSegments(
            [finalChunk, interimChunk].filter(Boolean)
          )
        );
        if (!combined) return;

        // Strict echo rejection right after Jarvis finishes speaking
        if (
          isLikelySelfEcho(
            combined,
            lastSpokenTextRef.current,
            now - lastSpokeEndedAtRef.current < 1600
          )
        ) {
          return;
        }

        pulseVoiceMeter(combined.length);

        const effectiveWakeSens = resolveEffectiveWakeSensitivity(
          wakeSensitivityRef.current,
          isMediaPlayingRef.current
        );
        const wake = detectWakeAcrossAlternatives(
          [combined, ...allAlternatives],
          wakeWordRef.current,
          assistantNameRef.current,
          effectiveWakeSens
        );

        if (wake.detected) {
          // Owner Voice Lock gate: reject stranger wake words before arming or replying!
          if (
            isOwnerVoiceLockActive() &&
            !ownerVerifiedForUtterance &&
            !verifyOwnerVoiceGate()
          ) {
            activeFinalParts = [];
            pendingCommitText = '';
            ownerVerifiedForUtterance = false;
            pendingWakeAckRef.current = false;
            clearInterimCommitTimer();
            return;
          }
          ownerVerifiedForUtterance = true;
          const enteredFromSleep = wakeCycleRef.current.phase === 'idle_sleep';
          if (enteredFromSleep) {
            pendingWakeAckRef.current = true;
          }
          discardStaleLayerB();
          if (now - lastWakeCueAtRef.current > 1500) {
            armWakeForWindow(true);
          } else {
            wakeActiveUntilRef.current = now + ACTIVE_TIMEOUT_MS;
            wakeCycleRef.current = {mode: 'active', phase: 'awaiting_command'};
            conversationModeRef.current = 'active';
            setConversationMode('active');
            setWakeArmed(true);
            setActiveSecondsLeft(ACTIVE_TIMEOUT_SECONDS);
          }
          const cleanedCmdAfterWake = normalizeRecognizedSpeech(
            wake.commandAfterWake
          );
          setInterimTranscript(
            cleanedCmdAfterWake.length >= 2
              ? cleanedCmdAfterWake
              : isMediaPlayingRef.current
                ? languageRef.current === 'english'
                  ? 'Active — say pause, replay, next song...'
                  : 'Active — bolein (pause, replay, next song...)'
                : listeningPromptFor(languageRef.current)
          );

          if (finalChunk) {
            const finalWake = detectWakeAcrossAlternatives(
              [finalChunk, ...finalAlternatives],
              wakeWordRef.current,
              assistantNameRef.current,
              effectiveWakeSens
            );
            const finalCmd = normalizeRecognizedSpeech(finalWake.commandAfterWake);
            if (finalWake.detected && finalCmd.length >= 2) {
              pendingWakeAckRef.current = false;
              activeFinalParts = [finalCmd];
              const liveDisplay = interimChunk
                ? normalizeRecognizedSpeech(
                    mergeSpeechRecognitionSegments([...activeFinalParts, interimChunk])
                  )
                : finalCmd;
              setInterimTranscript(liveDisplay);
              scheduleStableCommit(liveDisplay, !interimChunk);
              return;
            }
            // Owner said ONLY "Jarvis" -> already armed at 0ms above!
            // Only reset partial buffers if no follow-up interim words are already streaming in.
            if (finalWake.detected && !finalCmd) {
              pendingWakeAckRef.current = false;
              if (!interimChunk) {
                activeFinalParts = [];
                pendingCommitText = '';
                clearInterimCommitTimer();
                setInterimTranscript(
                  isMediaPlayingRef.current
                    ? languageRef.current === 'english'
                      ? 'Active — say pause, replay, next song...'
                      : 'Active — bolein (pause, replay, next song...)'
                    : listeningPromptFor(languageRef.current)
                );
              }
              return;
            }
          }
          if (cleanedCmdAfterWake.length >= 2) {
            pendingWakeAckRef.current = false;
            scheduleStableCommit(cleanedCmdAfterWake, false);
          } else if (pendingWakeAckRef.current) {
            activateWakeImmediately();
          }
          return;
        }

        // STRICT WAKE CYCLE: ONLY accept speech without "Jarvis" if Jarvis was JUST woken up
        // (phase === 'awaiting_command') or in Pocket Direct mode (disabled while a song plays
        // so song lyrics can NEVER trigger commands!).
        if (
          wakeCycleRef.current.phase === 'awaiting_command' ||
          (directNoWakeRef.current && !isMediaPlayingRef.current)
        ) {
          if (
            isOwnerVoiceLockActive() &&
            finalChunk &&
            !ownerVerifiedForUtterance &&
            !verifyOwnerVoiceGate()
          ) {
            activeFinalParts = [];
            pendingCommitText = '';
            ownerVerifiedForUtterance = false;
            clearInterimCommitTimer();
            return;
          }
          if (finalChunk) {
            ownerVerifiedForUtterance = true;
          }
          pendingWakeAckRef.current = false;
          if (wakeCycleRef.current.phase === 'awaiting_command') {
            wakeActiveUntilRef.current = now + ACTIVE_TIMEOUT_MS;
            setActiveSecondsLeft(ACTIVE_TIMEOUT_SECONDS);
          }
          if (finalChunk) {
            activeFinalParts.push(finalChunk);
          }
          const mergedAll = normalizeRecognizedSpeech(
            mergeSpeechRecognitionSegments(
              interimChunk
                ? [...activeFinalParts, interimChunk]
                : [...activeFinalParts]
            )
          );
          if (mergedAll.length >= 2) {
            setInterimTranscript(mergedAll);
            scheduleStableCommit(mergedAll, Boolean(finalChunk && !interimChunk));
          }
        }
      };

      rec.onerror = (ev) => {
        const code = String(ev?.error || '');
        turboWakeLastErrorRef.current = code;
        if (
          code === 'not-allowed' ||
          code === 'service-not-allowed' ||
          code === 'language-not-supported'
        ) {
          turboWakeDisabledRef.current = true;
          stopTurboWake();
          if (code === 'not-allowed' || code === 'service-not-allowed') {
            setMicError(
              'Microphone permission blocked hai. Browser settings se Microphone Allow karein.'
            );
          }
        } else if (code === 'audio-capture') {
          // Release any conflicting raw stream so SpeechRecognition can cleanly re-acquire mic
          releaseRawMicStream();
        }
      };

      rec.onend = () => {
        clearInterimCommitTimer();
        hasPendingInterimRef.current = false;
        const leftover = normalizeRecognizedSpeech(
          pendingCommitText || mergeSpeechRecognitionSegments(activeFinalParts)
        );
        const wasVerified = ownerVerifiedForUtterance;
        activeFinalParts = [];
        pendingCommitText = '';
        ownerVerifiedForUtterance = false;
        if (turboWakeRecRef.current === rec) {
          turboWakeRecRef.current = null;
          turboWakeLangRef.current = '';
          turboWakeStartedAtRef.current = 0;
        }
        // If browser ended recognition right after owner finished speaking, never drop their phrase
        // (while still strictly enforcing wake-cycle state & owner voice lock!).
        if (
          leftover.length >= 2 &&
          !isSpeakingRef.current &&
          !isProcessingRef.current &&
          !isTranscribingRef.current &&
          (wakeCycleRef.current.phase === 'awaiting_command' ||
            (directNoWakeRef.current && !isMediaPlayingRef.current))
        ) {
          if (!isOwnerVoiceLockActive() || wasVerified || verifyOwnerVoiceGate()) {
            discardStaleLayerB();
            dispatchCommandSafe(leftover);
            return;
          }
        }
        if (
          !turboWakeDisabledRef.current &&
          alwaysListenRef.current &&
          modeRef.current === 'handsfree' &&
          !isSpeakingRef.current &&
          !isProcessingRef.current &&
          !isTranscribingRef.current
        ) {
          const delayMs =
            turboWakeLastErrorRef.current === 'network' ? 950 : 80;
          turboWakeLastErrorRef.current = '';
          if (turboWakeRestartTimerRef.current !== null) {
            window.clearTimeout(turboWakeRestartTimerRef.current);
          }
          turboWakeRestartTimerRef.current = window.setTimeout(() => {
            turboWakeRestartTimerRef.current = null;
            startTurboWakeRef.current();
          }, delayMs);
        }
      };

      turboWakeRecRef.current = rec;
      turboWakeLangRef.current = targetLang;
      const startedAt = Date.now();
      turboWakeStartedAtRef.current = startedAt;
      lastWakeEventAtRef.current = startedAt;
      rec.start();
    } catch {
      turboWakeRecRef.current = null;
      turboWakeLangRef.current = '';
      turboWakeStartedAtRef.current = 0;
      // Fast 220ms self-recovery if browser threw InvalidStateError while releasing mic
      if (
        !turboWakeDisabledRef.current &&
        alwaysListenRef.current &&
        modeRef.current === 'handsfree' &&
        !isSpeakingRef.current &&
        !isProcessingRef.current &&
        !isTranscribingRef.current &&
        turboWakeRestartTimerRef.current === null
      ) {
        turboWakeRestartTimerRef.current = window.setTimeout(() => {
          turboWakeRestartTimerRef.current = null;
          startTurboWakeRef.current();
        }, 220);
      }
    }
  }, [
    armWakeForWindow,
    clearInterimCommitTimer,
    dispatchCommandSafe,
    extractBestAlternative,
    releaseRawMicStream,
    stopTurboWake,
  ]);

  useEffect(() => {
    startTurboWakeRef.current = startTurboWake;
  }, [startTurboWake]);

  const beginRecordingRef = useRef<
    (stream: MediaStream, captureMode: 'single' | 'handsfree') => void
  >(() => {});

  const handleRecognizedTranscript = useCallback(
    (transcript: string, captureMode: 'single' | 'handsfree') => {
      const clean = transcript.trim();
      const now = Date.now();

      if (isUnclearTranscript(clean)) {
        if (captureMode === 'single') {
          const prompt = repeatPromptFor(languageRef.current);
          setInterimTranscript(prompt);
          window.setTimeout(() => {
            setInterimTranscript((prev) => (prev === prompt ? '' : prev));
          }, 3200);
        }
        return;
      }

      if (
        isLikelySelfEcho(
          clean,
          lastSpokenTextRef.current,
          now - lastSpokeEndedAtRef.current < 1600
        )
      ) {
        return;
      }

      const effectiveWakeSens = resolveEffectiveWakeSensitivity(
        wakeSensitivityRef.current,
        isMediaPlayingRef.current
      );
      const wakeResult = detectWakeWord(
        clean,
        wakeWordRef.current,
        assistantNameRef.current,
        effectiveWakeSens
      );

      // Direct Tap-to-Speak or Pocket direct mode (disabled during music so song lyrics never trigger!)
      if (
        captureMode === 'single' ||
        (directNoWakeRef.current && !isMediaPlayingRef.current)
      ) {
        if (wakeResult.detected && !wakeResult.commandAfterWake) {
          armWakeForWindow(true);
          setInterimTranscript(
            isMediaPlayingRef.current
              ? languageRef.current === 'english'
                ? 'Active — say pause, replay, next song...'
                : 'Active — bolein (pause, replay, next song...)'
              : listeningPromptFor(languageRef.current)
          );
          return;
        }
        dispatchCommandSafe(
          wakeResult.detected && wakeResult.commandAfterWake
            ? wakeResult.commandAfterWake
            : clean
        );
        return;
      }

      // Hands-free owner wake-word cycle (Instant wake + Multi-command follow-up session!)
      if (wakeResult.detected) {
        if (wakeResult.commandAfterWake.length >= 2) {
          const t = transitionWakeCycle(wakeCycleRef.current, {
            type: 'WAKE_WITH_COMMAND',
            ownerVerified: true,
          });
          wakeCycleRef.current = t.state;
          if (now - lastWakeCueAtRef.current > 1200) {
            lastWakeCueAtRef.current = now;
            hardware.playTone('wake');
          }
          dispatchCommandSafe(wakeResult.commandAfterWake);
        } else {
          // Owner said ONLY "Jarvis" -> INSTANT wake with 0ms chime & live mic (zero network lag!)
          const t = transitionWakeCycle(wakeCycleRef.current, {
            type: 'WAKE_ONLY',
            ownerVerified: true,
          });
          wakeCycleRef.current = t.state;
          armWakeForWindow(true);
          setInterimTranscript(
            isMediaPlayingRef.current
              ? languageRef.current === 'english'
                ? 'Active — say pause, replay, next song...'
                : 'Active — bolein (pause, replay, next song...)'
              : listeningPromptFor(languageRef.current)
          );
        }
      } else {
        const t = transitionWakeCycle(wakeCycleRef.current, {
          type: 'SPEECH_WITHOUT_WAKE',
          ownerVerified: true,
        });
        if (t.acceptCommand) {
          wakeCycleRef.current = t.state;
          dispatchCommandSafe(clean);
        }
      }
    },
    [armWakeForWindow, dispatchCommandSafe]
  );

  const transcribeBlobAndDispatch = useCallback(
    async (blob: Blob, captureMode: 'single' | 'handsfree') => {
      if (blob.size < 300) {
        setInterimTranscript('');
        return;
      }
      // Offline guard: never hang or throw raw fetch errors when there is no internet
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        setInterimTranscript('');
        if (captureMode === 'single') {
          setMicError(
            languageRef.current === 'english'
              ? 'You are offline — type any device command (call, SMS, flashlight, camera, alarm, timer) or use on-device voice.'
              : languageRef.current === 'urdu'
                ? 'انٹرنیٹ آف لائن ہے — کال، فلیش لائٹ، ایس ایم ایس، کیمرہ، الارم یا ٹائمر کے لیے ٹائپ کریں۔'
                : 'Internet offline hai — call, flashlight, SMS, camera, alarm ya timer ke liye neeche type karein ya Tools tab use karein.'
          );
        }
        return;
      }
      isTranscribingRef.current = true;
      setIsTranscribing(true);
      setInterimTranscript(transcribingPromptFor(languageRef.current));

      try {
        // Owner Voice Lock: verify recorded PCM speaker biometrics locally BEFORE calling /api/transcribe!
        if (isOwnerVoiceLockActive()) {
          let blobSig = await extractSpeakerSignatureFromBlob(blob);
          if (!blobSig || blobSig.voicedFrameCount < 3) {
            blobSig = rollingVoiceBufferRef.current.getRecentSignature(4000);
          }
          if (!verifyOwnerVoiceGate(blobSig)) {
            setInterimTranscript('');
            return;
          }
        }

        const {base64, mimeType} = await blobToGeminiAudio(blob);
        const transcribeTimeoutMs = Math.max(
          11500,
          getAssistantTimeouts().transcribeMs
        );
        const payloadJson = JSON.stringify({
          audioBase64: base64,
          mimeType,
          language: languageRef.current,
          noiseShield: noiseShieldRef.current,
        });

        let resp: Response | null = null;
        let lastNetErr: unknown = null;
        for (let attempt = 0; attempt < 2; attempt++) {
          const controller = new AbortController();
          const abortTimer = window.setTimeout(
            () => controller.abort(),
            transcribeTimeoutMs
          );
          try {
            resp = await fetch('/api/transcribe', {
              method: 'POST',
              headers: {'Content-Type': 'application/json'},
              signal: controller.signal,
              body: payloadJson,
            });
            if (resp.ok || resp.status < 500) {
              break;
            }
            if (attempt === 0) {
              await new Promise((r) => window.setTimeout(r, 450));
            }
          } catch (netErr) {
            lastNetErr = netErr;
            if (
              attempt === 0 &&
              (typeof navigator === 'undefined' || navigator.onLine !== false)
            ) {
              await new Promise((r) => window.setTimeout(r, 450));
              continue;
            }
            throw netErr;
          } finally {
            window.clearTimeout(abortTimer);
          }
        }
        if (!resp) {
          throw lastNetErr || new Error('Transcription failed.');
        }
        const data = (await resp.json()) as {transcript?: string; error?: string};
        if (!resp.ok) {
          throw new Error(data.error || `Transcription error (${resp.status})`);
        }
        const transcript = normalizeRecognizedSpeech(data.transcript || '');
        setInterimTranscript('');
        if (transcript.length >= 2) {
          setMicError(null);
          handleRecognizedTranscript(transcript, captureMode);
        } else if (captureMode === 'single') {
          setInterimTranscript(
            languageRef.current === 'urdu'
              ? 'آواز صاف نہیں آئی، دوبارہ بولیں'
              : languageRef.current === 'english'
                ? 'Could not hear clearly — tap and speak again'
                : 'Awaaz saaf nahi aayi — mic dabakar dobara bolein'
          );
          window.setTimeout(() => {
            setInterimTranscript((prev) =>
              prev.includes('saaf nahi') ||
              prev.includes('Could not hear') ||
              prev.includes('آواز صاف')
                ? ''
                : prev
            );
          }, 3000);
        }
      } catch (err: unknown) {
        if (captureMode === 'single') {
          const isTimeout = err instanceof DOMException && err.name === 'AbortError';
          setMicError(
            isTimeout
              ? 'Internet slow hone ki wajah se voice timeout ho gaya — dobara bolein.'
              : err instanceof Error
                ? err.message
                : 'Voice samajhne mein masla hua. Please dobara bolein.'
          );
        }
        setInterimTranscript('');
      } finally {
        isTranscribingRef.current = false;
        setIsTranscribing(false);
        if (captureMode === 'single') {
          if (alwaysListenRef.current && streamRef.current) {
            modeRef.current = 'handsfree';
            startTurboWakeRef.current();
          } else if (modeRef.current === 'single' && !wakeActiveUntilRef.current) {
            modeRef.current = 'off';
            setIsListening(false);
          }
        } else if (alwaysListenRef.current && modeRef.current === 'handsfree') {
          startTurboWakeRef.current();
        }
      }
    },
    [handleRecognizedTranscript]
  );

  const ensureMicStream = useCallback(
    async (silentOnError = false): Promise<MediaStream | null> => {
      if (
        streamRef.current &&
        streamRef.current.getAudioTracks().some((t) => t.readyState === 'live')
      ) {
        if (audioCtxRef.current && audioCtxRef.current.state === 'suspended') {
          audioCtxRef.current.resume().catch(() => {});
        }
        return streamRef.current;
      }

      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        if (!silentOnError) {
          setMicError(
            'Is browser mein microphone support available nahi hai. Chrome ya Safari mein kholein.'
          );
        }
        return null;
      }

      try {
        const baseAudioConstraints: MediaTrackConstraints = {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
          channelCount: 1,
        };

        let stream: MediaStream;
        try {
          // Always use the clean default system microphone (never force Bluetooth SCO/HFP mode
          // which degrades wake accuracy and silences song playback on mobile phones).
          stream = await navigator.mediaDevices.getUserMedia({
            audio: baseAudioConstraints,
            video: false,
          });
        } catch {
          stream = await navigator.mediaDevices.getUserMedia({
            audio: true,
            video: false,
          });
        }

        const activeTrack = stream.getAudioTracks()[0];
        setActiveMicLabel(activeTrack?.label || 'Microphone');

        stream.getAudioTracks().forEach((track) => {
          track.onended = () => {
            if (streamRef.current === stream) {
              streamRef.current = null;
              setIsListening(false);
              setIsRecording(false);
              modeRef.current = 'off';
            }
          };
        });

        streamRef.current = stream;

        if (noiseChainRef.current) {
          noiseChainRef.current.dispose();
          noiseChainRef.current = null;
        }
        const chain = await createNoiseFilteredMicChain(
          stream,
          noiseShieldRef.current
        );
        noiseChainRef.current = chain;
        audioCtxRef.current = chain.ctx;
        analyserRef.current = chain.analyser;
        recordingStreamRef.current = chain.recordingStream;

        setMicError(null);
        onMicPermissionChange?.();
        return stream;
      } catch (err: unknown) {
        onMicPermissionChange?.();
        if (!silentOnError) {
          setMicError(formatMicOpenError(err));
        }
        return null;
      }
    },
    [onMicPermissionChange]
  );

  const beginMediaRecording = useCallback(
    (stream: MediaStream, captureMode: 'single' | 'handsfree') => {
      if (typeof MediaRecorder === 'undefined') {
        setMicError('Is browser mein voice recording support nahi hai.');
        return;
      }
      if (recorderRef.current && recorderRef.current.state === 'recording') {
        return;
      }

      chunksRef.current = [];
      discardNextRecordingRef.current = false;
      const mime = pickSupportedAudioMime();
      const targetBitrate = getOptimalAudioBitrate();
      const captureSource = recordingStreamRef.current || stream;
      let recorder: MediaRecorder;
      try {
        recorder = mime
          ? new MediaRecorder(captureSource, {
              mimeType: mime,
              audioBitsPerSecond: targetBitrate,
            })
          : new MediaRecorder(captureSource);
      } catch {
        recorder = new MediaRecorder(stream);
      }

      recorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) chunksRef.current.push(e.data);
      };

      recorder.onstop = () => {
        const recorded = chunksRef.current;
        const shouldDiscard = discardNextRecordingRef.current;
        chunksRef.current = [];
        discardNextRecordingRef.current = false;
        recorderRef.current = null;
        setIsRecording(false);

        if (shouldDiscard || recorded.length === 0) {
          if (captureMode === 'single' && !alwaysListenRef.current) {
            modeRef.current = 'off';
            setIsListening(false);
          }
          return;
        }

        const blob = new Blob(recorded, {
          type: mime || recorded[0]?.type || 'audio/webm',
        });
        transcribeBlobAndDispatch(blob, captureMode);
      };

      const now = Date.now();
      vadStateRef.current.startedAt = now;
      vadStateRef.current.lastLoudAt = now;
      vadStateRef.current.speechDetected = captureMode === 'handsfree';

      recorderRef.current = recorder;
      setIsRecording(true);
      recorder.start(200);
    },
    [transcribeBlobAndDispatch]
  );

  useEffect(() => {
    beginRecordingRef.current = beginMediaRecording;
  }, [beginMediaRecording]);

  const startMonitorLoop = useCallback(
    (stream: MediaStream) => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
      const runtimeProfile = detectDeviceRuntimeProfile();
      const fftLen = analyserRef.current ? analyserRef.current.fftSize : 512;
      const dataArray = new Uint8Array(fftLen);
      const floatArray = new Float32Array(fftLen);
      const freqArray = new Uint8Array(
        analyserRef.current ? analyserRef.current.frequencyBinCount : 256
      );
      lastFrameAtRef.current = Date.now();
      let lastTickProcessedAt = 0;

      const tick = () => {
        if (modeRef.current === 'off' || !streamRef.current) {
          setAudioLevel(0);
          rafRef.current = null;
          return;
        }

        const now = Date.now();
        // Throttle VAD + biometric work on low-end/mobile phones to keep UI silky smooth & save battery
        if (now - lastTickProcessedAt < runtimeProfile.vadIntervalMs) {
          rafRef.current = requestAnimationFrame(tick);
          return;
        }
        lastTickProcessedAt = now;

        const dtMs = Math.min(120, Math.max(8, now - lastFrameAtRef.current));
        lastFrameAtRef.current = now;

        let rms = 0;
        let speechBandSnr: number | undefined;
        if (analyserRef.current) {
          analyserRef.current.getByteTimeDomainData(dataArray);
          rms = computeTimeDomainRms(dataArray);
          const needFreq =
            noiseShieldRef.current ||
            (ownerVoiceLockRef.current && Boolean(ownerVoiceProfileRef.current));
          if (needFreq) {
            analyserRef.current.getByteFrequencyData(freqArray);
            const sr = audioCtxRef.current?.sampleRate || 48000;
            if (noiseShieldRef.current) {
              const metrics = computeSpeechBandMetrics(freqArray, sr);
              speechBandSnr = metrics.snrRatio;
            }
            // Feed rolling speaker biometric buffer with high-precision Float32 PCM matching enrollment 1:1
            if (
              ownerVoiceLockRef.current &&
              ownerVoiceProfileRef.current &&
              !isSpeakingRef.current &&
              now >= echoGuardUntilRef.current &&
              now - lastBioSampleAtRef.current >= 36
            ) {
              lastBioSampleAtRef.current = now;
              let hasFloat = false;
              if (typeof analyserRef.current.getFloatTimeDomainData === 'function') {
                try {
                  analyserRef.current.getFloatTimeDomainData(floatArray);
                  hasFloat = true;
                } catch {
                  hasFloat = false;
                }
              }
              const bioFrame = extractFrameFeaturesFromAnalyser({
                timeDomainFloat: hasFloat ? floatArray : undefined,
                timeDomainByte: hasFloat ? undefined : dataArray,
                freqByte: freqArray,
                sampleRate: sr,
                minRms: 0.01,
                nowMs: now,
              });
              if (bioFrame) {
                rollingVoiceBufferRef.current.push(bioFrame, now);
              }
            }
          }
        }

        if (!isSpeakingRef.current) {
          setAudioLevel(rmsToMeterLevel(rms));
        }

        if (
          isSpeakingRef.current ||
          isProcessingRef.current ||
          isTranscribingRef.current ||
          now < echoGuardUntilRef.current
        ) {
          rafRef.current = requestAnimationFrame(tick);
          return;
        }

        const recActive = recorderRef.current?.state === 'recording';
        const currentMode = modeRef.current;

        const {action, isLoud} = evaluateVadFrame({
          state: vadStateRef.current,
          rms,
          now,
          dtMs,
          isRecording: recActive,
          mode: currentMode,
          noiseShield: noiseShieldRef.current,
          wakeSensitivity: wakeSensitivityRef.current,
          speechBandSnr,
          activeTimeoutMs: ACTIVE_TIMEOUT_MS,
          maxHandsfreeMs: isMediaPlayingRef.current ? 4500 : 7500,
        });

        if (currentMode === 'single') {
          if (isLoud) {
            wakeActiveUntilRef.current = now + ACTIVE_TIMEOUT_MS;
            setActiveSecondsLeft(ACTIVE_TIMEOUT_SECONDS);
          }

          if (action === 'stop_send') {
            if (recorderRef.current?.state === 'recording') {
              discardNextRecordingRef.current = false;
              recorderRef.current.stop();
            }
            disarmWake(false);
            if (alwaysListenRef.current) {
              modeRef.current = 'handsfree';
            } else {
              modeRef.current = 'off';
              setIsListening(false);
              window.setTimeout(() => {
                if (modeRef.current === 'off') releaseMicHardware();
              }, 350);
              rafRef.current = null;
              return;
            }
          } else if (action === 'stop_silent') {
            if (recorderRef.current?.state === 'recording') {
              discardNextRecordingRef.current = true;
              recorderRef.current.stop();
            }
            disarmWake(true);
            if (alwaysListenRef.current) {
              modeRef.current = 'handsfree';
            } else {
              modeRef.current = 'off';
              setIsListening(false);
              window.setTimeout(() => {
                if (modeRef.current === 'off') releaseMicHardware();
              }, 350);
              rafRef.current = null;
              return;
            }
          }
        } else if (currentMode === 'handsfree') {
          const isOnlineNow =
            typeof navigator === 'undefined' || navigator.onLine !== false;
          const turboHealthy =
            Boolean(turboWakeRecRef.current) && !turboWakeDisabledRef.current;

          // During song playback:
          // - When Layer A SpeechRecognition is active (turboHealthy), NEVER compete with MediaRecorder.
          // - When Layer A is unavailable on this browser/mode, allow Layer B ONLY on a strong near-field
          //   human voice spike (ignoring steady background music) while handleRecognizedTranscript strictly
          //   requires the "Jarvis" wake word!
          if (shouldPauseContinuousMicForMedia(isMediaPlayingRef.current, currentMode)) {
            if (turboHealthy) {
              if (recActive) {
                discardNextRecordingRef.current = true;
                recorderRef.current?.stop();
              }
              rafRef.current = requestAnimationFrame(tick);
              return;
            }
            const strongNearFieldVoice =
              speechBandSnr === undefined
                ? rms >= 0.055
                : speechBandSnr >= 1.65 && rms >= 0.042;
            if (action === 'start' && !recActive && isOnlineNow && strongNearFieldVoice) {
              beginMediaRecording(stream, 'handsfree');
            } else if (action === 'stop_send' && recActive) {
              discardNextRecordingRef.current = !isOnlineNow;
              recorderRef.current?.stop();
            }
            rafRef.current = requestAnimationFrame(tick);
            return;
          }

          // Avoid dual-mic hardware conflict on Android/Desktop: when Layer A SpeechRecognition
          // is actively listening, do NOT simultaneously record with MediaRecorder.
          if (action === 'start' && !recActive && isOnlineNow && !turboHealthy) {
            beginMediaRecording(stream, 'handsfree');
          } else if (action === 'stop_send' && recActive) {
            discardNextRecordingRef.current = !isOnlineNow || turboHealthy;
            recorderRef.current?.stop();
          }
        }

        rafRef.current = requestAnimationFrame(tick);
      };

      rafRef.current = requestAnimationFrame(tick);
    },
    [beginMediaRecording, disarmWake, releaseMicHardware]
  );

  // REAL-JARVIS SONG / MEDIA PLAYBACK LIFECYCLE:
  // 1) The instant a song starts playing, return Jarvis immediately to INACTIVE (idle_sleep)
  //    and stop any background MediaRecorder VAD capture so song lyrics NEVER trigger false replies.
  // 2) Keep lightweight SpeechRecognition wake-word listening ALIVE so the owner can say
  //    "Jarvis" anytime during the song to pause, replay, skip, adjust volume, or run any command!
  const prevMediaPlayingRef = useRef<boolean>(false);
  useEffect(() => {
    const wasPlaying = prevMediaPlayingRef.current;
    prevMediaPlayingRef.current = isMediaPlaying;

    if (isMediaPlaying) {
      // Immediately enter INACTIVE standby so Jarvis never stays stuck Active during songs
      if (wakeCycleRef.current.phase !== 'idle_sleep') {
        disarmWake(false);
      }
      // Abort any in-flight background MediaRecorder capture so lyrics are never transcribed
      if (recorderRef.current && recorderRef.current.state === 'recording') {
        discardNextRecordingRef.current = true;
        try {
          recorderRef.current.stop();
        } catch {
          // Ignore
        }
      }
      // If song was started via typing/click before mic was armed, automatically arm hands-free "Jarvis" wake!
      const canAutoArmWakeDuringMedia =
        alwaysListenRef.current &&
        !turboWakeDisabledRef.current &&
        Boolean(getBrowserSpeechRecognitionCtor()) &&
        !(isOwnerVoiceLockActive() && isMobileAudioRoutingDevice());
      if (modeRef.current === 'off' && canAutoArmWakeDuringMedia) {
        modeRef.current = 'handsfree';
        setIsListening(true);
      }
      // Gently ensure SpeechRecognition wake-word listener is armed after song starts playing
      if (
        shouldKeepWakeWordListenerDuringMedia(
          alwaysListenRef.current,
          modeRef.current
        ) &&
        !turboWakeRecRef.current &&
        !isSpeakingRef.current &&
        !isProcessingRef.current &&
        !isTranscribingRef.current
      ) {
        const armTimer = window.setTimeout(() => {
          if (
            alwaysListenRef.current &&
            modeRef.current === 'handsfree' &&
            !isSpeakingRef.current &&
            !isProcessingRef.current &&
            !isTranscribingRef.current &&
            !turboWakeRecRef.current
          ) {
            startTurboWakeRef.current();
          }
        }, 380);
        return () => window.clearTimeout(armTimer);
      }
      return;
    }

    // Song paused/finished/closed -> restore full sensitivity & biometric stream if needed
    if (
      wasPlaying &&
      alwaysListenRef.current &&
      modeRef.current === 'handsfree' &&
      !isSpeakingRef.current &&
      !isProcessingRef.current &&
      !isTranscribingRef.current
    ) {
      const lockNeedsBiometricStream = isOwnerVoiceLockActive();
      const canRunLayerA =
        !turboWakeDisabledRef.current &&
        Boolean(getBrowserSpeechRecognitionCtor()) &&
        !(lockNeedsBiometricStream && isMobileAudioRoutingDevice());

      const resumeTimer = window.setTimeout(() => {
        if (
          isMediaPlayingRef.current ||
          !alwaysListenRef.current ||
          modeRef.current !== 'handsfree'
        ) {
          return;
        }
        if (lockNeedsBiometricStream && !streamRef.current) {
          ensureMicStream(true).then((stream) => {
            if (!stream || isMediaPlayingRef.current || modeRef.current !== 'handsfree') {
              return;
            }
            vadStateRef.current = createInitialVadState(Date.now());
            startMonitorLoop(stream);
            if (canRunLayerA && !turboWakeRecRef.current) {
              startTurboWakeRef.current();
            }
          });
          return;
        }
        if (canRunLayerA && !turboWakeRecRef.current) {
          startTurboWakeRef.current();
        }
      }, 320);
      return () => window.clearTimeout(resumeTimer);
    }
  }, [
    disarmWake,
    ensureMicStream,
    isMediaPlaying,
    isOwnerVoiceLockActive,
    startMonitorLoop,
  ]);

  // Dynamically arm the passive biometric mic analyser whenever Owner Voice Lock is enabled while listening
  useEffect(() => {
    if (
      !ownerVoiceLockEnabled ||
      !ownerVoiceProfile ||
      !isListening ||
      isMediaPlaying ||
      modeRef.current !== 'handsfree'
    ) {
      return;
    }
    let cancelled = false;
    if (isMobileAudioRoutingDevice()) {
      stopTurboWake();
    }
    if (!streamRef.current) {
      ensureMicStream(true).then((stream) => {
        if (
          cancelled ||
          !stream ||
          isMediaPlayingRef.current ||
          modeRef.current !== 'handsfree'
        ) {
          return;
        }
        vadStateRef.current = createInitialVadState(Date.now());
        startMonitorLoop(stream);
      });
    } else if (rafRef.current === null) {
      startMonitorLoop(streamRef.current);
    }
    return () => {
      cancelled = true;
    };
  }, [
    ensureMicStream,
    isListening,
    ownerVoiceLockEnabled,
    ownerVoiceProfile,
    startMonitorLoop,
    stopTurboWake,
  ]);

  // Returning users (granted mic permission OR Android WebView APK) get ZERO-TAP automatic hands-free wake on load!
  useEffect(() => {
    let cancelled = false;
    if (!alwaysListen) {
      if (modeRef.current === 'handsfree') {
        stopListening();
      }
      return;
    }

    const startHandsfreeSilently = async () => {
      const lockNeedsBiometricStream = isOwnerVoiceLockActive();
      const canRunLayerA =
        !turboWakeDisabledRef.current &&
        Boolean(getBrowserSpeechRecognitionCtor()) &&
        !(lockNeedsBiometricStream && isMobileAudioRoutingDevice());

      // When Owner Voice Lock is ON on desktop, arm the passive biometric stream in parallel
      // with SpeechRecognition; on mobile (or if unavailable), use Layer B PCM verification.
      if (canRunLayerA && !lockNeedsBiometricStream) {
        modeRef.current = 'handsfree';
        setIsListening(true);
        startTurboWakeRef.current();
        return;
      }

      if (!streamRef.current) {
        const stream = await ensureMicStream(true);
        if (cancelled || !stream || !alwaysListenRef.current) return;
        vadStateRef.current = createInitialVadState(Date.now());
        modeRef.current = 'handsfree';
        setIsListening(true);
        startMonitorLoop(stream);
        if (canRunLayerA) {
          startTurboWakeRef.current();
        }
        return;
      }
      modeRef.current = 'handsfree';
      setIsListening(true);
      if (canRunLayerA) {
        startTurboWakeRef.current();
      }
    };

    const tryAutoStartIfGranted = async () => {
      const hasNativeAndroid =
        typeof window !== 'undefined' &&
        Boolean(
          (window as unknown as {JarvisAndroidBridge?: unknown})
            .JarvisAndroidBridge
        );
      if (hasNativeAndroid) {
        await startHandsfreeSilently();
        return;
      }

      if (!navigator.permissions || !navigator.permissions.query) return;
      try {
        const st = await navigator.permissions.query({
          name: 'microphone' as PermissionName,
        });
        if (cancelled || st.state !== 'granted' || !alwaysListenRef.current) {
          return;
        }
        await startHandsfreeSilently();
      } catch {
        // Fallback to first-interaction zero-tap auto-arm below
      }
    };

    tryAutoStartIfGranted();
    return () => {
      cancelled = true;
    };
  }, [alwaysListen, ensureMicStream, startMonitorLoop, stopListening]);

  // Zero-Tap Global Auto-Arm: if browser autoplay/mic policy blocked silent boot on first visit,
  // ANY touch or keypress anywhere on the screen automatically unlocks audio & arms continuous "Jarvis" wake!
  useEffect(() => {
    if (!alwaysListen || isListening) return;
    if (typeof window === 'undefined') return;
    let triggered = false;
    const autoArmOnFirstInteraction = () => {
      if (triggered || !alwaysListenRef.current || modeRef.current !== 'off') {
        return;
      }
      triggered = true;
      humanVoicePlayer.unlockAudio();
      const lockNeedsBiometricStream = isOwnerVoiceLockActive();
      const canRunLayerA =
        !turboWakeDisabledRef.current &&
        Boolean(getBrowserSpeechRecognitionCtor()) &&
        !(lockNeedsBiometricStream && isMobileAudioRoutingDevice());

      // Security guarantee: when Owner Voice Lock is ON, NEVER start SpeechRecognition
      // without arming the biometric mic stream (and on mobile, use Layer B PCM verification).
      if (lockNeedsBiometricStream) {
        ensureMicStream(true).then((stream) => {
          if (!stream || !alwaysListenRef.current || modeRef.current !== 'off') {
            return;
          }
          vadStateRef.current = createInitialVadState(Date.now());
          modeRef.current = 'handsfree';
          setIsListening(true);
          startMonitorLoop(stream);
          if (canRunLayerA) {
            startTurboWakeRef.current();
          }
        });
        return;
      }

      if (canRunLayerA) {
        modeRef.current = 'handsfree';
        setIsListening(true);
        startTurboWakeRef.current();
      }
    };
    window.addEventListener('pointerdown', autoArmOnFirstInteraction, {
      once: true,
      capture: true,
      passive: true,
    });
    window.addEventListener('keydown', autoArmOnFirstInteraction, {
      once: true,
      capture: true,
      passive: true,
    });
    return () => {
      window.removeEventListener('pointerdown', autoArmOnFirstInteraction, {
        capture: true,
      });
      window.removeEventListener('keydown', autoArmOnFirstInteraction, {
        capture: true,
      });
    };
  }, [
    alwaysListen,
    ensureMicStream,
    isListening,
    isOwnerVoiceLockActive,
    startMonitorLoop,
  ]);

  // Keep Layer A instant wake synced when processing / speaking finishes OR language switches.
  // CRITICAL: Never abort an already-running healthy SpeechRecognition on the same language!
  // Only restart if language changed or no listener is running, with a clean release gap.
  useEffect(() => {
    if (isProcessing || isSpeaking || isTranscribing) {
      stopTurboWake();
      return;
    }
    if (isListening && alwaysListen && modeRef.current === 'handsfree') {
      const desiredLang = recognitionLangFor(language);
      const waitMs = Math.max(0, echoGuardUntilRef.current - Date.now());

      // Already running cleanly on the exact same language and outside echo guard -> keep it LIVE!
      if (
        turboWakeRecRef.current &&
        turboWakeLangRef.current === desiredLang &&
        waitMs <= 40
      ) {
        return;
      }

      // Need to switch language or pause for echo guard -> stop cleanly and give Chrome 110ms to release mic
      const needsReleaseGap = Boolean(turboWakeRecRef.current);
      if (needsReleaseGap) {
        stopTurboWake();
      }
      const delayMs = Math.max(waitMs, needsReleaseGap ? 110 : 0);
      if (delayMs > 0) {
        if (turboWakeRestartTimerRef.current !== null) {
          window.clearTimeout(turboWakeRestartTimerRef.current);
        }
        turboWakeRestartTimerRef.current = window.setTimeout(() => {
          turboWakeRestartTimerRef.current = null;
          if (
            alwaysListenRef.current &&
            modeRef.current === 'handsfree' &&
            !isSpeakingRef.current &&
            !isProcessingRef.current &&
            !isTranscribingRef.current
          ) {
            startTurboWakeRef.current();
          }
        }, delayMs);
      } else {
        startTurboWakeRef.current();
      }
    }
  }, [
    alwaysListen,
    isListening,
    isProcessing,
    isSpeaking,
    isTranscribing,
    language,
    stopTurboWake,
  ]);

  // Rebuild Noise-Shield Web Audio DSP filter chain cleanly if toggled while mic is live
  useEffect(() => {
    const raw = streamRef.current;
    if (!raw || !raw.getAudioTracks().some((t) => t.readyState === 'live')) {
      return;
    }
    let cancelled = false;
    createNoiseFilteredMicChain(raw, noiseShield).then((chain) => {
      if (cancelled) {
        chain.dispose();
        return;
      }
      if (noiseChainRef.current) {
        noiseChainRef.current.dispose();
      }
      noiseChainRef.current = chain;
      audioCtxRef.current = chain.ctx;
      analyserRef.current = chain.analyser;
      recordingStreamRef.current = chain.recordingStream;
    });
    return () => {
      cancelled = true;
    };
  }, [noiseShield]);

  // 4-Second Self-Healing Wake Watchdog + Zombie Listener Recycler + Focus/Online Auto-Recovery:
  // Chrome/Android frequently leave SpeechRecognition alive in a silent "zombie" state after ~45s
  // without firing onend. Recycling quiet listeners guarantees "Jarvis" wake NEVER goes deaf!
  useEffect(() => {
    if (!alwaysListen || !isListening) return;

    const ensureWakeAlive = () => {
      if (
        turboWakeDisabledRef.current ||
        !alwaysListenRef.current ||
        modeRef.current !== 'handsfree' ||
        isSpeakingRef.current ||
        isProcessingRef.current ||
        isTranscribingRef.current ||
        singleSpeechActiveRef.current
      ) {
        return;
      }
      if (!turboWakeRecRef.current && turboWakeRestartTimerRef.current === null) {
        startTurboWakeRef.current();
        return;
      }
      // Recycle silent zombie SpeechRecognition instance cleanly.
      // During active music, extend quiet threshold (95s / 35s) to minimize mobile audio focus blips!
      const maxAlive = isMediaPlayingRef.current ? 95000 : 45000;
      const minQuiet = isMediaPlayingRef.current ? 35000 : 15000;
      if (
        turboWakeRecRef.current &&
        turboWakeRestartTimerRef.current === null &&
        shouldRecycleWakeListener(
          turboWakeStartedAtRef.current,
          lastWakeEventAtRef.current,
          Date.now(),
          hasPendingInterimRef.current,
          maxAlive,
          minQuiet
        )
      ) {
        stopTurboWake();
        turboWakeRestartTimerRef.current = window.setTimeout(() => {
          turboWakeRestartTimerRef.current = null;
          if (
            alwaysListenRef.current &&
            modeRef.current === 'handsfree' &&
            !isSpeakingRef.current &&
            !isProcessingRef.current &&
            !isTranscribingRef.current
          ) {
            startTurboWakeRef.current();
          }
        }, 180);
      }
    };

    const watchdogId = window.setInterval(ensureWakeAlive, 1500);
    const onVisibilityOrFocus = () => {
      if (document.visibilityState === 'visible') {
        if (audioCtxRef.current && audioCtxRef.current.state === 'suspended') {
          audioCtxRef.current.resume().catch(() => {});
        }
        window.setTimeout(ensureWakeAlive, 220);
      }
    };
    const onOnline = () => {
      if (
        turboWakeLastErrorRef.current !== 'not-allowed' &&
        turboWakeLastErrorRef.current !== 'service-not-allowed'
      ) {
        turboWakeDisabledRef.current = false;
      }
      window.setTimeout(ensureWakeAlive, 300);
    };
    document.addEventListener('visibilitychange', onVisibilityOrFocus);
    window.addEventListener('focus', onVisibilityOrFocus);
    window.addEventListener('online', onOnline);
    return () => {
      window.clearInterval(watchdogId);
      document.removeEventListener('visibilitychange', onVisibilityOrFocus);
      window.removeEventListener('focus', onVisibilityOrFocus);
      window.removeEventListener('online', onOnline);
    };
  }, [alwaysListen, isListening, stopTurboWake]);

  // Direct gesture handler for Top-Bar "Arm Wake" / "Wake Live" button
  const activateHandsfreeFromGesture = useCallback(async (): Promise<boolean> => {
    humanVoicePlayer.unlockAudio();
    setMicError(null);
    alwaysListenRef.current = true;
    turboWakeDisabledRef.current = false;

    const lockNeedsBiometricStream = isOwnerVoiceLockActive();
    const canRunLayerA =
      Boolean(getBrowserSpeechRecognitionCtor()) &&
      !(lockNeedsBiometricStream && isMobileAudioRoutingDevice());

    if (canRunLayerA && !lockNeedsBiometricStream) {
      // Pure conflict-free SpeechRecognition wake: does NOT lock Android into call audio mode,
      // keeps song playback loud & crisp, and wakes instantly the first time you say "Jarvis"!
      releaseRawMicStream();
      modeRef.current = 'handsfree';
      setIsListening(true);
      hardware.playTone('wake');
      hardware.vibrate('short');
      startTurboWakeRef.current();
      onMicPermissionChange?.();
      return true;
    }

    const stream = await ensureMicStream(false);
    if (!stream) {
      setIsListening(false);
      return false;
    }

    vadStateRef.current = createInitialVadState(Date.now());
    modeRef.current = 'handsfree';
    setIsListening(true);
    hardware.playTone('wake');
    hardware.vibrate('short');
    startMonitorLoop(stream);
    if (canRunLayerA) {
      startTurboWakeRef.current();
    }
    return true;
  }, [
    ensureMicStream,
    isOwnerVoiceLockActive,
    onMicPermissionChange,
    releaseRawMicStream,
    startMonitorLoop,
  ]);

  // Tap Jarvis Face or Bottom Mic Button -> Instant SpeechRecognition (<250ms) with seamless Layer B fallback!
  const toggleSingleListen = useCallback(async () => {
    humanVoicePlayer.unlockAudio();
    setMicError(null);

    const wasSpeaking = isSpeakingRef.current;
    if (wasSpeaking) {
      stopSpeaking();
    }

    // If single-tap SpeechRecognition is currently active -> tapping again finalizes & dispatches immediately!
    if (
      !wasSpeaking &&
      singleSpeechActiveRef.current &&
      turboWakeRecRef.current
    ) {
      try {
        turboWakeRecRef.current.stop();
      } catch {
        stopTurboWake();
      }
      return;
    }

    // If Layer B MediaRecorder is ALREADY recording a voice command -> tapping again STOPS & SENDS immediately!
    if (
      !wasSpeaking &&
      modeRef.current === 'single' &&
      recorderRef.current?.state === 'recording'
    ) {
      discardNextRecordingRef.current = false;
      recorderRef.current.stop();
      disarmWake(false);
      if (alwaysListenRef.current && streamRef.current) {
        modeRef.current = 'handsfree';
      }
      return;
    }

    const isOfflineNow =
      typeof navigator !== 'undefined' && navigator.onLine === false;

    const startLayerBSingleCapture = async () => {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        setMicError(
          languageRef.current === 'english'
            ? 'Offline mode: type any local command (call, SMS, flashlight, display, alarm, timer) or use Tools tab.'
            : 'Offline mode active hai — neeche type kar ke call, flashlight, display, SMS, alarm ya timer chala sakte hain.'
        );
        return;
      }
      const stream = await ensureMicStream(false);
      if (!stream) {
        disarmWake(false);
        setIsListening(false);
        return;
      }
      vadStateRef.current = createInitialVadState(Date.now());
      stopTurboWake();
      modeRef.current = 'single';
      setIsListening(true);
      armWakeForWindow(true);
      setInterimTranscript(listeningPromptFor(languageRef.current));
      beginMediaRecording(stream, 'single');
      startMonitorLoop(stream);
    };

    // PRIMARY INSTANT VOICE PATH (Online AND Offline): browser SpeechRecognition with 5-alternative picker,
    // continuous multi-clause capture, Android prefix dedup, and pause-aware smart auto-commit.
    // When Owner Voice Lock is ON, route through Layer B (exact decoded PCM speaker verification)
    // so NO unauthorized voice can activate or issue a tap-to-speak command on any device!
    const Ctor = getBrowserSpeechRecognitionCtor();
    const useLayerBForOwnerLock = isOwnerVoiceLockActive() && !isOfflineNow;
    if (Ctor && !turboWakeDisabledRef.current && !useLayerBForOwnerLock) {
      stopTurboWake();
      try {
        const rec = new Ctor();
        rec.continuous = true;
        rec.interimResults = true;
        rec.maxAlternatives = 5;
        rec.lang = recognitionLangFor(languageRef.current);

        let capturedText = '';
        let dispatched = false;
        let fellBackToLayerB = false;

        singleSpeechActiveRef.current = true;
        modeRef.current = 'single';
        setIsListening(true);
        setIsRecording(true);
        armWakeForWindow(true);
        setInterimTranscript(listeningPromptFor(languageRef.current));

        const commitNow = (text: string) => {
          if (dispatched) return;
          const clean = normalizeRecognizedSpeech(text);
          if (clean.length < 2) return;
          dispatched = true;
          clearInterimCommitTimer();
          singleSpeechActiveRef.current = false;
          setIsRecording(false);
          disarmWake(false);
          setMicError(null);
          try {
            rec.onresult = null;
            rec.onerror = null;
            rec.onend = null;
            rec.stop();
          } catch {
            // Ignore
          }
          if (turboWakeRecRef.current === rec) {
            turboWakeRecRef.current = null;
          }
          handleRecognizedTranscript(clean, 'single');
          const canResumeHandsfree =
            alwaysListenRef.current &&
            (Boolean(streamRef.current) ||
              (!turboWakeDisabledRef.current &&
                Boolean(getBrowserSpeechRecognitionCtor())));
          if (canResumeHandsfree) {
            modeRef.current = 'handsfree';
            setIsListening(true);
            window.setTimeout(() => startTurboWakeRef.current(), 260);
          } else {
            modeRef.current = 'off';
            setIsListening(false);
          }
        };

        rec.onresult = (event) => {
          const finalParts: string[] = [];
          const interimParts: string[] = [];
          for (let i = 0; i < event.results.length; i++) {
            const item = event.results[i];
            const txt = extractBestAlternative(item);
            if (!txt) continue;
            if (item.isFinal) finalParts.push(txt);
            else interimParts.push(txt);
          }
          const finalMerged = normalizeRecognizedSpeech(
            mergeSpeechRecognitionSegments(finalParts)
          );
          const interimMerged = normalizeRecognizedSpeech(
            mergeSpeechRecognitionSegments(interimParts)
          );
          const best = normalizeRecognizedSpeech(
            mergeSpeechRecognitionSegments(
              [finalMerged, interimMerged].filter(Boolean)
            )
          );
          if (best) {
            capturedText = best;
            setInterimTranscript(best);
            const allFinal = Boolean(finalMerged && !interimMerged);
            const delayMs = computeSpeechCommitDelayMs(best, allFinal);
            clearInterimCommitTimer();
            if (best.length >= 2) {
              interimCommitTimerRef.current = window.setTimeout(() => {
                interimCommitTimerRef.current = null;
                if (
                  !dispatched &&
                  singleSpeechActiveRef.current &&
                  capturedText.length >= 2
                ) {
                  commitNow(capturedText);
                }
              }, delayMs);
            }
          }
        };

        rec.onerror = (ev) => {
          const code = String(ev?.error || '');
          clearInterimCommitTimer();
          singleSpeechActiveRef.current = false;
          if (turboWakeRecRef.current === rec) {
            turboWakeRecRef.current = null;
          }
          setIsRecording(false);

          if (capturedText.length >= 2) {
            commitNow(capturedText);
            return;
          }

          if (
            code === 'not-allowed' ||
            code === 'service-not-allowed' ||
            code === 'language-not-supported'
          ) {
            turboWakeDisabledRef.current = true;
          }

          // When online, seamlessly fall back to Layer B (MediaRecorder + Gemini Transcribe) on recoverable errors!
          if (
            !isOfflineNow &&
            code !== 'no-speech' &&
            code !== 'not-allowed'
          ) {
            fellBackToLayerB = true;
            startLayerBSingleCapture();
            return;
          }

          disarmWake(false);
          modeRef.current = 'off';
          setIsListening(false);
          if (code === 'not-allowed') {
            setMicError(
              'Microphone permission blocked hai. Browser ke address bar ya settings se Microphone Allow karein.'
            );
          } else if (isOfflineNow) {
            setMicError(
              code === 'network'
                ? 'Is phone mein offline voice pack installed nahi hai — neeche type kar ke call, flashlight, display, SMS ya alarm chala sakte hain.'
                : 'Offline mic start nahi hua — neeche command type kar ke device control use karein.'
            );
          }
        };

        rec.onend = () => {
          clearInterimCommitTimer();
          singleSpeechActiveRef.current = false;
          if (turboWakeRecRef.current === rec) {
            turboWakeRecRef.current = null;
          }
          if (fellBackToLayerB || dispatched) return;
          setIsRecording(false);
          disarmWake(false);
          if (capturedText.length >= 2) {
            setMicError(null);
            handleRecognizedTranscript(capturedText, 'single');
          } else {
            const prompt = repeatPromptFor(languageRef.current);
            setInterimTranscript(prompt);
            window.setTimeout(() => {
              setInterimTranscript((prev) => (prev === prompt ? '' : prev));
            }, 3000);
          }
          const canResumeHandsfree =
            alwaysListenRef.current &&
            (Boolean(streamRef.current) ||
              (!turboWakeDisabledRef.current &&
                Boolean(getBrowserSpeechRecognitionCtor())));
          if (canResumeHandsfree) {
            modeRef.current = 'handsfree';
            setIsListening(true);
            startTurboWakeRef.current();
          } else {
            modeRef.current = 'off';
            setIsListening(false);
          }
        };

        turboWakeRecRef.current = rec;
        rec.start();
        return;
      } catch {
        singleSpeechActiveRef.current = false;
        // Fall through cleanly to Layer B
      }
    }

    await startLayerBSingleCapture();
  }, [
    armWakeForWindow,
    beginMediaRecording,
    clearInterimCommitTimer,
    disarmWake,
    ensureMicStream,
    extractBestAlternative,
    handleRecognizedTranscript,
    startMonitorLoop,
    stopSpeaking,
    stopTurboWake,
  ]);

  // Pocket Screen-Off Tap -> wake & record immediately
  const triggerPocketTapTalk = useCallback(async () => {
    await toggleSingleListen();
  }, [toggleSingleListen]);

  const resumeHandsfreeAfterSpeech = useCallback(() => {
    stopBargeInListener();
    pendingSpeechRef.current = false;
    lastSpokeEndedAtRef.current = Date.now();
    echoGuardUntilRef.current = Date.now() + 260;

    // 1. Explicit sleep command ("Go to sleep" / "Bas itna hi" / "Shukriya") -> stay INACTIVE
    if (sleepPendingRef.current) {
      sleepPendingRef.current = false;
      speakingWakeAckRef.current = false;
      disarmWake(false);
    } else if (speakingWakeAckRef.current) {
      speakingWakeAckRef.current = false;
      const next = transitionWakeCycle(wakeCycleRef.current, {
        type: 'WAKE_ACK_FINISHED',
      });
      wakeCycleRef.current = next.state;
      if (next.armCommandWindow) {
        armWakeForWindow(false);
      }
    } else if (wakeCycleRef.current.phase === 'executing_command') {
      // 3. Multi-command follow-up: outside active song playback, keep Jarvis ACTIVE for a fresh
      //    15s window so the owner can issue multiple commands back-to-back without repeating "Jarvis"!
      //    During song playback, immediately return to INACTIVE so song lyrics never trigger.
      const keepAwake = !isMediaPlayingRef.current;
      const next = transitionWakeCycle(wakeCycleRef.current, {
        type: 'COMMAND_WORK_FINISHED',
        keepAwakeForFollowUp: keepAwake,
      });
      wakeCycleRef.current = next.state;
      if (next.armCommandWindow) {
        armWakeForWindow(false);
      } else {
        disarmWake(next.playSleepCue);
      }
    } else if (wakeCycleRef.current.phase === 'awaiting_command') {
      armWakeForWindow(false);
    }

    const lockNeedsBiometricStream = isOwnerVoiceLockActive();
    const mobileRouting = isMobileAudioRoutingDevice();
    const canRunLayerA =
      !turboWakeDisabledRef.current &&
      Boolean(getBrowserSpeechRecognitionCtor()) &&
      !(lockNeedsBiometricStream && mobileRouting);

    if (
      alwaysListenRef.current &&
      (streamRef.current || canRunLayerA || (lockNeedsBiometricStream && mobileRouting))
    ) {
      modeRef.current = 'handsfree';
      setIsListening(true);
      if (streamRef.current && rafRef.current === null) {
        startMonitorLoop(streamRef.current);
      }
      // Fast coordinated restart timer so next follow-up command is heard immediately!
      if (turboWakeRestartTimerRef.current !== null) {
        window.clearTimeout(turboWakeRestartTimerRef.current);
      }
      turboWakeRestartTimerRef.current = window.setTimeout(() => {
        turboWakeRestartTimerRef.current = null;
        if (
          !alwaysListenRef.current ||
          modeRef.current !== 'handsfree' ||
          isSpeakingRef.current ||
          isProcessingRef.current ||
          isTranscribingRef.current
        ) {
          return;
        }
        if (isOwnerVoiceLockActive() && !streamRef.current) {
          ensureMicStream(true).then((stream) => {
            if (
              !stream ||
              !alwaysListenRef.current ||
              modeRef.current !== 'handsfree' ||
              isSpeakingRef.current
            ) {
              return;
            }
            vadStateRef.current = createInitialVadState(Date.now());
            startMonitorLoop(stream);
            if (canRunLayerA) {
              startTurboWakeRef.current();
            }
          });
          return;
        }
        if (canRunLayerA) {
          startTurboWakeRef.current();
        }
      }, 220);
    }
  }, [
    armWakeForWindow,
    disarmWake,
    ensureMicStream,
    isOwnerVoiceLockActive,
    startMonitorLoop,
    stopBargeInListener,
  ]);

  // Offline / fallback natural male browser voice with Chrome 15-second sentence chunking & watchdog
  const speakWithMaleBrowser = useCallback(
    (text: string, mySeq: number) => {
      if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
        isSpeakingRef.current = false;
        setIsSpeaking(false);
        setAudioLevel(0);
        resumeHandsfreeAfterSpeech();
        return;
      }
      const sentences = splitSpeechSentences(text, 140);
      if (sentences.length === 0) {
        isSpeakingRef.current = false;
        setIsSpeaking(false);
        setAudioLevel(0);
        resumeHandsfreeAfterSpeech();
        return;
      }

      const synth = window.speechSynthesis;
      const wasActive = synth.speaking || synth.pending;
      try {
        synth.cancel();
      } catch {
        // Ignore
      }
      lastSpokenTextRef.current = text;

      const finishAll = () => {
        if (browserSpeakTimerRef.current !== null) {
          window.clearTimeout(browserSpeakTimerRef.current);
          browserSpeakTimerRef.current = null;
        }
        if (mySeq !== speakSeqRef.current) return;
        isSpeakingRef.current = false;
        setIsSpeaking(false);
        setAudioLevel(0);
        resumeHandsfreeAfterSpeech();
      };

      const speakSentenceAt = (index: number) => {
        if (mySeq !== speakSeqRef.current) return;
        if (index >= sentences.length) {
          finishAll();
          return;
        }

        try {
          const sentence = sentences[index];
          const utterance = new SpeechSynthesisUtterance(sentence);
          const voices = synth.getVoices();
          const lockedName = lockedBrowserVoiceNameRef.current[language];
          const lockedVoice = lockedName
            ? voices.find((v) => v.name === lockedName) || null
            : null;
          const picked = lockedVoice
            ? {voice: lockedVoice, pitch: 1.0, rate: 1.0, isKnownMale: true}
            : pickBestMaleVoice(voices, language);

          if (!lockedVoice && picked.voice) {
            lockedBrowserVoiceNameRef.current[language] = picked.voice.name;
          }

          if (picked.voice) {
            utterance.voice = picked.voice;
            utterance.lang = picked.voice.lang;
          } else {
            utterance.lang =
              language === 'urdu'
                ? 'ur-PK'
                : language === 'hindi'
                  ? 'hi-IN'
                  : 'en-IN';
          }
          // Strictly locked pitch, rate, and volume so offline voice never drifts or distorts
          utterance.pitch = 1.0;
          utterance.rate = 1.0;
          utterance.volume = 1.0;

          let settled = false;
          const next = () => {
            if (settled) return;
            settled = true;
            if (browserSpeakTimerRef.current !== null) {
              window.clearTimeout(browserSpeakTimerRef.current);
              browserSpeakTimerRef.current = null;
            }
            if (mySeq !== speakSeqRef.current) return;
            speakSentenceAt(index + 1);
          };

          utterance.onstart = () => {
            if (mySeq !== speakSeqRef.current) return;
            isSpeakingRef.current = true;
            setIsSpeaking(true);
            if (index === 0) {
              startBargeInListener();
            }
          };
          utterance.onend = next;
          utterance.onerror = next;

          // Safety watchdog so Chrome's speechSynthesis bug can NEVER hang isSpeaking forever
          const maxMs = Math.max(4500, sentence.length * 145);
          browserSpeakTimerRef.current = window.setTimeout(next, maxMs);

          isSpeakingRef.current = true;
          setIsSpeaking(true);
          try {
            if (synth.paused) synth.resume();
          } catch {
            // Ignore resume quirk
          }
          synth.speak(utterance);
        } catch {
          finishAll();
        }
      };

      if (wasActive) {
        browserSpeakTimerRef.current = window.setTimeout(
          () => speakSentenceAt(0),
          100
        );
      } else {
        speakSentenceAt(0);
      }
    },
    [language, resumeHandsfreeAfterSpeech, startBargeInListener]
  );

  // Auto-return to INACTIVE (sleep) mode when a command completes WITHOUT TTS speech
  // (e.g. voice replies muted, in-app song playback started, or an error occurred).
  useEffect(() => {
    const wasProcessing = prevIsProcessingRef.current;
    prevIsProcessingRef.current = isProcessing;
    if (
      wasProcessing &&
      !isProcessing &&
      !isSpeakingRef.current &&
      !pendingSpeechRef.current &&
      wakeCycleRef.current.phase === 'executing_command'
    ) {
      const keepAwake = !isMediaPlayingRef.current && !sleepPendingRef.current;
      const next = transitionWakeCycle(wakeCycleRef.current, {
        type: 'COMMAND_WORK_FINISHED',
        keepAwakeForFollowUp: keepAwake,
      });
      wakeCycleRef.current = next.state;
      if (next.armCommandWindow) {
        armWakeForWindow(false);
      } else {
        disarmWake(next.playSleepCue);
      }
    }
  }, [armWakeForWindow, disarmWake, isProcessing, isSpeaking]);

  const speak = useCallback(
    async (
      text: string,
      overrideVoice?: GeminiVoiceName,
      opts?: {instant?: boolean; languageOverride?: LanguageMode; force?: boolean}
    ) => {
      if ((!voiceReplyEnabled && !opts?.force) || !text.trim()) {
        pendingSpeechRef.current = false;
        if (speakingWakeAckRef.current) {
          speakingWakeAckRef.current = false;
          const next = transitionWakeCycle(wakeCycleRef.current, {
            type: 'WAKE_ACK_FINISHED',
          });
          wakeCycleRef.current = next.state;
          if (next.armCommandWindow) {
            armWakeForWindow(false);
          }
        } else if (
          wakeCycleRef.current.phase === 'executing_command' &&
          !isProcessingRef.current
        ) {
          const keepAwake = !isMediaPlayingRef.current && !sleepPendingRef.current;
          const next = transitionWakeCycle(wakeCycleRef.current, {
            type: 'COMMAND_WORK_FINISHED',
            keepAwakeForFollowUp: keepAwake,
          });
          wakeCycleRef.current = next.state;
          if (next.armCommandWindow) {
            armWakeForWindow(false);
          } else {
            disarmWake(next.playSleepCue);
          }
        }
        // Instantly restart Layer A hands-free wake after muted 0ms commands so mic never waits for watchdog
        if (
          alwaysListenRef.current &&
          modeRef.current === 'handsfree' &&
          !isProcessingRef.current &&
          !isTranscribingRef.current &&
          !turboWakeRecRef.current &&
          !(isOwnerVoiceLockActive() && isMobileAudioRoutingDevice())
        ) {
          window.setTimeout(() => {
            if (
              alwaysListenRef.current &&
              modeRef.current === 'handsfree' &&
              !isSpeakingRef.current &&
              !isProcessingRef.current &&
              !isTranscribingRef.current &&
              !turboWakeRecRef.current
            ) {
              startTurboWakeRef.current();
            }
          }, 90);
        }
        return;
      }
      // Stop any running mic capture & silent keep-alive BEFORE speaking so Android/mobile
      // switches cleanly out of 8kHz SCO call/earpiece mode into crisp 48kHz stereo loudspeaker output!
      const wasWakeAck = speakingWakeAckRef.current;
      stopTurboWake();
      if (isMobileAudioRoutingDevice() && streamRef.current) {
        releaseRawMicStream();
      }
      stopSpeakingInternal(true);
      speakingWakeAckRef.current = wasWakeAck;
      pendingSpeechRef.current = true;
      hardware.stopBackgroundKeepAlive();
      const mySeq = ++speakSeqRef.current;
      humanVoicePlayer.unlockAudio();
      lastSpokenTextRef.current = text;

      if (isMobileAudioRoutingDevice()) {
        await new Promise<void>((resolve) =>
          window.setTimeout(resolve, VOICE_ROUTE_SETTLE_MS)
        );
        if (mySeq !== speakSeqRef.current) return;
      }

      // Permanently locked to the authentic Real-J.A.R.V.I.S. 24kHz Charon neural studio voice
      const chosenVoice: GeminiVoiceName = PERMANENT_JARVIS_VOICE;
      const effectiveLanguage: LanguageMode = opts?.languageOverride || language;
      const wantRealHumanVoice = true;

      // Always keep the locked neural Real-J.A.R.V.I.S. voice whenever online
      if (
        wantRealHumanVoice &&
        Date.now() > ttsCooldownUntilRef.current &&
        typeof navigator !== 'undefined' &&
        navigator.onLine
      ) {
        const result = await humanVoicePlayer.speakRealHumanMale({
          text,
          language: effectiveLanguage,
          voice: chosenVoice,
          onStart: () => {
            if (mySeq !== speakSeqRef.current) return;
            isSpeakingRef.current = true;
            setIsSpeaking(true);
            startBargeInListener();
          },
          onLevel: (lvl) => {
            if (mySeq === speakSeqRef.current && isSpeakingRef.current) {
              setAudioLevel(lvl);
            }
          },
          onEnd: () => {
            if (mySeq !== speakSeqRef.current) return;
            isSpeakingRef.current = false;
            setIsSpeaking(false);
            setAudioLevel(0);
            resumeHandsfreeAfterSpeech();
          },
        });

        if (mySeq !== speakSeqRef.current) {
          return;
        }

        if (result.played) {
          return;
        }
        if (result.quotaHit) {
          // Short 8s backoff only — gemini-4-live real-time neural continuity recovers immediately
          ttsCooldownUntilRef.current = Date.now() + 8 * 1000;
        }
        isSpeakingRef.current = false;
        setIsSpeaking(false);
        setAudioLevel(0);
      }

      if (mySeq !== speakSeqRef.current) {
        return;
      }

      speakWithMaleBrowser(text, mySeq);
    },
    [
      armWakeForWindow,
      disarmWake,
      geminiVoice,
      isOwnerVoiceLockActive,
      language,
      releaseRawMicStream,
      resumeHandsfreeAfterSpeech,
      speakWithMaleBrowser,
      startBargeInListener,
      stopSpeakingInternal,
      stopTurboWake,
      useGeminiVoice,
      voiceReplyEnabled,
    ]
  );

  // Self-healing safety watchdog: if a low-end browser stalls audio playback without firing onend,
  // cleanly release speaking lock so Jarvis wake listener never freezes permanently.
  useEffect(() => {
    if (!isSpeaking) return;
    const stallTimer = window.setTimeout(() => {
      if (isSpeakingRef.current && !humanVoicePlayer.isSpeaking()) {
        isSpeakingRef.current = false;
        setIsSpeaking(false);
        setAudioLevel(0);
        resumeHandsfreeAfterSpeech();
      }
    }, 28000);
    return () => window.clearTimeout(stallTimer);
  }, [isSpeaking, resumeHandsfreeAfterSpeech]);

  useEffect(() => {
    speakRef.current = speak;
  }, [speak]);

  useEffect(() => {
    return () => {
      if (browserSpeakTimerRef.current !== null) {
        window.clearTimeout(browserSpeakTimerRef.current);
      }
      clearWakeTimers();
      releaseMicHardware();
      humanVoicePlayer.stop();
    };
  }, [clearWakeTimers, releaseMicHardware]);

  return {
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
    activeMicLabel,
    voiceLockNotice,
    lastVoiceVerify,
    armWakeFor5Seconds: armWakeForWindow,
    enterActiveMode: armWakeForWindow,
    enterSleepMode: disarmWake,
    disarmWake,
    activateHandsfreeFromGesture,
    toggleSingleListen,
    triggerPocketTapTalk,
    stopListening,
    stopSpeaking,
    speak,
  };
}
