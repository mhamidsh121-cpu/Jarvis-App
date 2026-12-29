/**
 * Pure helpers for Jarvis's Gemini conversational mind:
 * - Detects when live Google Search grounding should be enabled
 * - Parses Server-Sent Events (SSE) blocks cleanly for ChatGPT-style streaming
 */

const LIVE_SEARCH_PATTERNS: RegExp[] = [
  /(?:\b(?:weather|mausam|barish|temperature|temp|forecast)\b|موسم|بارش|मौसम|बारिश|तापमान)/i,
  /(?:\b(?:news|khabar|khabrein|headlines|latest|breaking|aaj ki)\b|خبر|خبریں|खबर|ताज़ा|समाचार)/i,
  /\b(score|match|cricket|psl|ipl|world cup|fifa|football|won|jeeta|live)\b/i,
  /\b(price|rate|qeemat|dollar|usd|pkr|gold|sona|petrol|diesel|bitcoin|btc|stock)\b/i,
  /\b(today|aaj|current|abhi|2025|2026|prime minister|president|ceo)\b/i,
  /\b(who is the current|kab hai|kahan hai|release date)\b/i,
];

/**
 * Returns true when the user's question benefits from live Google Search grounding,
 * avoiding extra search latency on normal conversational chat.
 */
export function needsLiveWebSearch(query: string): boolean {
  const q = query.trim();
  if (q.length < 4) return false;
  return LIVE_SEARCH_PATTERNS.some((re) => re.test(q));
}

export interface ParsedSseMessage {
  event: string;
  data: Record<string, unknown>;
}

/**
 * Parses a single SSE block ("event: delta\ndata: {...}") into structured JSON.
 */
export function parseSseEventBlock(block: string): ParsedSseMessage | null {
  const trimmed = block.trim();
  if (!trimmed) return null;

  let event = 'message';
  const dataLines: string[] = [];

  for (const line of trimmed.split(/\r?\n/)) {
    if (line.startsWith('event:')) {
      event = line.slice(6).trim();
    } else if (line.startsWith('data:')) {
      dataLines.push(line.slice(5).trim());
    }
  }

  if (dataLines.length === 0) return null;
  const rawData = dataLines.join('\n');
  try {
    const parsed = JSON.parse(rawData) as Record<string, unknown>;
    return {event, data: parsed};
  } catch {
    return null;
  }
}
