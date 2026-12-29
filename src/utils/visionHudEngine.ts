/**
 * Pure, unit-testable AR Camera Vision HUD Engine for J.A.R.V.I.S.
 *
 * Parses Gemini live object detection responses (0..1000 normalized bounding boxes),
 * deduplicates overlapping detections, and projects bounding boxes accurately onto
 * object-fit: cover / contain video viewports (including front-camera mirroring).
 */

import type {LanguageMode} from '../types';

export type DetectedObjectCategory =
  | 'person'
  | 'animal'
  | 'vehicle'
  | 'device'
  | 'item'
  | 'food'
  | 'document'
  | 'nature'
  | 'other';

export type VisionExplainLanguage = 'english' | 'urdu' | 'roman-urdu';

export interface NormalizedBox2D {
  ymin: number; // 0..1000
  xmin: number; // 0..1000
  ymax: number; // 0..1000
  xmax: number; // 0..1000
}

export interface DetectedCameraObject {
  id: string;
  name: string;
  localName?: string;
  category?: DetectedObjectCategory;
  shortHint?: string;
  confidence: number; // 0..1
  box: NormalizedBox2D;
  lastSeenAt?: number;
}

export interface ObjectIntelligenceDetail {
  name: string;
  localizedName?: string;
  category: DetectedObjectCategory;
  whatItIs: string;
  purpose: string;
  keyFeatures: string[];
  relevantInfo: string;
  spokenSummary: string;
  language: VisionExplainLanguage;
}

export interface LiveVisionDetectionResult {
  sceneSummary: string;
  objects: DetectedCameraObject[];
}

export interface ProjectedHudBox {
  leftPct: number;
  topPct: number;
  widthPct: number;
  heightPct: number;
  labelLeftPct: number;
  labelTopPct: number;
  placeLabelInside: boolean;
}

const VALID_CATEGORIES = new Set<DetectedObjectCategory>([
  'person',
  'animal',
  'vehicle',
  'device',
  'item',
  'food',
  'document',
  'nature',
  'other',
]);

export function normalizeVisionCategory(raw?: unknown): DetectedObjectCategory {
  const s = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  if (VALID_CATEGORIES.has(s as DetectedObjectCategory)) {
    return s as DetectedObjectCategory;
  }
  if (/human|people|man|woman|child|face|person/.test(s)) return 'person';
  if (/animal|pet|dog|cat|bird|fish|insect|wildlife|mammal/.test(s)) return 'animal';
  if (/vehicle|car|bike|bicycle|motorcycle|truck|bus|auto|transport|plane|boat/.test(s)) {
    return 'vehicle';
  }
  if (/device|phone|laptop|computer|electronic|gadget|screen|camera|watch|appliance/.test(s)) {
    return 'device';
  }
  if (/food|drink|fruit|meal|snack|beverage|dish|vegetable/.test(s)) return 'food';
  if (/doc|book|paper|text|card|receipt|note|sign|screen_text/.test(s)) return 'document';
  if (/plant|tree|flower|nature|outdoor|sky|garden/.test(s)) return 'nature';
  if (/item|object|tool|furniture|clothing|accessory|product|bottle|cup/.test(s)) return 'item';
  return 'other';
}

