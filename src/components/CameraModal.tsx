import React, {useCallback, useEffect, useRef, useState} from 'react';
import {
  Camera,
  Check,
  Copy,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  Mic,
  MicOff,
  QrCode,
  RefreshCw,
  RotateCcw,
  ScanEye,
  Send,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import {LanguageMode} from '../types';
import {
  buildVoiceExplainText,
  DetectedCameraObject,
  formatDetectedObjectsSummary,
  mergeTrackedDetections,
  ObjectIntelligenceDetail,
  projectBoxToViewport,
  VisionExplainLanguage,
} from '../utils/visionHudEngine';
import {VisionDetectionPanel} from './VisionDetectionPanel';

export interface CapturedPhotoPayload {
  previewUrl: string;
  base64: string;
  mimeType: string;
}

export interface CameraVoiceCommandSignal {
  action: 'flip' | 'capture' | 'scan_now' | 'set_facing';
  facing?: 'environment' | 'user';
  seq: number;
}

interface CameraModalProps {
  open: boolean;
  initialFacing?: 'environment' | 'user';
  initialQuestion?: string;
  language?: LanguageMode;
  commandSignal?: CameraVoiceCommandSignal | null;
  isSpeaking?: boolean;
  onSpeakText?: (text: string, lang: LanguageMode) => void;
  onStopSpeaking?: () => void;
  onClose: () => void;
  onSendPhotoToJarvis: (photo: CapturedPhotoPayload, question: string) => void;
}

const VISION_QUICK_PROMPTS: Array<{label: string; prompt: string}> = [
  {
    label: 'Identify All',
    prompt:
      'Is photo mein kya kya cheezein hain? Sahi se pehchan kar detail mein batao.',
  },
  {
    label: 'Scan Text (OCR)',
    prompt:
      'Is document ya image par likha hua sara text clean format mein extract (OCR) karke do.',
  },
  {
    label: 'Product Info',
    prompt: 'Is product ka naam, brand, use aur key details batao.',
  },
];

function getRecognitionLang(language: LanguageMode): string {
  if (language === 'urdu') return 'ur-PK';
  if (language === 'hindi') return 'hi-IN';
  if (language === 'punjabi') return 'pa-IN';
  if (language === 'english') return 'en-US';
  return 'en-PK';
}

function defaultExplainLanguage(appLang: LanguageMode): VisionExplainLanguage {
  if (appLang === 'urdu') return 'urdu';
  if (appLang === 'roman-urdu') return 'roman-urdu';
  return 'english';
}

export const CameraModal: React.FC<CameraModalProps> = ({
  open,
  initialFacing = 'environment',
  initialQuestion = '',
  language = 'roman-urdu',
  commandSignal = null,
  isSpeaking = false,
  onSpeakText,
  onStopSpeaking,
  onClose,
  onSendPhotoToJarvis,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const capturedImgRef = useRef<HTMLImageElement | null>(null);
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const detectCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const nativeFileInputRef = useRef<HTMLInputElement | null>(null);
  const recognitionRef = useRef<{stop: () => void} | null>(null);
  const scanAbortRef = useRef<AbortController | null>(null);
  const explainAbortRef = useRef<AbortController | null>(null);
  const scanInFlightRef = useRef(false);
  const lastCommandSeqRef = useRef(0);
  const lastScanFrameRef = useRef<{base64: string; mimeType: string} | null>(null);
  const explainCacheRef = useRef<Map<string, ObjectIntelligenceDetail>>(new Map());

  const [facing, setFacing] = useState<'environment' | 'user'>(initialFacing);
  const [captured, setCaptured] = useState<CapturedPhotoPayload | null>(null);
  const [question, setQuestion] = useState(initialQuestion);
  const [isVoiceAsking, setIsVoiceAsking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const [qrScanResult, setQrScanResult] = useState<{
    rawValue: string;
    format: string;
  } | null>(null);
  const [qrCopied, setQrCopied] = useState(false);
  const [scanningQr, setScanningQr] = useState(false);

  // Live AR Object-Name Detection + Interactive Intelligence State
  const [liveLabelsEnabled, setLiveLabelsEnabled] = useState(true);
  const [detectedObjects, setDetectedObjects] = useState<DetectedCameraObject[]>([]);
  const [sceneSummary, setSceneSummary] = useState('');
  const [isDetectingObjects, setIsDetectingObjects] = useState(false);
  const [detectStatusNote, setDetectStatusNote] = useState<string | null>(null);
  const [viewportDim, setViewportDim] = useState({w: 640, h: 480});
  const [mediaDim, setMediaDim] = useState({w: 1280, h: 720});

  const [selectedObject, setSelectedObject] = useState<DetectedCameraObject | null>(null);
  const [explainLanguage, setExplainLanguage] = useState<VisionExplainLanguage>(
    defaultExplainLanguage(language)
  );
  const [objectDetail, setObjectDetail] = useState<ObjectIntelligenceDetail | null>(null);
  const [isExplaining, setIsExplaining] = useState(false);
  const [explainError, setExplainError] = useState<string | null>(null);

  const abortInFlightScan = useCallback(() => {
    if (scanAbortRef.current) {
      scanAbortRef.current.abort();
      scanAbortRef.current = null;
    }
    scanInFlightRef.current = false;
    setIsDetectingObjects(false);
  }, []);

  const abortInFlightExplain = useCallback(() => {
    if (explainAbortRef.current) {
      explainAbortRef.current.abort();
      explainAbortRef.current = null;
    }
    setIsExplaining(false);
  }, []);

  const stopCamera = useCallback(() => {
    abortInFlightScan();
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  }, [abortInFlightScan]);

  const stopVoiceQuestion = useCallback(() => {
    try {
      recognitionRef.current?.stop();
    } catch {
      // Ignore stop error
    }
    recognitionRef.current = null;
    setIsVoiceAsking(false);
  }, []);

  const startCamera = useCallback(
    async (mode: 'environment' | 'user') => {
      stopCamera();
      abortInFlightExplain();
      setError(null);
      setDetectedObjects([]);
      setSceneSummary('');
      setDetectStatusNote(null);
      setSelectedObject(null);
      setObjectDetail(null);
      setExplainError(null);
      lastScanFrameRef.current = null;
      setStarting(true);
      try {
        if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
          throw new Error(
            'Live browser camera is not supported here. Upload a photo or use Phone Camera below.'
          );
        }
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: {ideal: mode},
            width: {ideal: 1280},
            height: {ideal: 720},
          },
          audio: false,
        });
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => {});
          if (videoRef.current.videoWidth > 0 && videoRef.current.videoHeight > 0) {
            setMediaDim({
              w: videoRef.current.videoWidth,
              h: videoRef.current.videoHeight,
            });
          }
        }
      } catch (err: unknown) {
        const msg =
          err instanceof Error
            ? err.message
            : 'Camera permission denied or camera busy.';
        setError(msg);
      } finally {
        setStarting(false);
      }
    },
    [abortInFlightExplain, stopCamera]
  );

  // Track viewfinder dimensions for pixel-accurate AR bounding box projection
  useEffect(() => {
    if (!open) return;
    const el = viewportRef.current;
    if (!el) return;
    const measure = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setViewportDim({w: rect.width, h: rect.height});
      }
    };
    measure();
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(measure);
      ro.observe(el);
      return () => ro.disconnect();
    }
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [open]);

  const captureLightweightScanFrame = useCallback((): {
    base64: string;
    mimeType: string;
  } | null => {
    if (captured) {
      return {base64: captured.base64, mimeType: captured.mimeType};
    }
    const video = videoRef.current;
    const canvas = detectCanvasRef.current;
    if (!video || !canvas || video.videoWidth === 0 || video.videoHeight === 0) {
      return null;
    }
    const maxDim = 640;
    let w = video.videoWidth;
    let h = video.videoHeight;
    setMediaDim((prev) => (prev.w === w && prev.h === h ? prev : {w, h}));
    if (w > maxDim || h > maxDim) {
      if (w >= h) {
        h = Math.round((h * maxDim) / w);
        w = maxDim;
      } else {
        w = Math.round((w * maxDim) / h);
        h = maxDim;
      }
    }
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(video, 0, 0, w, h);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.72);
    const base64 = dataUrl.split(',')[1] || '';
    if (!base64) return null;
    return {base64, mimeType: 'image/jpeg'};
  }, [captured]);

  const runObjectScanOnce = useCallback(
    async (explicitPhoto?: CapturedPhotoPayload) => {
      if (scanInFlightRef.current) return;
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        setDetectStatusNote(
          language === 'english'
            ? 'Offline — reconnect for AI object detection'
            : 'Offline — live object detection ke liye internet chahiye'
        );
        return;
      }
      const frame = explicitPhoto
        ? {base64: explicitPhoto.base64, mimeType: explicitPhoto.mimeType}
        : captureLightweightScanFrame();
      if (!frame) return;

      lastScanFrameRef.current = frame;
      scanInFlightRef.current = true;
      setIsDetectingObjects(true);
      setDetectStatusNote(null);

      const ctrl = new AbortController();
      scanAbortRef.current = ctrl;
      const timerId = window.setTimeout(() => ctrl.abort(), 9500);

      try {
        const resp = await fetch('/api/vision/detect', {
          method: 'POST',
          headers: {'Content-Type': 'application/json'},
          signal: ctrl.signal,
          body: JSON.stringify({
            imageBase64: frame.base64,
            imageMimeType: frame.mimeType,
            language,
          }),
        });
        const data = (await resp.json().catch(() => ({}))) as {
          sceneSummary?: string;
          objects?: DetectedCameraObject[];
          error?: string;
          code?: string;
        };
        if (resp.status === 429 || data.code === 'QUOTA_EXCEEDED') {
          setDetectStatusNote(
            language === 'english'
              ? 'Auto-detection paused briefly (API quota)'
              : 'Auto-detection kuch dair ke liye ruk gaya hai (API quota)'
          );
          setLiveLabelsEnabled(false);
          return;
        }
        if (resp.ok && Array.isArray(data.objects)) {
          const now = Date.now();
          if (explicitPhoto || captured) {
            setDetectedObjects(
              data.objects.map((o) => ({...o, lastSeenAt: now}))
            );
          } else {
            setDetectedObjects((prev) =>
              mergeTrackedDetections(prev, data.objects || [], now)
            );
          }
          setSceneSummary(
            typeof data.sceneSummary === 'string' ? data.sceneSummary : ''
          );
        } else if (!resp.ok && data.error) {
          setDetectStatusNote(data.error);
        }
      } catch {
        // Ignore transient aborts smoothly
      } finally {
        window.clearTimeout(timerId);
        if (scanAbortRef.current === ctrl) {
          scanAbortRef.current = null;
        }
        scanInFlightRef.current = false;
        setIsDetectingObjects(false);
      }
    },
    [captureLightweightScanFrame, captured, language]
  );

  // Fetch rich structured AI intelligence for a clicked object in English / Urdu / Roman Urdu
  const fetchObjectIntelligence = useCallback(
    async (
      targetObj: DetectedCameraObject,
      targetLang: VisionExplainLanguage,
      speakAfter = false
    ) => {
      abortInFlightExplain();
      setExplainError(null);

      const frame =
        (captured
          ? {base64: captured.base64, mimeType: captured.mimeType}
          : null) ||
        lastScanFrameRef.current ||
        captureLightweightScanFrame();

      if (!frame) {
        setExplainError(
          'No camera frame available yet. Point the camera or upload a photo first.'
        );
        return;
      }

      const cacheKey = `${targetLang}::${targetObj.name.toLowerCase()}::${frame.base64.slice(0, 48)}::${frame.base64.length}`;
      const cached = explainCacheRef.current.get(cacheKey);
      if (cached) {
        setObjectDetail(cached);
        setIsExplaining(false);
        if (speakAfter && onSpeakText) {
          onSpeakText(buildVoiceExplainText(cached, targetLang), targetLang);
        }
        return;
      }

      setIsExplaining(true);
      setObjectDetail(null);

      const ctrl = new AbortController();
      explainAbortRef.current = ctrl;
      const timerId = window.setTimeout(() => ctrl.abort(), 11000);

      try {
        const resp = await fetch('/api/vision/explain', {
          method: 'POST',
          headers: {'Content-Type': 'application/json'},
          signal: ctrl.signal,
          body: JSON.stringify({
            imageBase64: frame.base64,
            imageMimeType: frame.mimeType,
            objectName: targetObj.name,
            localName: targetObj.localName || '',
            category: targetObj.category || 'other',
            box: targetObj.box,
            language: targetLang,
          }),
        });
        const data = (await resp.json().catch(() => ({}))) as {
          detail?: ObjectIntelligenceDetail;
          error?: string;
        };

        if (!resp.ok || !data.detail) {
          setExplainError(
            data.error ||
              (targetLang === 'urdu'
                ? 'اس شے کی تفصیل حاصل نہیں ہو سکی۔ دوبارہ کوشش کریں۔'
                : 'Could not retrieve object intelligence right now. Please retry.')
          );
          return;
        }

        if (explainCacheRef.current.size > 36) {
          const oldest = explainCacheRef.current.keys().next().value;
          if (oldest) explainCacheRef.current.delete(oldest);
        }
        explainCacheRef.current.set(cacheKey, data.detail);
        setObjectDetail(data.detail);
        if (speakAfter && onSpeakText) {
          onSpeakText(buildVoiceExplainText(data.detail, targetLang), targetLang);
        }
      } catch (err: unknown) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          return;
        }
        setExplainError(
          targetLang === 'urdu'
            ? 'نیٹ ورک کی وجہ سے تجزیہ مکمل نہیں ہو سکا۔ دوبارہ کوشش کریں۔'
            : 'Network interruption while analyzing this object. Please retry.'
        );
      } finally {
        window.clearTimeout(timerId);
        if (explainAbortRef.current === ctrl) {
          explainAbortRef.current = null;
        }
        setIsExplaining(false);
      }
    },
    [abortInFlightExplain, captureLightweightScanFrame, captured, onSpeakText]
  );

  const handleSelectDetectedObject = useCallback(
    (obj: DetectedCameraObject, overrideLang?: VisionExplainLanguage, speakAfter = false) => {
      const lang = overrideLang ?? explainLanguage;
      setSelectedObject(obj);
      if (overrideLang) {
        setExplainLanguage(overrideLang);
      }
      void fetchObjectIntelligence(obj, lang, speakAfter);
    },
    [explainLanguage, fetchObjectIntelligence]
  );

  const handleChangeExplainLanguage = useCallback(
    (nextLang: VisionExplainLanguage) => {
      setExplainLanguage(nextLang);
      if (selectedObject) {
        void fetchObjectIntelligence(selectedObject, nextLang, false);
      }
    },
    [fetchObjectIntelligence, selectedObject]
  );

  const handleSpeakExplanation = useCallback(
    (detail: ObjectIntelligenceDetail, lang: VisionExplainLanguage) => {
      if (!onSpeakText) return;
      const speechText = buildVoiceExplainText(detail, lang);
      onSpeakText(speechText, lang);
    },
    [onSpeakText]
  );

  // Automatic Real-Time Object Detection Loop whenever live camera is active
  useEffect(() => {
    if (!open || captured || error || starting || !liveLabelsEnabled) {
      return;
    }
    const initialTimer = window.setTimeout(() => {
      if (document.visibilityState === 'visible') {
        void runObjectScanOnce();
      }
    }, 550);

    const intervalId = window.setInterval(() => {
      if (document.visibilityState === 'visible' && !scanInFlightRef.current) {
        void runObjectScanOnce();
      }
    }, 2800);

    return () => {
      window.clearTimeout(initialTimer);
      window.clearInterval(intervalId);
    };
  }, [open, captured, error, starting, liveLabelsEnabled, runObjectScanOnce]);

  useEffect(() => {
    if (open) {
      setFacing(initialFacing);
      setCaptured(null);
      setQrScanResult(null);
      setDetectedObjects([]);
      setSceneSummary('');
      setDetectStatusNote(null);
      setSelectedObject(null);
      setObjectDetail(null);
      setExplainError(null);
      setExplainLanguage(defaultExplainLanguage(language));
      setLiveLabelsEnabled(true);
      setQuestion(initialQuestion || '');
      explainCacheRef.current.clear();
      startCamera(initialFacing);
    } else {
      stopCamera();
      abortInFlightExplain();
      stopVoiceQuestion();
    }
    return () => {
      stopCamera();
      abortInFlightExplain();
      stopVoiceQuestion();
    };
  }, [
    open,
    initialFacing,
    initialQuestion,
    language,
    startCamera,
    stopCamera,
    abortInFlightExplain,
    stopVoiceQuestion,
  ]);

  const captureFrameFromVideo = useCallback((): CapturedPhotoPayload | null => {
    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (!video || !canvas || video.videoWidth === 0) return null;

    const maxDim = 1280;
    let w = video.videoWidth;
    let h = video.videoHeight;
    if (w > maxDim || h > maxDim) {
      if (w >= h) {
        h = Math.round((h * maxDim) / w);
        w = maxDim;
      } else {
        w = Math.round((w * maxDim) / h);
        h = maxDim;
      }
    }
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(video, 0, 0, w, h);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.88);
    const base64 = dataUrl.split(',')[1] || '';
    if (!base64) return null;
    return {previewUrl: dataUrl, base64, mimeType: 'image/jpeg'};
  }, []);

  const handleCapture = useCallback(() => {
    const photo = captureFrameFromVideo();
    if (!photo) return;
    setCaptured(photo);
    setSelectedObject(null);
    setObjectDetail(null);
    stopCamera();
    void runObjectScanOnce(photo);
  }, [captureFrameFromVideo, runObjectScanOnce, stopCamera]);

  const handleFlip = useCallback(() => {
    const next = facing === 'environment' ? 'user' : 'environment';
    setFacing(next);
    setCaptured(null);
    startCamera(next);
  }, [facing, startCamera]);

  // Execute live hands-free voice camera commands
  useEffect(() => {
    if (!open || !commandSignal || commandSignal.seq === lastCommandSeqRef.current) {
      return;
    }
    lastCommandSeqRef.current = commandSignal.seq;
    if (commandSignal.action === 'flip') {
      handleFlip();
    } else if (commandSignal.action === 'set_facing' && commandSignal.facing) {
      setFacing(commandSignal.facing);
      setCaptured(null);
      startCamera(commandSignal.facing);
    } else if (commandSignal.action === 'capture') {
      handleCapture();
    } else if (commandSignal.action === 'scan_now') {
      setLiveLabelsEnabled(true);
      void runObjectScanOnce();
    }
  }, [open, commandSignal, handleFlip, handleCapture, startCamera, runObjectScanOnce]);

  if (!open) return null;

  const handleScanQrOrBarcode = async () => {
    setScanningQr(true);
    setQrScanResult(null);
    setError(null);
    try {
      type BarcodeDetectorCtor = new (opts?: {formats?: string[]}) => {
        detect: (
          src: HTMLVideoElement | HTMLImageElement | HTMLCanvasElement
        ) => Promise<Array<{rawValue?: string; format?: string}>>;
      };
      const Detector = (
        window as unknown as {BarcodeDetector?: BarcodeDetectorCtor}
      ).BarcodeDetector;
      const sourceEl = captured
        ? await new Promise<HTMLImageElement | null>((resolve) => {
            const img = new Image();
            img.onload = () => resolve(img);
            img.onerror = () => resolve(null);
            img.src = captured.previewUrl;
          })
        : videoRef.current && videoRef.current.videoWidth > 0
          ? videoRef.current
          : null;

      if (Detector && sourceEl) {
        const detector = new Detector({
          formats: [
            'qr_code',
            'ean_13',
            'ean_8',
            'upc_a',
            'upc_e',
            'code_128',
            'code_39',
          ],
        });
        const hits = await detector.detect(sourceEl);
        const first = hits.find((h) => h.rawValue && h.rawValue.trim());
        if (first?.rawValue) {
          setQrScanResult({
            rawValue: first.rawValue.trim(),
            format: (first.format || 'code').toUpperCase(),
          });
          setScanningQr(false);
          return;
        }
      }
      handleSnapAndAsk(
        'Is image mein mojood QR code ya barcode read karo aur uska exact text/URL/product code batao.'
      );
    } catch {
      handleSnapAndAsk(
        'Is image mein mojood QR code ya barcode read karo aur uska exact text/URL/product code batao.'
      );
    } finally {
      setScanningQr(false);
    }
  };

  const handleSnapAndAsk = (overridePrompt?: string) => {
    const rawQ = (overridePrompt ?? question).trim();

    // Check if the user asked Jarvis via voice/text to explain a detected object in Urdu or English right here!
    if (rawQ && detectedObjects.length > 0 && !overridePrompt) {
      const wantsUrdu = /\b(urdu|اردو)\b/i.test(rawQ);
      const wantsEnglish = /\b(english|angrezi)\b/i.test(rawQ);
      const wantsExplain = /\b(explain|describe|batao|bata|tell me|what is|kya hai|samjhao|voice|bolo|sunao)\b/i.test(
        rawQ
      );
      if (wantsExplain && (wantsUrdu || wantsEnglish || selectedObject)) {
        const matchedObj =
          detectedObjects.find((o) =>
            rawQ.toLowerCase().includes(o.name.toLowerCase())
          ) ||
          selectedObject ||
          detectedObjects[0];
        if (matchedObj) {
          const targetLang: VisionExplainLanguage = wantsUrdu
            ? 'urdu'
            : wantsEnglish
              ? 'english'
              : explainLanguage;
          setQuestion('');
          handleSelectDetectedObject(matchedObj, targetLang, true);
          return;
        }
      }
    }

    const chosenQuestion =
      rawQ ||
      (language === 'english'
        ? 'Identify what is in this photo accurately and explain it clearly.'
        : 'Is photo mein jo cheez hai use sahi se pehchan kar detail mein batao.');

    let photo = captured;
    if (!photo) {
      photo = captureFrameFromVideo();
    }
    if (!photo) {
      setError(
        'Camera frame is still loading — wait a moment or pick a photo using Phone Camera.'
      );
      return;
    }

    onStopSpeaking?.();
    stopVoiceQuestion();
    stopCamera();
    onSendPhotoToJarvis(photo, chosenQuestion);
    onClose();
  };

  const handleAskObjectInChat = (
    obj: DetectedCameraObject,
    detail: ObjectIntelligenceDetail | null
  ) => {
    const prompt =
      explainLanguage === 'urdu'
        ? `اس تصویر میں موجود ${detail?.name || obj.name} کے بارے میں مزید تفصیل سے بتائیں۔`
        : explainLanguage === 'roman-urdu'
          ? `Is photo mein mojood ${detail?.name || obj.name} ke baare mein mazeed detail mein batao.`
          : `Tell me more in detail about the ${detail?.name || obj.name} detected in this image.`;
    handleSnapAndAsk(prompt);
  };

  const handleToggleVoiceQuestion = () => {
    if (isVoiceAsking) {
      stopVoiceQuestion();
      return;
    }
    const SpeechRec =
      (
        window as unknown as {
          SpeechRecognition?: new () => {
            lang: string;
            interimResults: boolean;
            maxAlternatives: number;
            onresult:
              | ((e: {results: ArrayLike<ArrayLike<{transcript: string}>>}) => void)
              | null;
            onerror: (() => void) | null;
            onend: (() => void) | null;
            start: () => void;
            stop: () => void;
          };
          webkitSpeechRecognition?: new () => {
            lang: string;
            interimResults: boolean;
            maxAlternatives: number;
            onresult:
              | ((e: {results: ArrayLike<ArrayLike<{transcript: string}>>}) => void)
              | null;
            onerror: (() => void) | null;
            onend: (() => void) | null;
            start: () => void;
            stop: () => void;
          };
        }
      ).SpeechRecognition ||
      (
        window as unknown as {
          webkitSpeechRecognition?: new () => {
            lang: string;
            interimResults: boolean;
            maxAlternatives: number;
            onresult:
              | ((e: {results: ArrayLike<ArrayLike<{transcript: string}>>}) => void)
              | null;
            onerror: (() => void) | null;
            onend: (() => void) | null;
            start: () => void;
            stop: () => void;
          };
        }
      ).webkitSpeechRecognition;

    if (!SpeechRec) {
      setError(
        'Voice input is not supported in this browser — type your question below.'
      );
      return;
    }

    try {
      const rec = new SpeechRec();
      rec.lang = getRecognitionLang(language);
      rec.interimResults = true;
      rec.maxAlternatives = 1;
      rec.onresult = (event) => {
        let spoken = '';
        for (let i = 0; i < event.results.length; i++) {
          spoken += event.results[i][0]?.transcript || '';
        }
        if (spoken.trim()) {
          setQuestion(spoken.trim());
        }
      };
      rec.onerror = () => {
        setIsVoiceAsking(false);
      };
      rec.onend = () => {
        setIsVoiceAsking(false);
        recognitionRef.current = null;
      };
      recognitionRef.current = rec;
      setIsVoiceAsking(true);
      rec.start();
    } catch {
      setIsVoiceAsking(false);
    }
  };

  const handleRetake = () => {
    onStopSpeaking?.();
    setCaptured(null);
    setDetectedObjects([]);
    setSceneSummary('');
    setSelectedObject(null);
    setObjectDetail(null);
    setExplainError(null);
    startCamera(facing);
  };

  const handleSavePhoto = () => {
    if (!captured) return;
    const a = document.createElement('a');
    a.href = captured.previewUrl;
    a.download = `jarvis-vision-${Date.now()}.jpg`;
    document.body.appendChild(a);
    a.click();
    a.remove();
  };

  const handleNativeCapture = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : '';
      const base64 = dataUrl.split(',')[1] || '';
      if (!base64) return;
      onStopSpeaking?.();
      stopCamera();
      abortInFlightExplain();
      setError(null);
      const photoPayload: CapturedPhotoPayload = {
        previewUrl: dataUrl,
        base64,
        mimeType: file.type || 'image/jpeg',
      };
      setCaptured(photoPayload);
      setDetectedObjects([]);
      setSelectedObject(null);
      setObjectDetail(null);
      setExplainError(null);
      void runObjectScanOnce(photoPayload);
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const hudSummaryText =
    detectStatusNote ||
    (detectedObjects.length > 0
      ? formatDetectedObjectsSummary(detectedObjects, language)
      : isDetectingObjects
        ? language === 'english'
          ? 'Scanning live view for objects...'
          : 'Samne ki cheezein scan ho rahi hain...'
        : !liveLabelsEnabled && !captured
          ? language === 'english'
            ? 'Auto-detection paused'
            : 'Auto-detection paused hai'
          : sceneSummary ||
            (language === 'english'
              ? 'Point camera at any object, person, animal, or vehicle'
              : 'Kisi bhi cheez par camera rakhein — naam panel mein show hoga'));

  const isFrontLiveMirrored = !captured && facing === 'user';
  const hasFrameAvailable = Boolean(captured || (!error && !starting));

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Jarvis Interactive Camera Vision"
      data-testid="camera-vision-modal"
      className="fixed inset-0 z-50 flex flex-col bg-[#030711] text-white"
    >
      {/* Top Vision Bar */}
      <header className="flex items-center justify-between gap-2 px-4 py-2.5 pt-safe border-b border-sky-500/20 bg-[#050C1B]/95 backdrop-blur-md shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <ScanEye className="h-5 w-5 shrink-0 text-cyan-400" />
          <div className="min-w-0">
            <h1 className="truncate font-display text-sm font-semibold tracking-wide text-sky-50">
              J.A.R.V.I.S. Camera Vision
            </h1>
            <p className="truncate text-[11px] text-slate-400">
              {captured
                ? 'Photo Frame · Click any detected name for details'
                : facing === 'user'
                  ? 'Front Camera · Real-Time AI Object Detection'
                  : 'Rear Camera · Real-Time AI Object Detection'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {hasFrameAvailable && (
            <>
              <button
                type="button"
                data-testid="camera-live-labels-toggle"
                onClick={() => {
                  if (captured) {
                    void runObjectScanOnce(captured);
                    return;
                  }
                  setLiveLabelsEnabled((v) => !v);
                }}
                aria-label={
                  liveLabelsEnabled
                    ? 'Pause automatic object detection'
                    : 'Enable automatic object detection'
                }
                className={`inline-flex h-10 items-center gap-1.5 rounded-xl border px-2.5 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  liveLabelsEnabled
                    ? 'border-cyan-400/50 bg-cyan-500/15 text-cyan-100'
                    : 'border-slate-700 bg-slate-900/90 text-slate-300'
                }`}
              >
                {liveLabelsEnabled ? (
                  <Eye className="h-3.5 w-3.5 text-cyan-300" />
                ) : (
                  <EyeOff className="h-3.5 w-3.5 text-slate-400" />
                )}
                <span className="hidden sm:inline">
                  {liveLabelsEnabled ? 'Auto Detect' : 'Paused'}
                </span>
              </button>
              <button
                type="button"
                data-testid="camera-scan-now-btn"
                disabled={isDetectingObjects}
                onClick={() => void runObjectScanOnce(captured || undefined)}
                aria-label="Scan objects now"
                title="Scan objects now"
                className="flex h-10 w-10 items-center justify-center rounded-xl border border-sky-500/25 bg-sky-500/10 text-sky-200 hover:bg-sky-500/20 disabled:opacity-50 cursor-pointer"
              >
                <Sparkles
                  className={`h-4 w-4 ${isDetectingObjects ? 'animate-pulse text-cyan-300' : ''}`}
                />
              </button>
            </>
          )}
          {!captured && (
            <button
              type="button"
              onClick={handleFlip}
              aria-label="Switch camera front or back"
              className="flex h-10 w-10 items-center justify-center rounded-xl border border-sky-500/25 bg-sky-500/10 text-sky-200 hover:bg-sky-500/20 cursor-pointer"
            >
              <RefreshCw className="h-4 w-4" />
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              onStopSpeaking?.();
              stopVoiceQuestion();
              stopCamera();
              abortInFlightExplain();
              onClose();
            }}
            aria-label="Close camera"
            className="flex h-10 w-10 items-center justify-center rounded-xl border border-slate-700 bg-slate-900 text-slate-300 hover:text-white cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
      </header>

      {/* Main Responsive Workspace: Desktop 2-Column Split / Mobile Stacked */}
      <div className="flex-1 min-h-0 flex flex-col lg:grid lg:grid-cols-[minmax(0,1fr)_390px] overflow-hidden">
        {/* Left Column: Live Viewfinder + Compact Action Deck */}
        <div
          className={`flex flex-col min-h-0 shrink-0 lg:h-auto lg:flex-1 overflow-hidden transition-all duration-200 ${
            selectedObject
              ? 'h-[30vh] min-h-[180px]'
              : 'h-[44vh] min-h-[230px]'
          }`}
        >
          {/* Live Viewfinder with Interactive AR Bounding Boxes */}
          <div
            ref={viewportRef}
            className="relative flex-1 min-h-0 flex items-center justify-center overflow-hidden bg-black"
          >
            <canvas ref={canvasRef} className="hidden" />
            <canvas ref={detectCanvasRef} className="hidden" />
            <input
              ref={nativeFileInputRef}
              data-testid="camera-file-input"
              type="file"
              accept="image/*"
              capture="environment"
              onChange={handleNativeCapture}
              className="hidden"
            />

            {captured ? (
              <img
                ref={capturedImgRef}
                src={captured.previewUrl}
                alt="Captured frame for Jarvis object detection"
                onLoad={(e) => {
                  const img = e.currentTarget;
                  if (img.naturalWidth > 0 && img.naturalHeight > 0) {
                    setMediaDim({w: img.naturalWidth, h: img.naturalHeight});
                  }
                }}
                className="max-h-full max-w-full object-contain"
              />
            ) : error ? (
              <div className="max-w-sm px-6 text-center space-y-3">
                <p className="text-sm text-sky-100">{error}</p>
                <p className="text-xs text-slate-400">
                  Upload any photo or open your Phone Camera to detect every object, person, animal, or vehicle interactively.
                </p>
                <div className="flex flex-wrap justify-center gap-2">
                  <button
                    type="button"
                    onClick={() => startCamera(facing)}
                    className="min-h-[42px] rounded-xl border border-sky-500/40 bg-sky-500/10 px-4 py-2 text-xs font-medium text-sky-200 hover:bg-sky-500/20 cursor-pointer"
                  >
                    Retry Live Camera
                  </button>
                  <button
                    type="button"
                    data-testid="camera-upload-photo-btn"
                    onClick={() => nativeFileInputRef.current?.click()}
                    className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-cyan-400 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-cyan-300 cursor-pointer"
                  >
                    <Upload className="h-4 w-4" />
                    <span>Upload / Phone Camera</span>
                  </button>
                </div>
              </div>
            ) : (
              <>
                <video
                  ref={videoRef}
                  autoPlay
                  playsInline
                  muted
                  onLoadedMetadata={(e) => {
                    const v = e.currentTarget;
                    if (v.videoWidth > 0 && v.videoHeight > 0) {
                      setMediaDim({w: v.videoWidth, h: v.videoHeight});
                    }
                  }}
                  className={`h-full w-full object-cover ${isFrontLiveMirrored ? 'scale-x-[-1]' : ''}`}
                />

                {detectedObjects.length === 0 && (
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 flex items-center justify-center p-6"
                  >
                    <div className="relative h-44 w-44 sm:h-60 sm:w-60">
                      <span className="absolute top-0 left-0 h-6 w-6 border-t-2 border-l-2 border-sky-400/80" />
                      <span className="absolute top-0 right-0 h-6 w-6 border-t-2 border-r-2 border-sky-400/80" />
                      <span className="absolute bottom-0 left-0 h-6 w-6 border-b-2 border-l-2 border-sky-400/80" />
                      <span className="absolute bottom-0 right-0 h-6 w-6 border-b-2 border-r-2 border-sky-400/80" />
                      <div className="absolute inset-x-3 top-1/2 h-px bg-gradient-to-r from-transparent via-cyan-400/85 to-transparent jarvis-vision-scan" />
                    </div>
                  </div>
                )}

                {starting && (
                  <div className="absolute inset-0 flex items-center justify-center bg-black/65 text-xs font-medium tracking-wide text-sky-200">
                    Starting camera sensor...
                  </div>
                )}
              </>
            )}

            {/* Top-Center Live Status Strip (shown while scanning or before objects lock so AR labels stay unobstructed) */}
            {hasFrameAvailable && (detectedObjects.length === 0 || isDetectingObjects || Boolean(detectStatusNote)) && (
              <div
                data-testid="camera-live-hud-strip"
                className="pointer-events-none absolute top-2.5 inset-x-3 z-20 flex justify-center"
              >
                <div className="inline-flex max-w-full items-center gap-2 rounded-lg border border-sky-400/35 bg-[#041022]/88 px-3 py-1 text-xs font-medium text-sky-100 backdrop-blur-md">
                  <span className="truncate">{hudSummaryText}</span>
                </div>
              </div>
            )}

            {/* Interactive AR Object Bounding Boxes + Clickable Name Labels Directly Above Each Object */}
            {hasFrameAvailable && detectedObjects.length > 0 && (
              <div
                data-testid="camera-ar-overlays"
                className="pointer-events-none absolute inset-0 z-10"
              >
                {detectedObjects.map((obj) => {
                  const isSelected = selectedObject?.id === obj.id;
                  const proj = projectBoxToViewport(
                    obj.box,
                    mediaDim.w,
                    mediaDim.h,
                    viewportDim.w,
                    viewportDim.h,
                    captured ? 'contain' : 'cover',
                    isFrontLiveMirrored
                  );
                  const confPct = Math.round(obj.confidence * 100);
                  const displayName =
                    obj.localName &&
                    language !== 'english' &&
                    obj.localName.toLowerCase() !== obj.name.toLowerCase()
                      ? `${obj.name} · ${obj.localName}`
                      : obj.name;

                  return (
                    <React.Fragment key={obj.id}>
                      {/* Clickable Object Highlight Box */}
                      <button
                        type="button"
                        aria-label={`Select ${obj.name} on camera view`}
                        onClick={() => handleSelectDetectedObject(obj)}
                        style={{
                          left: `${proj.leftPct}%`,
                          top: `${proj.topPct}%`,
                          width: `${proj.widthPct}%`,
                          height: `${proj.heightPct}%`,
                        }}
                        className={`pointer-events-auto absolute rounded-md transition-all duration-200 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300 ${
                          isSelected
                            ? 'border-2 border-amber-300 bg-amber-300/12 shadow-[0_0_24px_rgba(251,191,36,0.35)]'
                            : 'border border-cyan-400/45 bg-cyan-400/[0.04] hover:border-cyan-300 hover:bg-cyan-400/10'
                        }`}
                      >
                        <span
                          className={`absolute -top-0.5 -left-0.5 h-3 w-3 border-t-2 border-l-2 ${
                            isSelected ? 'border-amber-300' : 'border-cyan-300'
                          }`}
                        />
                        <span
                          className={`absolute -top-0.5 -right-0.5 h-3 w-3 border-t-2 border-r-2 ${
                            isSelected ? 'border-amber-300' : 'border-cyan-300'
                          }`}
                        />
                        <span
                          className={`absolute -bottom-0.5 -left-0.5 h-3 w-3 border-b-2 border-l-2 ${
                            isSelected ? 'border-amber-300' : 'border-cyan-300'
                          }`}
                        />
                        <span
                          className={`absolute -bottom-0.5 -right-0.5 h-3 w-3 border-b-2 border-r-2 ${
                            isSelected ? 'border-amber-300' : 'border-cyan-300'
                          }`}
                        />
                      </button>

                      {/* Floating Clickable Object Name Tag Directly ABOVE the Object */}
                      <button
                        type="button"
                        data-testid="camera-object-label"
                        onClick={() => handleSelectDetectedObject(obj)}
                        style={{
                          left: `${proj.labelLeftPct}%`,
                          top: `${proj.labelTopPct}%`,
                        }}
                        className={`pointer-events-auto absolute -translate-x-1/2 ${
                          proj.placeLabelInside ? '' : '-translate-y-full'
                        } inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-semibold backdrop-blur-md transition-all duration-200 cursor-pointer ${
                          isSelected
                            ? 'border-amber-300 bg-amber-400 text-slate-950 shadow-[0_0_20px_rgba(251,191,36,0.5)]'
                            : 'border-cyan-300/70 bg-[#031224]/92 text-white hover:bg-cyan-500/30'
                        }`}
                      >
                        <span className="whitespace-nowrap">{displayName}</span>
                        <span
                          className={`font-mono text-[10px] tabular-nums ${
                            isSelected ? 'text-slate-900' : 'text-cyan-300/90'
                          }`}
                        >
                          {confPct}%
                        </span>
                      </button>
                    </React.Fragment>
                  );
                })}
              </div>
            )}
          </div>

          {/* Desktop Bottom Controls Bar (on Mobile, compact controls live below or in footer) */}
          <div className="hidden lg:block border-t border-sky-500/20 bg-[#050C1B]/95 px-4 py-3 space-y-2.5 shrink-0">
            {qrScanResult && (
              <div
                data-testid="camera-qr-result"
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-400/40 bg-emerald-500/15 px-3.5 py-2 text-xs text-emerald-100"
              >
                <div className="min-w-0 flex-1">
                  <span className="font-mono text-[10px] uppercase tracking-wider text-emerald-300">
                    {qrScanResult.format} Decoded
                  </span>
                  <p className="truncate font-medium text-white">
                    {qrScanResult.rawValue}
                  </p>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        await navigator.clipboard.writeText(qrScanResult.rawValue);
                        setQrCopied(true);
                        window.setTimeout(() => setQrCopied(false), 1500);
                      } catch {
                        // Ignore
                      }
                    }}
                    className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-emerald-400/40 bg-emerald-500/20 px-2.5 text-[11px] font-semibold text-emerald-100 hover:bg-emerald-500/30 cursor-pointer"
                  >
                    {qrCopied ? (
                      <Check className="h-3.5 w-3.5" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                    <span>{qrCopied ? 'Copied' : 'Copy'}</span>
                  </button>
                  {/^https?:\/\//i.test(qrScanResult.rawValue) && (
                    <a
                      href={qrScanResult.rawValue}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex min-h-[34px] items-center gap-1 rounded-lg bg-emerald-400 px-2.5 text-[11px] font-semibold text-slate-950 hover:bg-emerald-300"
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                      <span>Open</span>
                    </a>
                  )}
                </div>
              </div>
            )}

            {/* Quick Actions Row */}
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-1.5 overflow-x-auto">
                <button
                  type="button"
                  data-testid="camera-qr-scan-btn"
                  disabled={scanningQr}
                  onClick={() => void handleScanQrOrBarcode()}
                  className="inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-lg border border-emerald-400/40 bg-emerald-500/12 px-3 text-xs font-medium text-emerald-200 hover:bg-emerald-500/20 cursor-pointer disabled:opacity-50"
                >
                  <QrCode className="h-3.5 w-3.5" />
                  <span>{scanningQr ? 'Scanning...' : 'QR / Barcode'}</span>
                </button>
                {VISION_QUICK_PROMPTS.map((item) => (
                  <button
                    key={item.label}
                    type="button"
                    onClick={() => {
                      setQuestion(item.prompt);
                      if (hasFrameAvailable) {
                        handleSnapAndAsk(item.prompt);
                      }
                    }}
                    className="min-h-[36px] shrink-0 rounded-lg border border-sky-500/25 bg-sky-500/10 px-3 text-xs font-medium text-sky-200 hover:bg-sky-500/20 cursor-pointer"
                  >
                    {item.label}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {captured ? (
                  <>
                    <button
                      type="button"
                      onClick={handleRetake}
                      className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-slate-700 px-3 text-xs font-medium text-slate-200 hover:bg-slate-800 cursor-pointer"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      <span>Retake</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleSavePhoto}
                      className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-slate-700 px-3 text-xs font-medium text-slate-200 hover:bg-slate-800 cursor-pointer"
                    >
                      <Download className="h-3.5 w-3.5" />
                      <span>Save</span>
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => nativeFileInputRef.current?.click()}
                      className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-slate-700 px-3 text-xs font-medium text-slate-200 hover:bg-slate-800 cursor-pointer"
                    >
                      <Upload className="h-3.5 w-3.5" />
                      <span>Upload Photo</span>
                    </button>
                    {!error && (
                      <button
                        type="button"
                        onClick={handleCapture}
                        aria-label="Capture photo freeze-frame"
                        className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-sky-400/50 bg-sky-500/15 px-3 text-xs font-semibold text-sky-100 hover:bg-sky-500/25 cursor-pointer"
                      >
                        <Camera className="h-3.5 w-3.5" />
                        <span>Freeze Frame</span>
                      </button>
                    )}
                  </>
                )}
              </div>
            </div>

            {/* Ask Voice or Text Input */}
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleToggleVoiceQuestion}
                aria-label={
                  isVoiceAsking
                    ? 'Stop voice question'
                    : 'Speak your question about this object'
                }
                title="Speak your question (e.g. Explain in Urdu)"
                className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border transition-colors cursor-pointer ${
                  isVoiceAsking
                    ? 'border-cyan-400 bg-cyan-400 text-slate-950'
                    : 'border-sky-500/30 bg-sky-500/10 text-sky-300 hover:bg-sky-500/20'
                }`}
              >
                {isVoiceAsking ? (
                  <MicOff className="h-4 w-4" />
                ) : (
                  <Mic className="h-4 w-4" />
                )}
              </button>

              <input
                type="text"
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                placeholder="Ask about any detected object or say 'Explain in Urdu'..."
                aria-label="Ask Jarvis a question about what the camera sees"
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleSnapAndAsk();
                  }
                }}
                className="min-h-[44px] min-w-0 flex-1 rounded-xl border border-slate-700 bg-[#0A1324] px-3.5 text-sm text-sky-50 placeholder:text-slate-400 focus:border-cyan-400 focus:outline-none"
              />

              <button
                type="button"
                data-testid="camera-snap-ask-btn"
                onClick={() => handleSnapAndAsk()}
                className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-xl bg-sky-400 px-4 text-xs font-semibold text-slate-950 hover:bg-sky-300 cursor-pointer"
              >
                <Send className="h-3.5 w-3.5" />
                <span>{captured ? 'Ask Jarvis' : 'Scan & Ask'}</span>
              </button>
            </div>
          </div>
        </div>

        {/* Right Column (Desktop) / Bottom Interactive Panel (Mobile): Clickable Detection Panel + Object Intelligence */}
        <VisionDetectionPanel
          objects={detectedObjects}
          sceneSummary={sceneSummary}
          isScanning={isDetectingObjects}
          liveLabelsEnabled={liveLabelsEnabled}
          statusNote={detectStatusNote}
          selectedObject={selectedObject}
          detail={objectDetail}
          isExplaining={isExplaining}
          explainError={explainError}
          explainLanguage={explainLanguage}
          isSpeaking={isSpeaking}
          hasFrameAvailable={hasFrameAvailable}
          onSelectObject={(obj) => handleSelectDetectedObject(obj)}
          onClearSelection={() => {
            onStopSpeaking?.();
            abortInFlightExplain();
            setSelectedObject(null);
            setObjectDetail(null);
            setExplainError(null);
          }}
          onChangeExplainLanguage={handleChangeExplainLanguage}
          onRetryExplain={() => {
            if (selectedObject) {
              void fetchObjectIntelligence(selectedObject, explainLanguage, false);
            }
          }}
          onSpeakExplanation={handleSpeakExplanation}
          onStopSpeaking={() => onStopSpeaking?.()}
          onAskInChat={handleAskObjectInChat}
          onScanNow={() => void runObjectScanOnce(captured || undefined)}
        />
      </div>

      {/* Compact Mobile Bottom Toolbar (Upload / Freeze / Voice Ask) */}
      <div className="lg:hidden border-t border-sky-500/20 bg-[#050C1B]/95 px-3 py-2.5 pb-safe flex items-center gap-2 shrink-0">
        {captured ? (
          <button
            type="button"
            onClick={handleRetake}
            className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-slate-700 px-3 text-xs font-medium text-slate-200 cursor-pointer shrink-0"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>Retake</span>
          </button>
        ) : (
          <>
            <button
              type="button"
              onClick={() => nativeFileInputRef.current?.click()}
              aria-label="Upload photo or open phone camera"
              className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-slate-700 px-3 text-xs font-medium text-slate-200 cursor-pointer shrink-0"
            >
              <Upload className="h-3.5 w-3.5" />
              <span>Photo</span>
            </button>
            {!error && (
              <button
                type="button"
                onClick={handleCapture}
                aria-label="Freeze camera frame"
                className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-sky-400/45 bg-sky-500/15 px-3 text-xs font-semibold text-sky-100 cursor-pointer shrink-0"
              >
                <Camera className="h-3.5 w-3.5" />
                <span>Freeze</span>
              </button>
            )}
          </>
        )}

        <button
          type="button"
          onClick={handleToggleVoiceQuestion}
          aria-label={isVoiceAsking ? 'Stop voice question' : 'Ask by voice'}
          className={`flex h-[42px] w-[42px] shrink-0 items-center justify-center rounded-xl border cursor-pointer ${
            isVoiceAsking
              ? 'border-cyan-400 bg-cyan-400 text-slate-950'
              : 'border-sky-500/30 bg-sky-500/10 text-sky-300'
          }`}
        >
          {isVoiceAsking ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
        </button>

        <input
          type="text"
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          placeholder="Ask or 'Explain in Urdu'..."
          aria-label="Ask Jarvis about camera frame"
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              handleSnapAndAsk();
            }
          }}
          className="min-h-[42px] min-w-0 flex-1 rounded-xl border border-slate-700 bg-[#0A1324] px-3 text-xs text-sky-50 placeholder:text-slate-400 focus:border-cyan-400 focus:outline-none"
        />

        <button
          type="button"
          onClick={() => handleSnapAndAsk()}
          aria-label="Send camera question to Jarvis"
          className="flex h-[42px] w-[42px] shrink-0 items-center justify-center rounded-xl bg-sky-400 text-slate-950 hover:bg-sky-300 cursor-pointer"
        >
          <Send className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
};
