import React, {useMemo, useState} from 'react';
import {
  ArrowLeft,
  Box,
  Car,
  ChevronRight,
  FileText,
  Leaf,
  Loader2,
  MessageSquare,
  Package,
  PawPrint,
  RefreshCw,
  ScanSearch,
  Smartphone,
  Square,
  User,
  Utensils,
  Volume2,
} from 'lucide-react';
import {
  DetectedCameraObject,
  DetectedObjectCategory,
  getVisionCategoryLabel,
  normalizeVisionCategory,
  ObjectIntelligenceDetail,
  VisionExplainLanguage,
} from '../utils/visionHudEngine';

interface VisionDetectionPanelProps {
  objects: DetectedCameraObject[];
  sceneSummary: string;
  isScanning: boolean;
  liveLabelsEnabled: boolean;
  statusNote: string | null;
  selectedObject: DetectedCameraObject | null;
  detail: ObjectIntelligenceDetail | null;
  isExplaining: boolean;
  explainError: string | null;
  explainLanguage: VisionExplainLanguage;
  isSpeaking: boolean;
  hasFrameAvailable: boolean;
  onSelectObject: (obj: DetectedCameraObject) => void;
  onClearSelection: () => void;
  onChangeExplainLanguage: (lang: VisionExplainLanguage) => void;
  onRetryExplain: () => void;
  onSpeakExplanation: (detail: ObjectIntelligenceDetail, lang: VisionExplainLanguage) => void;
  onStopSpeaking: () => void;
  onAskInChat: (obj: DetectedCameraObject, detail: ObjectIntelligenceDetail | null) => void;
  onScanNow: () => void;
}

function CategoryIcon({
  category,
  className = 'h-4 w-4',
}: {
  category?: DetectedObjectCategory | string;
  className?: string;
}) {
  const norm = normalizeVisionCategory(category);
  switch (norm) {
    case 'person':
      return <User className={className} />;
    case 'animal':
      return <PawPrint className={className} />;
    case 'vehicle':
      return <Car className={className} />;
    case 'device':
      return <Smartphone className={className} />;
    case 'food':
      return <Utensils className={className} />;
    case 'document':
      return <FileText className={className} />;
    case 'nature':
      return <Leaf className={className} />;
    case 'item':
      return <Package className={className} />;
    default:
      return <Box className={className} />;
  }
}

const LANG_OPTIONS: Array<{id: VisionExplainLanguage; label: string}> = [
  {id: 'english', label: 'English'},
  {id: 'urdu', label: 'اردو Urdu'},
  {id: 'roman-urdu', label: 'Roman Urdu'},
];

