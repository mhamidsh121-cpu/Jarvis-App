import React, {useEffect, useRef, useState} from 'react';
import {
  CheckCircle2,
  Fingerprint,
  Lock,
  Mic,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Unlock,
} from 'lucide-react';
import {LanguageMode} from '../types';
import {
  buildOwnerVoiceProfile,
  OwnerVoiceProfile,
  SpeakerVoiceSignature,
  verifySpeakerVoice,
  VoiceLockStrictness,
} from '../utils/voiceBiometrics';
import {recordOwnerVoiceSample} from '../services/voiceprintCapture';

interface OwnerVoiceLockCardProps {
  language: LanguageMode;
  ownerName: string;
  wakeWord: string;
  enabled: boolean;
  strictness: VoiceLockStrictness;
  profile: OwnerVoiceProfile | null;
  lastVoiceVerify?: {
    status: 'idle' | 'verified' | 'rejected';
    score: number;
    at: number;
  };
  onToggleEnabled: (next: boolean) => void;
  onChangeStrictness: (next: VoiceLockStrictness) => void;
  onSaveProfile: (profile: OwnerVoiceProfile) => void;
  onDeleteProfile: () => void;
  onBeforeRecord?: () => void;
  onAfterRecord?: () => void;
}

function getEnrollmentPhrases(lang: LanguageMode, wakeWord: string): string[] {
  const wake = wakeWord.trim() || 'Jarvis';
  if (lang === 'english') {
    return [
      `${wake}, what is the weather today?`,
      `${wake}, remember my voice only.`,
      `${wake}, tell me the time and battery.`,
    ];
  }
  if (lang === 'urdu') {
    return [
      `جاروس، آج کا موسم کیسا ہے؟`,
      `جاروس، صرف میری آواز پہچانو۔`,
      `جاروس، ابھی کتنا وقت ہوا ہے؟`,
    ];
  }
  if (lang === 'hindi') {
    return [
      `जार्विस, आज का मौसम कैसा है?`,
      `जार्विस, सिर्फ़ मेरी आवाज़ पहचानो।`,
      `जार्विस, अभी कितना समय हुआ है?`,
    ];
  }
  if (lang === 'punjabi') {
    return [
      `${wake}, ajj da mausam kaisa ae?`,
      `${wake}, sirf meri awaaz pehchaan.`,
      `${wake}, wakt te battery kinni ae?`,
    ];
  }
  return [
    `${wake}, aaj ka mausam kaisa hai?`,
    `${wake}, sirf meri awaz yaad rakhna.`,
    `${wake}, abhi time aur battery batao.`,
  ];
}