export function getVisionCategoryLabel(
  category: DetectedObjectCategory | string | undefined,
  language: LanguageMode | VisionExplainLanguage = 'english'
): string {
  const norm = normalizeVisionCategory(category);
  if (language === 'urdu') {
    const urduMap: Record<DetectedObjectCategory, string> = {
      person: 'شخص',
      animal: 'جانور',
      vehicle: 'گاڑی',
      device: 'آلہ',
      item: 'شے',
      food: 'خوراک',
      document: 'دستاویز',
      nature: 'فطرت',
      other: 'چیز',
    };
    return urduMap[norm];
  }
  if (language === 'roman-urdu') {
    const romanMap: Record<DetectedObjectCategory, string> = {
      person: 'Person',
      animal: 'Animal',
      vehicle: 'Vehicle',
      device: 'Device',
      item: 'Item',
      food: 'Food',
      document: 'Document',
      nature: 'Nature',
      other: 'Object',
    };
    return romanMap[norm];
  }
  const enMap: Record<DetectedObjectCategory, string> = {
    person: 'Person',
    animal: 'Animal',
    vehicle: 'Vehicle',
    device: 'Device',
    item: 'Item',
    food: 'Food',
    document: 'Document',
    nature: 'Nature',
    other: 'Object',
  };
  return enMap[norm];
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function parseRawBox(raw: unknown): NormalizedBox2D | null {
  let ymin: number;
  let xmin: number;
  let ymax: number;
  let xmax: number;

  if (Array.isArray(raw) && raw.length >= 4) {
    ymin = Number(raw[0]);
    xmin = Number(raw[1]);
    ymax = Number(raw[2]);
    xmax = Number(raw[3]);
  } else if (raw && typeof raw === 'object') {
    const obj = raw as Record<string, unknown>;
    ymin = Number(obj.ymin ?? obj.y1 ?? obj.top);
    xmin = Number(obj.xmin ?? obj.x1 ?? obj.left);
    ymax = Number(obj.ymax ?? obj.y2 ?? obj.bottom);
    xmax = Number(obj.xmax ?? obj.x2 ?? obj.right);
  } else {
    return null;
  }

  if (
    !Number.isFinite(ymin) ||
    !Number.isFinite(xmin) ||
    !Number.isFinite(ymax) ||
    !Number.isFinite(xmax)
  ) {
    return null;
  }

  // Handle models that occasionally emit 0..1 floats instead of 0..1000 integers
  if (ymax <= 1.05 && xmax <= 1.05 && ymin >= 0 && xmin >= 0) {
    ymin *= 1000;
    xmin *= 1000;
    ymax *= 1000;
    xmax *= 1000;
  }

  const cYmin = clamp(Math.min(ymin, ymax), 0, 1000);
  const cYmax = clamp(Math.max(ymin, ymax), 0, 1000);
  const cXmin = clamp(Math.min(xmin, xmax), 0, 1000);
  const cXmax = clamp(Math.max(xmin, xmax), 0, 1000);

  // Reject degenerate tiny slivers (< 2.5% width or height)
  if (cYmax - cYmin < 25 || cXmax - cXmin < 25) {
    return null;
  }

  return {
    ymin: Math.round(cYmin),
    xmin: Math.round(cXmin),
    ymax: Math.round(cYmax),
    xmax: Math.round(cXmax),
  };
}

export function computeBoxIoU(a: NormalizedBox2D, b: NormalizedBox2D): number {
  const interY1 = Math.max(a.ymin, b.ymin);
  const interX1 = Math.max(a.xmin, b.xmin);
  const interY2 = Math.min(a.ymax, b.ymax);
  const interX2 = Math.min(a.xmax, b.xmax);
  const interH = Math.max(0, interY2 - interY1);
  const interW = Math.max(0, interX2 - interX1);
  const interArea = interH * interW;
  if (interArea <= 0) return 0;
  const areaA = (a.ymax - a.ymin) * (a.xmax - a.xmin);
  const areaB = (b.ymax - b.ymin) * (b.xmax - b.xmin);
  const union = areaA + areaB - interArea;
  return union > 0 ? interArea / union : 0;
}

function extractJsonObject(raw: string): Record<string, unknown> | null {
  const cleaned = raw
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  if (!cleaned) return null;
  try {
    const parsed = JSON.parse(cleaned);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
    if (Array.isArray(parsed)) {
      return {objects: parsed, sceneSummary: ''};
    }
  } catch {
    const first = cleaned.indexOf('{');
    const last = cleaned.lastIndexOf('}');
    if (first !== -1 && last > first) {
      try {
        const sliced = JSON.parse(cleaned.slice(first, last + 1));
        if (sliced && typeof sliced === 'object' && !Array.isArray(sliced)) {
          return sliced as Record<string, unknown>;
        }
      } catch {
        // Ignore
      }
    }
  }
  return null;
}

export function parseVisionDetectionPayload(
  rawInput: string | unknown,
  maxObjects = 8
): LiveVisionDetectionResult {
  const parsedObj =
    typeof rawInput === 'string'
      ? extractJsonObject(rawInput)
      : rawInput && typeof rawInput === 'object' && !Array.isArray(rawInput)
        ? (rawInput as Record<string, unknown>)
        : null;

  if (!parsedObj) {
    return {sceneSummary: '', objects: []};
  }

  const sceneSummary =
    typeof parsedObj.sceneSummary === 'string'
      ? parsedObj.sceneSummary.trim().slice(0, 180)
      : typeof parsedObj.summary === 'string'
        ? parsedObj.summary.trim().slice(0, 180)
        : '';

  const rawList = Array.isArray(parsedObj.objects)
    ? parsedObj.objects
    : Array.isArray(parsedObj.items)
      ? parsedObj.items
      : [];

  const candidates: DetectedCameraObject[] = [];
  for (let i = 0; i < rawList.length; i++) {
    const item = rawList[i];
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const nameRaw = String(rec.name ?? rec.label ?? '').trim();
    if (!nameRaw || nameRaw.length < 2) continue;
    const cleanName = nameRaw.replace(/[*_`#]/g, '').trim().slice(0, 44);
    const box = parseRawBox(rec.box ?? rec.box_2d ?? rec.bbox);
    if (!box) continue;

    const rawConf = Number(rec.confidence ?? rec.score ?? 0.85);
    const confidence = Number.isFinite(rawConf)
      ? clamp(rawConf > 1 ? rawConf / 100 : rawConf, 0.1, 1)
      : 0.85;
    if (confidence < 0.35) continue;

    const localNameRaw =
      typeof rec.localName === 'string'
        ? rec.localName.trim().slice(0, 44)
        : typeof rec.urduName === 'string'
          ? rec.urduName.trim().slice(0, 44)
          : '';
    const category = normalizeVisionCategory(rec.category);
    const shortHintRaw =
      typeof rec.shortHint === 'string'
        ? rec.shortHint.replace(/[*_`#]/g, '').trim().slice(0, 72)
        : '';

    candidates.push({
      id: `obj-${i}-${cleanName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
      name: cleanName,
      ...(localNameRaw && localNameRaw.toLowerCase() !== cleanName.toLowerCase()
        ? {localName: localNameRaw}
        : {}),
      category,
      ...(shortHintRaw ? {shortHint: shortHintRaw} : {}),
      confidence: Number(confidence.toFixed(2)),
      box,
    });
  }

  // Sort highest confidence first, then slightly larger prominent foreground objects
  candidates.sort((a, b) => {
    if (Math.abs(b.confidence - a.confidence) > 0.06) {
      return b.confidence - a.confidence;
    }
    const areaA = (a.box.ymax - a.box.ymin) * (a.box.xmax - a.box.xmin);
    const areaB = (b.box.ymax - b.box.ymin) * (b.box.xmax - b.box.xmin);
    return areaB - areaA;
  });

  // Deduplicate overlapping detections with identical normalized labels
  const deduped: DetectedCameraObject[] = [];
  for (const cand of candidates) {
    const candKey = cand.name.toLowerCase();
    const isDup = deduped.some(
      (kept) =>
        kept.name.toLowerCase() === candKey &&
        computeBoxIoU(kept.box, cand.box) > 0.45
    );
    if (!isDup) {
      deduped.push(cand);
      if (deduped.length >= maxObjects) break;
    }
  }

  return {sceneSummary, objects: deduped};
}

/**
 * Smooth temporal tracker for automatic real-time detection updates:
 * preserves stable object IDs across consecutive scans when the same object
 * remains in view, updates bounding boxes/confidence cleanly, and keeps
 * briefly occluded objects for one grace window (~3.8s) to eliminate UI flicker.
 */
export function mergeTrackedDetections(
  previous: DetectedCameraObject[],
  incoming: DetectedCameraObject[],
  nowMs: number,
  graceWindowMs = 3800,
  maxObjects = 8
): DetectedCameraObject[] {
  const matchedPrevIds = new Set<string>();
  const nextList: DetectedCameraObject[] = [];

  for (const item of incoming) {
    const nameKey = item.name.toLowerCase();
    let bestPrev: DetectedCameraObject | null = null;
    let bestScore = 0;

    for (const prev of previous) {
      if (matchedPrevIds.has(prev.id)) continue;
      const sameName = prev.name.toLowerCase() === nameKey;
      const iou = computeBoxIoU(prev.box, item.box);
      const score = (sameName ? 0.6 : 0) + iou;
      if ((sameName || iou >= 0.45) && score > bestScore) {
        bestScore = score;
        bestPrev = prev;
      }
    }

    if (bestPrev) {
      matchedPrevIds.add(bestPrev.id);
      nextList.push({
        ...item,
        id: bestPrev.id,
        localName: item.localName || bestPrev.localName,
        shortHint: item.shortHint || bestPrev.shortHint,
        lastSeenAt: nowMs,
      });
    } else {
      nextList.push({
        ...item,
        id: `trk-${nameKey.replace(/[^a-z0-9]+/g, '-')}-${nowMs % 100000}-${nextList.length}`,
        lastSeenAt: nowMs,
      });
    }
  }

  // Keep recently seen objects within the short anti-flicker grace window
  for (const prev of previous) {
    if (matchedPrevIds.has(prev.id)) continue;
    const seenAt = prev.lastSeenAt ?? 0;
    if (nowMs - seenAt <= graceWindowMs && nextList.length < maxObjects) {
      const duplicateByName = nextList.some(
        (n) =>
          n.name.toLowerCase() === prev.name.toLowerCase() &&
          computeBoxIoU(n.box, prev.box) > 0.35
      );
      if (!duplicateByName) {
        nextList.push(prev);
      }
    }
  }

  return nextList.slice(0, maxObjects);
}

/**
 * Parses Gemini's structured object intelligence JSON into a clean, guaranteed-complete
 * ObjectIntelligenceDetail for the interactive Vision panel and voice narration.
 */
export function parseObjectExplanationPayload(
  rawInput: string | unknown,
  fallbackName: string,
  fallbackCategory: DetectedObjectCategory = 'other',
  language: VisionExplainLanguage = 'english'
): ObjectIntelligenceDetail {
  const parsedObj =
    typeof rawInput === 'string'
      ? extractJsonObject(rawInput)
      : rawInput && typeof rawInput === 'object' && !Array.isArray(rawInput)
        ? (rawInput as Record<string, unknown>)
        : null;

  const cleanStr = (val: unknown, maxLen: number): string =>
    typeof val === 'string'
      ? val.replace(/[*_`#]/g, '').replace(/\s+/g, ' ').trim().slice(0, maxLen)
      : '';

  const name = cleanStr(parsedObj?.name, 56) || fallbackName.trim() || 'Detected Object';
  const localizedName = cleanStr(parsedObj?.localizedName, 56);
  const category = normalizeVisionCategory(parsedObj?.category ?? fallbackCategory);

  const whatItIs =
    cleanStr(parsedObj?.whatItIs ?? parsedObj?.summary ?? parsedObj?.description, 320) ||
    (language === 'urdu'
      ? `یہ ${localizedName || name} ہے جو کیمرے کے فریم میں واضح طور پر نظر آ رہا ہے۔`
      : language === 'roman-urdu'
        ? `Yeh ${name} hai jo camera frame mein wazeh taur par nazar aa raha hai.`
        : `This is a ${name} detected in the current camera view.`);

  const purpose =
    cleanStr(parsedObj?.purpose ?? parsedObj?.use, 280) ||
    (language === 'urdu'
      ? 'یہ روزمرہ کے استعمال یا اردگرد کے ماحول کا ایک اہم حصہ ہے۔'
      : language === 'roman-urdu'
        ? 'Yeh rozmarrah ke istemal ya is mahol ka ek ahem hissa hai.'
        : 'Commonly used or encountered in everyday environments for its primary function.');

  const rawFeatures = Array.isArray(parsedObj?.keyFeatures)
    ? parsedObj.keyFeatures
    : Array.isArray(parsedObj?.features)
      ? parsedObj.features
      : [];
  const keyFeatures = rawFeatures
    .map((f) => cleanStr(f, 110))
    .filter((f) => f.length >= 2)
    .slice(0, 4);

  const relevantInfo =
    cleanStr(parsedObj?.relevantInfo ?? parsedObj?.extraInfo ?? parsedObj?.tip, 280) ||
    (language === 'urdu'
      ? 'مزید تفصیل کے لیے آپ کیمرہ قریب لا کر یا آواز سے سوال پوچھ سکتے ہیں۔'
      : language === 'roman-urdu'
        ? 'Mazeed maloomat ke liye aap camera qareeb la kar ya awaz se sawal pooch sakte hain.'
        : 'Point the camera closer or ask Jarvis a follow-up question for deeper details.');

  const spokenSummaryRaw = cleanStr(parsedObj?.spokenSummary, 420);
  const spokenSummary =
    spokenSummaryRaw ||
    buildVoiceExplainText(
      {
        name,
        localizedName: localizedName || undefined,
        category,
        whatItIs,
        purpose,
        keyFeatures,
        relevantInfo,
        spokenSummary: '',
        language,
      },
      language
    );

  return {
    name,
    ...(localizedName && localizedName.toLowerCase() !== name.toLowerCase()
      ? {localizedName}
      : {}),
    category,
    whatItIs,
    purpose,
    keyFeatures,
    relevantInfo,
    spokenSummary,
    language,
  };
}

export function buildVoiceExplainText(
  detail: ObjectIntelligenceDetail,
  language: VisionExplainLanguage = detail.language
): string {
  if (detail.spokenSummary && detail.spokenSummary.trim().length >= 12) {
    return detail.spokenSummary.trim();
  }
  const featureSnippet =
    detail.keyFeatures.length > 0
      ? language === 'urdu'
        ? ` اہم خصوصیات میں ${detail.keyFeatures.slice(0, 2).join(' اور ')} شامل ہیں۔`
        : language === 'roman-urdu'
          ? ` Is ki ahem khoobiyon mein ${detail.keyFeatures.slice(0, 2).join(' aur ')} shamil hain.`
          : ` Key features include ${detail.keyFeatures.slice(0, 2).join(' and ')}.`
      : '';
  return `${detail.whatItIs} ${detail.purpose}${featureSnippet}`.replace(/\s+/g, ' ').trim();
}

/**
 * Projects a normalized 0..1000 bounding box from source video/image coordinates
 * into visible viewport container percentages, accurately handling CSS `object-cover`
 * or `object-contain` aspect-ratio scaling and optional front-camera horizontal mirroring.
 */
export function projectBoxToViewport(
  box: NormalizedBox2D,
  mediaWidth: number,
  mediaHeight: number,
  containerWidth: number,
  containerHeight: number,
  objectFit: 'cover' | 'contain' = 'cover',
  mirrored = false
): ProjectedHudBox {
  let x1Norm = box.xmin / 1000;
  let x2Norm = box.xmax / 1000;
  const y1Norm = box.ymin / 1000;
  const y2Norm = box.ymax / 1000;

  if (mirrored) {
    const flippedX1 = 1 - x2Norm;
    const flippedX2 = 1 - x1Norm;
    x1Norm = flippedX1;
    x2Norm = flippedX2;
  }

  let leftPx = x1Norm * containerWidth;
  let rightPx = x2Norm * containerWidth;
  let topPx = y1Norm * containerHeight;
  let bottomPx = y2Norm * containerHeight;

  if (
    mediaWidth > 0 &&
    mediaHeight > 0 &&
    containerWidth > 0 &&
    containerHeight > 0
  ) {
    const scale =
      objectFit === 'cover'
        ? Math.max(containerWidth / mediaWidth, containerHeight / mediaHeight)
        : Math.min(containerWidth / mediaWidth, containerHeight / mediaHeight);

    const renderedW = mediaWidth * scale;
    const renderedH = mediaHeight * scale;
    const offsetX = (containerWidth - renderedW) / 2;
    const offsetY = (containerHeight - renderedH) / 2;

    leftPx = offsetX + x1Norm * renderedW;
    rightPx = offsetX + x2Norm * renderedW;
    topPx = offsetY + y1Norm * renderedH;
    bottomPx = offsetY + y2Norm * renderedH;
  }

  const safeW = Math.max(1, containerWidth);
  const safeH = Math.max(1, containerHeight);

  const clampedLeft = clamp((leftPx / safeW) * 100, 1, 95);
  const clampedRight = clamp((rightPx / safeW) * 100, clampedLeft + 3, 99);
  const clampedTop = clamp((topPx / safeH) * 100, 2, 94);
  const clampedBottom = clamp((bottomPx / safeH) * 100, clampedTop + 4, 98);

  const widthPct = clampedRight - clampedLeft;
  const heightPct = clampedBottom - clampedTop;

  // Position the floating name badge centered directly ABOVE the object
  // (or neatly inside its top edge if the object touches the top of the frame).
  const placeLabelInside = clampedTop < 11;
  const labelLeftPct = clamp(clampedLeft + widthPct / 2, 14, 86);
  const labelTopPct = placeLabelInside
    ? clamp(clampedTop + 2.5, 4, 90)
    : clamp(clampedTop - 1.5, 4, 92);

  return {
    leftPct: Number(clampedLeft.toFixed(2)),
    topPct: Number(clampedTop.toFixed(2)),
    widthPct: Number(widthPct.toFixed(2)),
    heightPct: Number(heightPct.toFixed(2)),
    labelLeftPct: Number(labelLeftPct.toFixed(2)),
    labelTopPct: Number(labelTopPct.toFixed(2)),
    placeLabelInside,
  };
}

export function formatDetectedObjectsSummary(
  objects: DetectedCameraObject[],
  language: LanguageMode = 'roman-urdu'
): string {
  if (objects.length === 0) {
    if (language === 'english') return 'Scanning scene for objects...';
    if (language === 'urdu') return 'کیمرہ سامنے موجود چیزیں اسکین کر رہا ہے...';
    if (language === 'hindi') return 'कैमरा सामने की चीज़ें स्कैन कर रहा है...';
    return 'Camera samne ki cheezein scan kar raha hai...';
  }

  const uniqueNames: string[] = [];
  const seen = new Set<string>();
  for (const obj of objects) {
    const label =
      (language === 'urdu' || language === 'hindi') && obj.localName
        ? `${obj.name} (${obj.localName})`
        : obj.name;
    const key = obj.name.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      uniqueNames.push(label);
    }
  }

  const joined = uniqueNames.slice(0, 4).join(' · ');
  if (language === 'english') return `Detected: ${joined}`;
  if (language === 'urdu') return `شناخت: ${joined}`;
  if (language === 'hindi') return `पहचान: ${joined}`;
  return `Detected: ${joined}`;
}