export const VisionDetectionPanel: React.FC<VisionDetectionPanelProps> = ({
  objects,
  sceneSummary,
  isScanning,
  liveLabelsEnabled,
  statusNote,
  selectedObject,
  detail,
  isExplaining,
  explainError,
  explainLanguage,
  isSpeaking,
  hasFrameAvailable,
  onSelectObject,
  onClearSelection,
  onChangeExplainLanguage,
  onRetryExplain,
  onSpeakExplanation,
  onStopSpeaking,
  onAskInChat,
  onScanNow,
}) => {
  const [categoryFilter, setCategoryFilter] = useState<'all' | DetectedObjectCategory>('all');

  const availableCategories = useMemo(() => {
    const set = new Set<DetectedObjectCategory>();
    for (const obj of objects) {
      set.add(normalizeVisionCategory(obj.category));
    }
    return Array.from(set);
  }, [objects]);

  const effectiveFilter =
    categoryFilter === 'all' || availableCategories.includes(categoryFilter)
      ? categoryFilter
      : 'all';

  const filteredObjects = useMemo(() => {
    if (effectiveFilter === 'all') return objects;
    return objects.filter((o) => normalizeVisionCategory(o.category) === effectiveFilter);
  }, [objects, effectiveFilter]);

  const isUrduRtl = explainLanguage === 'urdu';

  const sectionLabels =
    explainLanguage === 'urdu'
      ? {
          whatItIs: 'یہ کیا ہے',
          purpose: 'مقصد اور استعمال',
          keyFeatures: 'اہم خصوصیات',
          relevantInfo: 'اہم معلومات',
          speakBtn: 'اردو میں سنیں',
          stopBtn: 'آواز بند کریں',
          askChat: 'جاروس سے مزید پوچھیں',
        }
      : explainLanguage === 'roman-urdu'
        ? {
            whatItIs: 'Yeh Kya Hai',
            purpose: 'Maqsad aur Istemal',
            keyFeatures: 'Ahem Khoobiyan',
            relevantInfo: 'Zaroori Maloomat',
            speakBtn: 'Urdu mein Sunein',
            stopBtn: 'Awaz Band Karein',
            askChat: 'Ask Follow-up in Chat',
          }
        : {
            whatItIs: 'What It Is',
            purpose: 'Purpose & Use',
            keyFeatures: 'Key Features',
            relevantInfo: 'Relevant Information',
            speakBtn: 'Explain by Voice',
            stopBtn: 'Stop Voice',
            askChat: 'Ask Follow-up in Chat',
          };

  return (
    <aside
      aria-label="Detected Objects and Intelligence Panel"
      data-testid="vision-detection-panel"
      className="flex flex-col min-h-0 bg-[#060E1F] text-slate-100 border-t lg:border-t-0 lg:border-l border-sky-500/20"
    >
      {/* Panel Header */}
      <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-sky-500/15 shrink-0">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h2 className="font-display text-sm font-semibold tracking-wide text-sky-50 truncate">
              {selectedObject ? 'Object Intelligence' : 'Detected Objects'}
            </h2>
            {!selectedObject && objects.length > 0 && (
              <span className="font-mono text-xs tabular-nums text-sky-300/90">
                {objects.length}
              </span>
            )}
          </div>
          <p className="text-xs text-slate-400 truncate mt-0.5">
            {selectedObject
              ? 'Switch Urdu / English or listen by voice'
              : statusNote ||
                (isScanning
                  ? 'Updating live detections automatically...'
                  : objects.length > 0
                    ? 'Tap any detected name for instant intelligence'
                    : liveLabelsEnabled
                      ? 'Point camera at any object, person, animal, or vehicle'
                      : 'Auto-detection paused — tap Scan to detect')}
          </p>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {selectedObject ? (
            <button
              type="button"
              data-testid="vision-back-to-list-btn"
              onClick={onClearSelection}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-sky-500/25 bg-sky-500/10 px-2.5 text-xs font-medium text-sky-100 hover:bg-sky-500/20 transition-colors cursor-pointer whitespace-nowrap"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>All ({objects.length})</span>
            </button>
          ) : (
            hasFrameAvailable && (
              <button
                type="button"
                data-testid="vision-panel-scan-btn"
                disabled={isScanning}
                onClick={onScanNow}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-sky-500/25 bg-sky-500/10 px-2.5 text-xs font-medium text-sky-100 hover:bg-sky-500/20 disabled:opacity-50 transition-colors cursor-pointer whitespace-nowrap"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${isScanning ? 'animate-spin text-cyan-300' : ''}`}
                />
                <span>{isScanning ? 'Scanning' : 'Refresh'}</span>
              </button>
            )
          )}
        </div>
      </div>

      {/* Scrollable Body */}
      <div className="flex-1 overflow-y-auto px-4 py-3 space-y-3">
        {/* Selected Object Intelligence View */}
        {selectedObject ? (
          <div
            data-testid="vision-object-intelligence-card"
            className="space-y-4"
          >
            {/* Object Title & Metadata */}
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-3 min-w-0">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-cyan-500/15 text-cyan-300 border border-cyan-400/30">
                  <CategoryIcon category={detail?.category ?? selectedObject.category} className="h-5 w-5" />
                </div>
                <div className="min-w-0">
                  <h3 className="font-display text-base font-semibold text-white leading-snug">
                    {detail?.name || selectedObject.name}
                  </h3>
                  {(detail?.localizedName || selectedObject.localName) && (
                    <p
                      dir="auto"
                      className="text-sm text-cyan-200/90 mt-0.5 text-left"
                    >
                      {detail?.localizedName || selectedObject.localName}
                    </p>
                  )}
                  <div className="flex items-center gap-2 text-xs text-slate-400 mt-1">
                    <span>
                      {getVisionCategoryLabel(
                        detail?.category ?? selectedObject.category,
                        explainLanguage
                      )}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums text-cyan-300/90">
                      {Math.round(selectedObject.confidence * 100)}% match
                    </span>
                  </div>
                </div>
              </div>
            </div>

            {/* Language Segmented Selector (English / Urdu / Roman Urdu) */}
            <div
              role="group"
              aria-label="Explanation language"
              className="grid grid-cols-3 gap-1 rounded-xl bg-[#0B172E] p-1 border border-sky-500/15"
            >
              {LANG_OPTIONS.map((opt) => {
                const active = explainLanguage === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    data-testid={`vision-lang-${opt.id}`}
                    aria-pressed={active}
                    onClick={() => onChangeExplainLanguage(opt.id)}
                    className={`min-h-[38px] rounded-lg px-2 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                      active
                        ? 'bg-sky-400 text-slate-950 font-semibold'
                        : 'text-slate-300 hover:text-white hover:bg-white/5'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>

            {/* Primary Action: Voice Explanation in Selected Language */}
            <div className="flex items-center gap-2">
              {isSpeaking ? (
                <button
                  type="button"
                  data-testid="vision-stop-voice-btn"
                  onClick={onStopSpeaking}
                  className="flex-1 inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-amber-400 px-4 text-xs font-semibold text-slate-950 hover:bg-amber-300 transition-colors cursor-pointer"
                >
                  <Square className="h-3.5 w-3.5 fill-current" />
                  <span>{sectionLabels.stopBtn}</span>
                </button>
              ) : (
                <button
                  type="button"
                  data-testid="vision-speak-explanation-btn"
                  disabled={isExplaining || !detail}
                  onClick={() => {
                    if (detail) {
                      onSpeakExplanation(detail, explainLanguage);
                    }
                  }}
                  className="flex-1 inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-cyan-400 px-4 text-xs font-semibold text-slate-950 hover:bg-cyan-300 disabled:opacity-45 transition-colors cursor-pointer"
                >
                  <Volume2 className="h-4 w-4" />
                  <span>{sectionLabels.speakBtn}</span>
                </button>
              )}

              <button
                type="button"
                data-testid="vision-ask-chat-btn"
                onClick={() => onAskInChat(selectedObject, detail)}
                aria-label={sectionLabels.askChat}
                title={sectionLabels.askChat}
                className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-sky-500/30 bg-sky-500/10 px-3 text-xs font-medium text-sky-100 hover:bg-sky-500/20 transition-colors cursor-pointer shrink-0"
              >
                <MessageSquare className="h-4 w-4" />
                <span className="hidden sm:inline">Chat</span>
              </button>
            </div>

            {/* Loading / Error / Structured Intelligence Body */}
            {isExplaining ? (
              <div
                data-testid="vision-explain-loading"
                className="space-y-3 py-2"
              >
                <div className="flex items-center gap-2 text-xs text-cyan-200">
                  <Loader2 className="h-4 w-4 animate-spin text-cyan-300" />
                  <span>
                    {explainLanguage === 'urdu'
                      ? 'جاروس اس شے کا تجزیہ کر رہا ہے...'
                      : explainLanguage === 'roman-urdu'
                        ? 'Jarvis is cheez ki mukammal maloomat nikal raha hai...'
                        : `Analyzing ${selectedObject.name} with Jarvis Vision...`}
                  </span>
                </div>
                <div className="space-y-2.5">
                  <div className="h-3.5 w-3/4 rounded bg-sky-500/15 animate-pulse" />
                  <div className="h-3 w-full rounded bg-sky-500/10 animate-pulse" />
                  <div className="h-3 w-5/6 rounded bg-sky-500/10 animate-pulse" />
                  <div className="h-3 w-2/3 rounded bg-sky-500/10 animate-pulse" />
                </div>
              </div>
            ) : explainError ? (
              <div
                data-testid="vision-explain-error"
                className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3.5 space-y-2.5"
              >
                <p className="text-xs text-rose-100 leading-relaxed">{explainError}</p>
                <button
                  type="button"
                  onClick={onRetryExplain}
                  className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-rose-400/40 bg-rose-500/20 px-3 text-xs font-semibold text-rose-100 hover:bg-rose-500/30 cursor-pointer"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  <span>Retry Analysis</span>
                </button>
              </div>
            ) : detail ? (
              <div
                dir={isUrduRtl ? 'rtl' : 'ltr'}
                data-testid="vision-explain-content"
                className="divide-y divide-sky-500/15"
              >
                <section className="pb-3.5">
                  <h4 className="text-xs font-semibold text-cyan-300 tracking-wide mb-1">
                    {sectionLabels.whatItIs}
                  </h4>
                  <p className="text-sm text-slate-100 leading-relaxed">
                    {detail.whatItIs}
                  </p>
                </section>

                <section className="py-3.5">
                  <h4 className="text-xs font-semibold text-cyan-300 tracking-wide mb-1">
                    {sectionLabels.purpose}
                  </h4>
                  <p className="text-sm text-slate-200 leading-relaxed">
                    {detail.purpose}
                  </p>
                </section>

                {detail.keyFeatures.length > 0 && (
                  <section className="py-3.5">
                    <h4 className="text-xs font-semibold text-cyan-300 tracking-wide mb-1.5">
                      {sectionLabels.keyFeatures}
                    </h4>
                    <ul className="space-y-1.5 text-sm text-slate-200">
                      {detail.keyFeatures.map((feat, idx) => (
                        <li
                          key={`${idx}-${feat.slice(0, 16)}`}
                          className="flex items-start gap-2 leading-snug"
                        >
                          <span
                            aria-hidden="true"
                            className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-cyan-400"
                          />
                          <span>{feat}</span>
                        </li>
                      ))}
                    </ul>
                  </section>
                )}

                <section className="pt-3.5">
                  <h4 className="text-xs font-semibold text-cyan-300 tracking-wide mb-1">
                    {sectionLabels.relevantInfo}
                  </h4>
                  <p className="text-sm text-slate-300 leading-relaxed">
                    {detail.relevantInfo}
                  </p>
                </section>
              </div>
            ) : null}

            {/* Quick Switcher for Other Detected Objects */}
            {objects.length > 1 && (
              <div className="pt-3 border-t border-sky-500/15 space-y-2">
                <p className="text-xs font-medium text-slate-400">
                  Other Detected in View
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {objects
                    .filter((o) => o.id !== selectedObject.id)
                    .map((other) => (
                      <button
                        key={other.id}
                        type="button"
                        onClick={() => onSelectObject(other)}
                        className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-sky-500/20 bg-[#0B172E] px-2.5 text-xs font-medium text-sky-100 hover:border-cyan-400/50 hover:bg-sky-500/15 transition-colors cursor-pointer"
                      >
                        <CategoryIcon category={other.category} className="h-3.5 w-3.5 text-cyan-300" />
                        <span>{other.name}</span>
                      </button>
                    ))}
                </div>
              </div>
            )}
          </div>
        ) : (
          /* Clickable Detected Objects List View */
          <div className="space-y-3">
            {sceneSummary && (
              <p className="text-xs text-slate-300 leading-relaxed pb-2 border-b border-sky-500/15">
                {sceneSummary}
              </p>
            )}

            {/* Category Filter Tabs when 2+ categories exist */}
            {availableCategories.length >= 2 && (
              <div
                role="group"
                aria-label="Filter detected objects by category"
                className="flex items-center gap-1.5 overflow-x-auto pb-1"
              >
                <button
                  type="button"
                  onClick={() => setCategoryFilter('all')}
                  className={`min-h-[34px] shrink-0 rounded-lg px-2.5 text-xs font-medium transition-colors cursor-pointer ${
                    effectiveFilter === 'all'
                      ? 'bg-sky-400 text-slate-950 font-semibold'
                      : 'bg-[#0B172E] text-slate-300 hover:text-white'
                  }`}
                >
                  All ({objects.length})
                </button>
                {availableCategories.map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setCategoryFilter(cat)}
                    className={`min-h-[34px] shrink-0 rounded-lg px-2.5 text-xs font-medium transition-colors cursor-pointer ${
                      effectiveFilter === cat
                        ? 'bg-sky-400 text-slate-950 font-semibold'
                        : 'bg-[#0B172E] text-slate-300 hover:text-white'
                    }`}
                  >
                    {getVisionCategoryLabel(cat, explainLanguage)}
                  </button>
                ))}
              </div>
            )}

            {filteredObjects.length > 0 ? (
              <div
                data-testid="vision-detected-list"
                className="space-y-2"
              >
                {filteredObjects.map((obj) => {
                  const confPct = Math.round(obj.confidence * 100);
                  const catLabel = getVisionCategoryLabel(obj.category, explainLanguage);
                  return (
                    <button
                      key={obj.id}
                      type="button"
                      data-testid="vision-detected-item"
                      aria-label={`Inspect ${obj.name} (${catLabel}, ${confPct}% confidence)`}
                      onClick={() => onSelectObject(obj)}
                      className="w-full min-h-[56px] flex items-center gap-3 rounded-xl border border-sky-500/20 bg-[#0B172E]/90 px-3 py-2.5 text-left hover:border-cyan-400/60 hover:bg-[#0F2142] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400 transition-colors cursor-pointer group"
                    >
                      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-sky-500/12 text-cyan-300 border border-sky-400/20">
                        <CategoryIcon category={obj.category} className="h-4 w-4" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-baseline gap-2 min-w-0">
                          <span className="text-sm font-semibold text-white truncate">
                            {obj.name}
                          </span>
                          {obj.localName && (
                            <span className="text-xs text-cyan-200/80 truncate">
                              {obj.localName}
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-1.5 text-xs text-slate-400 mt-0.5 min-w-0">
                          <span className="shrink-0">{catLabel}</span>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono tabular-nums text-cyan-300/85 shrink-0">
                            {confPct}%
                          </span>
                          {obj.shortHint && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="truncate text-slate-400">
                                {obj.shortHint}
                              </span>
                            </>
                          )}
                        </div>
                      </div>
                      <ChevronRight className="h-4 w-4 shrink-0 text-slate-400 group-hover:text-cyan-300 transition-colors" />
                    </button>
                  );
                })}
              </div>
            ) : isScanning ? (
              <div className="space-y-2.5 py-2">
                {[0, 1, 2].map((i) => (
                  <div
                    key={i}
                    className="flex items-center gap-3 rounded-xl border border-sky-500/15 bg-[#0B172E]/50 p-3"
                  >
                    <div className="h-9 w-9 rounded-lg bg-sky-500/15 animate-pulse" />
                    <div className="flex-1 space-y-1.5">
                      <div className="h-3.5 w-1/2 rounded bg-sky-500/15 animate-pulse" />
                      <div className="h-2.5 w-3/4 rounded bg-sky-500/10 animate-pulse" />
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div
                data-testid="vision-empty-state"
                className="flex flex-col items-center justify-center text-center py-8 px-4 space-y-2.5"
              >
                <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-sky-500/10 text-sky-300 border border-sky-500/20">
                  <ScanSearch className="h-5 w-5" />
                </div>
                <p className="text-sm font-medium text-sky-50">
                  Ready to Identify Anything
                </p>
                <p className="text-xs text-slate-400 max-w-[260px] leading-relaxed">
                  Point your camera at any object, person, animal, vehicle, or upload a photo. Every detected name will appear here — tap any item for instant details and voice explanation.
                </p>
              </div>
            )}
          </div>
        )}
      </div>
    </aside>
  );
};