export const OwnerVoiceLockCard: React.FC<OwnerVoiceLockCardProps> = ({
  language,
  ownerName,
  wakeWord,
  enabled,
  strictness,
  profile,
  lastVoiceVerify,
  onToggleEnabled,
  onChangeStrictness,
  onSaveProfile,
  onDeleteProfile,
  onBeforeRecord,
  onAfterRecord,
}) => {
  const phrases = getEnrollmentPhrases(language, wakeWord);

  const [isEnrolling, setIsEnrolling] = useState(false);
  const [samples, setSamples] = useState<SpeakerVoiceSignature[]>([]);
  const [isRecordingNow, setIsRecordingNow] = useState(false);
  const [liveLevel, setLiveLevel] = useState(0);
  const [progressPct, setProgressPct] = useState(0);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [testResult, setTestResult] = useState<{
    matched: boolean;
    score: number;
    threshold: number;
  } | null>(null);

  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  const startEnrollmentWizard = () => {
    setSamples([]);
    setStatusError(null);
    setTestResult(null);
    setIsEnrolling(true);
  };

  const cancelEnrollment = () => {
    abortRef.current?.abort();
    setIsRecordingNow(false);
    setIsEnrolling(false);
    setSamples([]);
    setLiveLevel(0);
    setProgressPct(0);
    setStatusError(null);
    onAfterRecord?.();
  };

  const handleRecordEnrollmentStep = async () => {
    if (isRecordingNow) return;
    setStatusError(null);
    setIsRecordingNow(true);
    setProgressPct(0);
    setLiveLevel(0);
    onBeforeRecord?.();

    const controller = new AbortController();
    abortRef.current = controller;

    const result = await recordOwnerVoiceSample({
      durationMs: 2800,
      onLevel: setLiveLevel,
      onProgress: setProgressPct,
      signal: controller.signal,
    });

    setIsRecordingNow(false);
    setLiveLevel(0);
    setProgressPct(0);

    if (!result.ok || !result.signature) {
      setStatusError(
        result.error || 'Voice sample capture nahi ho saka. Dobara try karein.'
      );
      onAfterRecord?.();
      return;
    }

    const nextSamples = [...samples, result.signature];
    setSamples(nextSamples);

    if (nextSamples.length >= phrases.length) {
      const built = buildOwnerVoiceProfile(nextSamples, ownerName || 'Owner');
      if (built) {
        onSaveProfile(built);
        onToggleEnabled(true);
        setIsEnrolling(false);
        setSamples([]);
        setStatusError(null);
      } else {
        setStatusError(
          'Voiceprint build nahi ho saka — thora clear awaz mein dobara record karein.'
        );
      }
      onAfterRecord?.();
    }
  };

  const handleTestVoice = async () => {
    if (!profile || isRecordingNow) return;
    setStatusError(null);
    setTestResult(null);
    setIsRecordingNow(true);
    setProgressPct(0);
    setLiveLevel(0);
    onBeforeRecord?.();

    const controller = new AbortController();
    abortRef.current = controller;

    const result = await recordOwnerVoiceSample({
      durationMs: 2600,
      onLevel: setLiveLevel,
      onProgress: setProgressPct,
      signal: controller.signal,
    });

    setIsRecordingNow(false);
    setLiveLevel(0);
    setProgressPct(0);
    onAfterRecord?.();

    if (!result.ok || !result.signature) {
      setStatusError(
        result.error || 'Awaz saaf nahi aayi — dobara test karein.'
      );
      return;
    }

    const verify = verifySpeakerVoice(result.signature, profile, strictness);
    setTestResult({
      matched: verify.matched,
      score: verify.score,
      threshold: verify.threshold,
    });
  };

  const currentStepIdx = Math.min(samples.length, phrases.length - 1);

  return (
    <div
      data-testid="owner-voice-lock-card"
      className="rounded-3xl border border-[#0284C7]/25 dark:border-[#00D8FF]/25 bg-white/95 dark:bg-[#09182D] p-5 space-y-4"
    >
      {/* Header Row */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div
            className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl ${
              enabled && profile
                ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                : 'bg-[#E0F2FE] dark:bg-[#00D8FF]/15 text-[#0284C7] dark:text-[#00D8FF]'
            }`}
          >
            <Fingerprint className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <h3 className="text-sm font-semibold text-[#0F172A] dark:text-[#E8F7FF]">
              Owner Voice Lock (Only My Voice)
            </h3>
            <p className="text-xs text-[#475569] dark:text-[#7FAAC4]">
              {profile
                ? enabled
                  ? `Locked to ${profile.ownerName} — sirf owner ki awaz se active hoga`
                  : `Voiceprint saved (${profile.ownerName}) — lock abhi OFF hai`
                : 'Apni awaz register karein taake sirf aapka command hi Jarvis mane'}
            </p>
          </div>
        </div>

        {profile && !isEnrolling && (
          <button
            type="button"
            data-testid="owner-voice-lock-toggle"
            aria-pressed={enabled}
            onClick={() => onToggleEnabled(!enabled)}
            className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-full px-3.5 text-xs font-semibold transition-colors cursor-pointer ${
              enabled
                ? 'bg-emerald-600 dark:bg-emerald-500 text-white dark:text-[#041812]'
                : 'border border-zinc-300 dark:border-zinc-700 bg-zinc-100 dark:bg-[#0D1E35] text-zinc-700 dark:text-zinc-300'
            }`}
          >
            {enabled ? (
              <>
                <Lock className="h-3.5 w-3.5" />
                <span>Lock ON</span>
              </>
            ) : (
              <>
                <Unlock className="h-3.5 w-3.5" />
                <span>Lock OFF</span>
              </>
            )}
          </button>
        )}
      </div>

      {/* Guided 3-Sample Enrollment Wizard */}
      {isEnrolling ? (
        <div
          data-testid="owner-enrollment-wizard"
          className="rounded-2xl border border-[#0284C7]/25 dark:border-[#00D8FF]/25 bg-[#F0F9FF]/70 dark:bg-[#061224] p-4 space-y-4"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="font-mono text-xs font-semibold text-[#0369A1] dark:text-[#7CEEFF]">
              STEP {currentStepIdx + 1} OF {phrases.length}
            </span>
            <div className="flex items-center gap-1.5">
              {phrases.map((_, idx) => (
                <span
                  key={idx}
                  className={`h-2 w-7 rounded-full transition-colors ${
                    idx < samples.length
                      ? 'bg-emerald-500'
                      : idx === currentStepIdx
                        ? 'bg-[#0284C7] dark:bg-[#00D8FF]'
                        : 'bg-zinc-300 dark:bg-zinc-700'
                  }`}
                />
              ))}
            </div>
          </div>

          <div className="space-y-1">
            <p className="text-[11px] font-medium uppercase tracking-wider text-[#475569] dark:text-[#7FAAC4]">
              Mic dabayein aur apni normal awaz mein bolein:
            </p>
            <p className="text-base font-semibold text-[#0F172A] dark:text-[#E8F7FF]">
              &ldquo;{phrases[currentStepIdx]}&rdquo;
            </p>
          </div>

          {/* Live Voice Meter & Recording Progress */}
          {isRecordingNow && (
            <div className="space-y-2">
              <div className="flex items-center justify-between text-[11px] font-mono text-[#0284C7] dark:text-[#7CEEFF]">
                <span>Recording owner voiceprint...</span>
                <span>{progressPct}%</span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-zinc-200 dark:bg-zinc-800">
                <div
                  className="h-full rounded-full bg-[#0284C7] dark:bg-[#00D8FF] transition-all duration-100"
                  style={{width: `${Math.max(8, liveLevel)}%`}}
                />
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              data-testid="owner-record-sample-btn"
              disabled={isRecordingNow}
              onClick={handleRecordEnrollmentStep}
              className="inline-flex min-h-[42px] flex-1 items-center justify-center gap-2 rounded-full bg-[#0284C7] dark:bg-[#00D8FF] px-4 text-xs font-semibold text-white dark:text-[#031320] hover:opacity-90 disabled:opacity-60 transition-opacity cursor-pointer"
            >
              <Mic className="h-4 w-4" />
              <span>
                {isRecordingNow
                  ? 'Listening... Bolte Rahein'
                  : `Record Sample ${currentStepIdx + 1}/${phrases.length}`}
              </span>
            </button>
            <button
              type="button"
              onClick={cancelEnrollment}
              className="min-h-[42px] rounded-full border border-zinc-300 dark:border-zinc-700 px-4 text-xs font-medium text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
            >
              Cancel
            </button>
          </div>
        </div>
      ) : !profile ? (
        /* Not Enrolled State */
        <div className="rounded-2xl border border-dashed border-[#0284C7]/35 dark:border-[#00D8FF]/30 bg-[#F0F9FF]/50 dark:bg-[#061224]/70 p-4 space-y-3">
          <p className="text-xs leading-relaxed text-[#334155] dark:text-[#B9D6EC]">
            3 chhote voice samples record karein (10 seconds total). Us ke baad Jarvis{' '}
            <strong>sirf aapki awaz</strong> par active hoga aur kisi doosre shakhs ka wake word ya command ignore kar dega.
          </p>
          <button
            type="button"
            data-testid="start-owner-enrollment-btn"
            onClick={startEnrollmentWizard}
            className="inline-flex min-h-[42px] items-center gap-2 rounded-full bg-[#0284C7] dark:bg-[#00D8FF] px-5 text-xs font-semibold text-white dark:text-[#031320] hover:opacity-90 transition-opacity cursor-pointer"
          >
            <Fingerprint className="h-4 w-4" />
            <span>Register Owner Voice (3 Samples)</span>
          </button>
        </div>
      ) : (
        /* Enrolled Profile Controls */
        <div className="space-y-4">
          {/* Enrolled Info Strip */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-black/[0.06] dark:border-white/[0.08] bg-black/[0.02] dark:bg-[#051020] px-3.5 py-2.5 text-xs">
            <div className="flex items-center gap-2 min-w-0">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-500" />
              <span className="font-medium text-[#0F172A] dark:text-[#E8F7FF] truncate">
                Owner: {profile.ownerName}
              </span>
              <span className="font-mono text-[11px] text-[#475569] dark:text-[#7FAAC4]">
                · {profile.sampleCount} samples
                {profile.meanPitchHz > 0
                  ? ` · ${Math.round(profile.meanPitchHz)} Hz`
                  : ''}
              </span>
            </div>
            {lastVoiceVerify && lastVoiceVerify.status !== 'idle' && (
              <span
                className={`font-mono text-[11px] font-semibold ${
                  lastVoiceVerify.status === 'verified'
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-red-600 dark:text-red-400'
                }`}
              >
                {lastVoiceVerify.status === 'verified'
                  ? `Last: Owner (${lastVoiceVerify.score}%)`
                  : `Last: Blocked (${lastVoiceVerify.score}%)`}
              </span>
            )}
          </div>

          {/* Strictness Selector */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-[#0F172A] dark:text-[#E8F7FF]">
                Voice Match Strictness
              </span>
              <span className="text-[11px] text-[#475569] dark:text-[#7FAAC4]">
                {strictness === 'strict'
                  ? 'Maximum Security (85%+ Recommended)'
                  : strictness === 'relaxed'
                    ? 'Noisy Room Friendly (72%+)'
                    : 'Balanced Security (79%+)'}
              </span>
            </div>
            <div
              role="group"
              aria-label="Owner voice lock strictness"
              data-testid="voice-lock-strictness-group"
              className="grid grid-cols-3 gap-1 rounded-full border border-[#0284C7]/15 dark:border-[#00D8FF]/15 bg-black/[0.04] dark:bg-[#040B16] p-1"
            >
              {(
                [
                  {id: 'relaxed', label: 'Relaxed'},
                  {id: 'balanced', label: 'Balanced'},
                  {id: 'strict', label: 'Strict'},
                ] as Array<{id: VoiceLockStrictness; label: string}>
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  data-testid={`voice-lock-strictness-${opt.id}`}
                  onClick={() => onChangeStrictness(opt.id)}
                  className={`min-h-[34px] rounded-full px-2 text-xs font-medium transition-colors cursor-pointer ${
                    strictness === opt.id
                      ? 'bg-[#0284C7] dark:bg-[#00D8FF] text-white dark:text-[#031320] font-semibold'
                      : 'text-[#475569] dark:text-[#7FAAC4] hover:text-[#0F172A] dark:hover:text-[#E8F7FF]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {/* Live Recording Bar During Test */}
          {isRecordingNow && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-[11px] font-mono text-[#0284C7] dark:text-[#7CEEFF]">
                <span>Testing speaker voice...</span>
                <span>{progressPct}%</span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-zinc-200 dark:bg-zinc-800">
                <div
                  className="h-full rounded-full bg-[#0284C7] dark:bg-[#00D8FF] transition-all duration-100"
                  style={{width: `${Math.max(8, liveLevel)}%`}}
                />
              </div>
            </div>
          )}

          {/* Live Test Result */}
          {testResult && (
            <div
              data-testid="owner-voice-test-result"
              className={`flex items-center gap-2 rounded-2xl border px-3.5 py-2.5 text-xs font-medium ${
                testResult.matched
                  ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                  : 'border-red-500/35 bg-red-500/10 text-red-700 dark:text-red-300'
              }`}
            >
              {testResult.matched ? (
                <ShieldCheck className="h-4 w-4 shrink-0" />
              ) : (
                <ShieldAlert className="h-4 w-4 shrink-0" />
              )}
              <span>
                {testResult.matched
                  ? `Owner Verified (${testResult.score}% match — threshold ${testResult.threshold}%)`
                  : `Unknown Voice Blocked (${testResult.score}% match — needs ${testResult.threshold}%+)`}
              </span>
            </div>
          )}

          {/* Action Buttons */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              data-testid="owner-voice-test-btn"
              disabled={isRecordingNow}
              onClick={handleTestVoice}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-full bg-[#0284C7] dark:bg-[#00D8FF] px-4 text-xs font-semibold text-white dark:text-[#031320] hover:opacity-90 disabled:opacity-60 cursor-pointer"
            >
              <Mic className="h-3.5 w-3.5" />
              <span>{isRecordingNow ? 'Listening...' : 'Test Voice Match'}</span>
            </button>

            <button
              type="button"
              data-testid="owner-voice-reenroll-btn"
              disabled={isRecordingNow}
              onClick={startEnrollmentWizard}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-full border border-[#0284C7]/25 dark:border-[#00D8FF]/25 bg-[#0284C7]/10 dark:bg-[#00D8FF]/10 px-3.5 text-xs font-medium text-[#0369A1] dark:text-[#7CEEFF] hover:opacity-90 disabled:opacity-50 cursor-pointer"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>Re-Enroll</span>
            </button>

            <button
              type="button"
              data-testid="owner-voice-delete-btn"
              disabled={isRecordingNow}
              onClick={() => {
                setTestResult(null);
                setStatusError(null);
                onDeleteProfile();
              }}
              aria-label="Delete owner voiceprint"
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-full border border-red-500/25 px-3.5 text-xs font-medium text-red-600 dark:text-red-400 hover:bg-red-500/10 disabled:opacity-50 cursor-pointer"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>Delete</span>
            </button>
          </div>
        </div>
      )}

      {statusError && (
        <p
          role="alert"
          className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-300"
        >
          {statusError}
        </p>
      )}
    </div>
  );
};
