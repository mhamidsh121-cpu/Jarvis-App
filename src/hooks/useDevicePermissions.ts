import {useCallback, useEffect, useRef, useState} from 'react';

export type DevicePermState =
  | 'granted'
  | 'prompt'
  | 'denied'
  | 'unsupported'
  | 'unknown';

export function useDevicePermissions() {
  const [micState, setMicState] = useState<DevicePermState>('unknown');
  const [cameraState, setCameraState] = useState<DevicePermState>('unknown');
  const [lastError, setLastError] = useState<string | null>(null);
  const [isRequesting, setIsRequesting] = useState<'mic' | 'camera' | null>(null);

  // Built-in live microphone test state
  const [isTestingMic, setIsTestingMic] = useState(false);
  const [testLevel, setTestLevel] = useState(0);
  const [micVerified, setMicVerified] = useState(false);

  const testStreamRef = useRef<MediaStream | null>(null);
  const testCtxRef = useRef<AudioContext | null>(null);
  const testRafRef = useRef<number | null>(null);
  const testTimeoutRef = useRef<number | null>(null);

  const stopMicTest = useCallback(() => {
    if (testTimeoutRef.current !== null) {
      window.clearTimeout(testTimeoutRef.current);
      testTimeoutRef.current = null;
    }
    if (testRafRef.current !== null) {
      cancelAnimationFrame(testRafRef.current);
      testRafRef.current = null;
    }
    if (testCtxRef.current) {
      testCtxRef.current.close().catch(() => {});
      testCtxRef.current = null;
    }
    if (testStreamRef.current) {
      testStreamRef.current.getTracks().forEach((t) => t.stop());
      testStreamRef.current = null;
    }
    setIsTestingMic(false);
    setTestLevel(0);
  }, []);

  const recheckPermissions = useCallback(async () => {
    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      !navigator.mediaDevices.getUserMedia
    ) {
      setMicState('unsupported');
      setCameraState('unsupported');
      return;
    }

    if (navigator.permissions && navigator.permissions.query) {
      try {
        const micStatus = await navigator.permissions.query({
          name: 'microphone' as PermissionName,
        });
        setMicState(micStatus.state);
        micStatus.onchange = () => setMicState(micStatus.state);
      } catch {
        setMicState((prev) => (prev === 'unknown' ? 'prompt' : prev));
      }

      try {
        const camStatus = await navigator.permissions.query({
          name: 'camera' as PermissionName,
        });
        setCameraState(camStatus.state);
        camStatus.onchange = () => setCameraState(camStatus.state);
      } catch {
        setCameraState((prev) => (prev === 'unknown' ? 'prompt' : prev));
      }
    } else {
      setMicState((prev) => (prev === 'unknown' ? 'prompt' : prev));
      setCameraState((prev) => (prev === 'unknown' ? 'prompt' : prev));
    }
  }, []);

  useEffect(() => {
    recheckPermissions();
    const onVis = () => {
      if (document.visibilityState === 'visible') {
        recheckPermissions();
      }
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      document.removeEventListener('visibilitychange', onVis);
      stopMicTest();
    };
  }, [recheckPermissions, stopMicTest]);

  const requestMicPermission = useCallback(async (): Promise<boolean> => {
    setLastError(null);
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setMicState('unsupported');
      setLastError(
        'Is browser mein microphone support nahi hai. Chrome ya Safari mein open karein.'
      );
      return false;
    }

    setIsRequesting('mic');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: true,
        video: false,
      });
      stream.getTracks().forEach((t) => t.stop());
      setMicState('granted');
      setMicVerified(true);
      setLastError(null);
      return true;
    } catch (err: unknown) {
      const domName = err instanceof DOMException ? err.name : '';
      if (domName === 'NotAllowedError' || domName === 'PermissionDeniedError') {
        setMicState('denied');
        setLastError(
          'Microphone permission blocked hai. Neeche diye gaye phone settings steps follow karein.'
        );
      } else if (domName === 'NotFoundError') {
        setLastError('Is phone par koi microphone hardware nahi mila.');
      } else {
        setLastError(
          'Mic access fail hua. Agar app iframe mein khula hai to "Open in Full Chrome Tab" use karein.'
        );
      }
      return false;
    } finally {
      setIsRequesting(null);
      recheckPermissions();
    }
  }, [recheckPermissions]);

  const requestCameraPermission = useCallback(async (): Promise<boolean> => {
    setLastError(null);
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setCameraState('unsupported');
      return false;
    }

    setIsRequesting('camera');
    try {
      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: {facingMode: 'environment'},
          audio: false,
        });
      } catch {
        stream = await navigator.mediaDevices.getUserMedia({
          video: true,
          audio: false,
        });
      }
      stream.getTracks().forEach((t) => t.stop());
      setCameraState('granted');
      setLastError(null);
      return true;
    } catch (err: unknown) {
      const domName = err instanceof DOMException ? err.name : '';
      if (domName === 'NotAllowedError' || domName === 'PermissionDeniedError') {
        setCameraState('denied');
        setLastError(
          'Camera/Torch permission blocked hai. Phone browser settings se Camera Allow karein.'
        );
      } else {
        setLastError('Camera access fail hua.');
      }
      return false;
    } finally {
      setIsRequesting(null);
      recheckPermissions();
    }
  }, [recheckPermissions]);

  const startMicTest = useCallback(async () => {
    if (isTestingMic) {
      stopMicTest();
      return;
    }
    setLastError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: true,
        video: false,
      });
      setMicState('granted');
      setMicVerified(true);
      testStreamRef.current = stream;
      setIsTestingMic(true);

      const AudioCtx =
        window.AudioContext ||
        (window as unknown as {webkitAudioContext?: typeof AudioContext})
          .webkitAudioContext;
      if (AudioCtx) {
        const ctx = new AudioCtx();
        if (ctx.state === 'suspended') await ctx.resume().catch(() => {});
        const source = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 256;
        source.connect(analyser);
        testCtxRef.current = ctx;

        const buf = new Uint8Array(analyser.fftSize);
        const loop = () => {
          if (!testStreamRef.current) return;
          analyser.getByteTimeDomainData(buf);
          let sumSq = 0;
          for (let i = 0; i < buf.length; i++) {
            const v = (buf[i] - 128) / 128;
            sumSq += v * v;
          }
          const rms = Math.sqrt(sumSq / buf.length);
          setTestLevel(Math.min(100, Math.round(rms * 580)));
          testRafRef.current = requestAnimationFrame(loop);
        };
        testRafRef.current = requestAnimationFrame(loop);
      }

      testTimeoutRef.current = window.setTimeout(() => {
        stopMicTest();
      }, 6000);
    } catch (err: unknown) {
      const domName = err instanceof DOMException ? err.name : '';
      if (domName === 'NotAllowedError' || domName === 'PermissionDeniedError') {
        setMicState('denied');
        setLastError(
          'Phone ne mic block kiya hua hai. Neeche steps dekh kar Microphone Allow karein.'
        );
      } else {
        setLastError('Mic test shuru nahi ho saka.');
      }
      stopMicTest();
    }
  }, [isTestingMic, stopMicTest]);

  return {
    micState,
    cameraState,
    micVerified,
    isRequesting,
    isTestingMic,
    testLevel,
    lastError,
    requestMicPermission,
    requestCameraPermission,
    recheckPermissions,
    startMicTest,
    stopMicTest,
  };
}
