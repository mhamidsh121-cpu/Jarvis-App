interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

export function normalizeCacheKey(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[?.!,،؟'"`~]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Lightweight bounded TTL + LRU cache for ultra-fast repeat search & AI responses
 * without unbounded memory growth.
 */
export class TtlLruCache<T> {
  private readonly store = new Map<string, CacheEntry<T>>();
  private readonly maxEntries: number;

  constructor(maxEntries = 150) {
    this.maxEntries = Math.max(10, maxEntries);
  }

  get(key: string, now = Date.now()): T | undefined {
    const entry = this.store.get(key);
    if (!entry) return undefined;
    if (now >= entry.expiresAt) {
      this.store.delete(key);
      return undefined;
    }
    // Refresh LRU order
    this.store.delete(key);
    this.store.set(key, entry);
    return entry.value;
  }

  set(key: string, value: T, ttlMs: number, now = Date.now()): void {
    if (ttlMs <= 0) return;
    if (this.store.has(key)) {
      this.store.delete(key);
    } else if (this.store.size >= this.maxEntries) {
      const oldestKey = this.store.keys().next().value;
      if (oldestKey !== undefined) {
        this.store.delete(oldestKey);
      }
    }
    this.store.set(key, {
      value,
      expiresAt: now + ttlMs,
    });
  }

  delete(key: string): void {
    this.store.delete(key);
  }

  clear(): void {
    this.store.clear();
  }

  get size(): number {
    return this.store.size;
  }
}

const NON_CACHEABLE_INTENT_RE =
  /\b(call|phone|ring|whatsapp|sms|message|msg|bhej|bhejo|send|torch|flashlight|flash|light|timer|alarm|reminder|yaad\s*rakh|yaad\s*dil|remember|save\s*kar|note\s*kar|mere|mera|meri|mujhe|my\s+name|mera\s+naam|contact|number|open\s+|kholo|khol\s+do|play\s+|chala\s+do|chalao|pause|resume|replay|next\s+song|previous|prev|gallery|movie|mp3|pocket|battery|time\s+kya|waqt\s+kya|kitne\s+baje|kya\s+time)\b/i;

/**
 * Determines whether an assistant text query is safe to cache across requests
 * for near-instant repeat responses (<5ms). Personal, device-control, memory,
 * image, and real-time clock queries are never cached.
 */
export function isCacheableAssistantQuery(
  command: string,
  hasImage: boolean,
  hasRecentConversationContext = false,
): boolean {
  if (hasImage) return false;
  const cleaned = normalizeCacheKey(command);
  if (!cleaned || cleaned.length < 4 || cleaned.length > 180) return false;
  if (NON_CACHEABLE_INTENT_RE.test(cleaned)) return false;

  // Short ambiguous follow-ups ("aur batao", "why?", "detail mein") depend on prior turns
  if (
    hasRecentConversationContext &&
    (cleaned.split(' ').length <= 2 ||
      /\b(aur|more|detail|is|us|uska|iski|yeh|woh|that|it|this|explain\s+more)\b/i.test(cleaned))
  ) {
    return false;
  }

  return true;
}
