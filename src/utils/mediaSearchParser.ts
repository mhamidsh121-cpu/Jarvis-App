export interface ResolvedMediaTrack {
  videoId: string;
  title: string;
  channel: string;
  embedUrl: string;
  watchUrl: string;
  thumbnailUrl: string;
}

function decodeJsonEscapes(raw: string): string {
  try {
    return JSON.parse(`"${raw.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`) as string;
  } catch {
    return raw
      .replace(/\\u0026/g, '&')
      .replace(/\\u0027/g, "'")
      .replace(/\\"/g, '"')
      .trim();
  }
}

/**
 * Extracts the top playable YouTube video (videoId, title, channel) from
 * YouTube search results HTML (ytInitialData JSON payload).
 * Pure function so it can be deterministically unit-tested.
 */
export function parseYouTubeVideosFromHtml(
  html: string,
  fallbackQuery: string,
  limit = 6
): ResolvedMediaTrack[] {
  if (!html || typeof html !== 'string') return [];

  const results: ResolvedMediaTrack[] = [];
  const seen = new Set<string>();
  const maxItems = Math.max(1, Math.min(12, limit));

  // Strategy 1: Fast direct videoRenderer scan (takes ~1-2ms on 1.4MB YouTube HTML)
  const headerRegex = /"videoRenderer":\{"videoId":"([a-zA-Z0-9_-]{11})"/g;
  let match: RegExpExecArray | null;
  while ((match = headerRegex.exec(html)) !== null && results.length < maxItems) {
    const videoId = match[1];
    if (seen.has(videoId)) continue;
    seen.add(videoId);
    const start = match.index + match[0].length;
    const nextRenderer = html.indexOf('"videoRenderer":', start);
    const end =
      nextRenderer !== -1 && nextRenderer - start < 2200
        ? nextRenderer
        : start + 2200;
    const snippet = html.slice(start, end);
    const titleMatch =
      snippet.match(/"title":\{"runs":\[\{"text":"([^"\\]*(?:\\.[^"\\]*)*)"/) ||
      snippet.match(/"title":\{"simpleText":"([^"\\]*(?:\\.[^"\\]*)*)"/);
    const channelMatch =
      snippet.match(/"ownerText":\{"runs":\[\{"text":"([^"\\]*(?:\\.[^"\\]*)*)"/) ||
      snippet.match(/"longBylineText":\{"runs":\[\{"text":"([^"\\]*(?:\\.[^"\\]*)*)"/);
    const title = titleMatch ? decodeJsonEscapes(titleMatch[1]) : fallbackQuery;
    const channel = channelMatch ? decodeJsonEscapes(channelMatch[1]) : 'YouTube';
    results.push(buildTrack(videoId, title, channel));
  }

  if (results.length > 0) return results;

  // Strategy 2: Structured ytInitialData JSON via fast indexOf
  const startMarker = 'var ytInitialData = ';
  const startIdx = html.indexOf(startMarker);
  if (startIdx !== -1) {
    const jsonStart = startIdx + startMarker.length;
    const endIdx = html.indexOf(';</script>', jsonStart);
    if (endIdx > jsonStart) {
      try {
        const data = JSON.parse(html.slice(jsonStart, endIdx)) as Record<string, unknown>;
        const found = findFirstVideoRenderer(data);
        if (found) {
          return [
            buildTrack(found.videoId, found.title || fallbackQuery, found.channel || 'YouTube'),
          ];
        }
      } catch {
        // Fall through to minimal videoId scan
      }
    }
  }

  // Strategy 3: Minimal videoId fallback
  const idOnly = html.match(/"videoId":"([a-zA-Z0-9_-]{11})"/);
  if (idOnly && idOnly[1]) {
    return [buildTrack(idOnly[1], fallbackQuery, 'YouTube')];
  }

  return [];
}

export function parseFirstYouTubeVideoFromHtml(
  html: string,
  fallbackQuery: string
): ResolvedMediaTrack | null {
  const list = parseYouTubeVideosFromHtml(html, fallbackQuery, 1);
  return list[0] || null;
}

function findFirstVideoRenderer(
  node: unknown,
  depth = 0
): {videoId: string; title?: string; channel?: string} | null {
  if (!node || typeof node !== 'object' || depth > 14) return null;

  if (Array.isArray(node)) {
    for (const item of node) {
      const hit = findFirstVideoRenderer(item, depth + 1);
      if (hit) return hit;
    }
    return null;
  }

  const rec = node as Record<string, unknown>;
  if (rec.videoRenderer && typeof rec.videoRenderer === 'object') {
    const vr = rec.videoRenderer as Record<string, unknown>;
    const videoId = typeof vr.videoId === 'string' ? vr.videoId : '';
    if (/^[a-zA-Z0-9_-]{11}$/.test(videoId)) {
      const titleObj = vr.title as
        | {runs?: Array<{text?: string}>; simpleText?: string}
        | undefined;
      const title =
        titleObj?.runs?.map((r) => r.text || '').join('').trim() ||
        titleObj?.simpleText ||
        undefined;
      const ownerObj = (vr.ownerText || vr.longBylineText) as
        | {runs?: Array<{text?: string}>}
        | undefined;
      const channel = ownerObj?.runs?.[0]?.text?.trim() || undefined;
      return {videoId, title, channel};
    }
  }

  for (const key of Object.keys(rec)) {
    const hit = findFirstVideoRenderer(rec[key], depth + 1);
    if (hit) return hit;
  }
  return null;
}

function buildTrack(
  videoId: string,
  title: string,
  channel: string
): ResolvedMediaTrack {
  return {
    videoId,
    title: title.trim() || 'Music Track',
    channel: channel.trim() || 'YouTube',
    embedUrl: `https://www.youtube.com/embed/${videoId}?autoplay=1&mute=0&playsinline=1&rel=0&enablejsapi=1`,
    watchUrl: `https://www.youtube.com/watch?v=${videoId}`,
    thumbnailUrl: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
  };
}
