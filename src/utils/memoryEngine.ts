import {ChatMessage, LanguageMode, MemoryFact} from '../types';

const STOP_WORDS = new Set([
  'the',
  'is',
  'a',
  'an',
  'to',
  'in',
  'of',
  'and',
  'or',
  'for',
  'on',
  'at',
  'by',
  'my',
  'me',
  'you',
  'i',
  'it',
  'that',
  'this',
  'what',
  'who',
  'how',
  'when',
  'where',
  'hai',
  'hain',
  'ho',
  'hoon',
  'hun',
  'ka',
  'ki',
  'ke',
  'ko',
  'se',
  'mein',
  'main',
  'ne',
  'par',
  'pe',
  'kya',
  'tha',
  'thi',
  'the',
  'aur',
  'bhi',
  'kar',
  'karo',
  'kardo',
  'mujhe',
  'mera',
  'meri',
  'mere',
  'aap',
  'tum',
  'jarvis',
  'hey',
  'ok',
  'please',
  'batao',
  'bata',
  'do',
  'de',
  'yaar',
  'dost',
]);

export function tokenizeForMemory(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 2 && !STOP_WORDS.has(w));
}

export function extractMemoriesFromUtterance(
  text: string
): Array<{fact: string; category: MemoryFact['category']}> {
  const clean = text.trim();
  if (clean.length < 4 || clean.length > 350) return [];
  const results: Array<{fact: string; category: MemoryFact['category']}> = [];

  // Only save permanent facts when the user EXPLICITLY asks Jarvis to remember
  // (English, Roman Urdu, Urdu, Hindi, Punjabi)
  const explicitMatch = clean.match(
    /(?:(?:menu\s+|mainu\s+|mujhe\s+|mera\s+)?yaad\s+rakh(?:na|o|lo|le|in|een|iye)?|remember(?:\s+that)?|save\s+(?:in\s+)?memory(?:\s+that)?|memorize(?:\s+that)?|note\s+kar\s*lo(?:\s+ke)?|یاد\s+رکھ(?:نا|یں|و)?(?:\s+کہ)?|याद\s+रख(?:ना|ो|िए|ें)?(?:\s+कि)?|ਯਾਦ\s+ਰੱਖ(?:ਣਾ|ੋ)?)\s*(?:ke|kay|ki|that|:|-|,)?\s*(.+)/i
  );

  if (!explicitMatch || !explicitMatch[1] || explicitMatch[1].trim().length < 3) {
    return results;
  }

  const factText = explicitMatch[1].trim().replace(/[.!?]+$/, '');
  let category: MemoryFact['category'] = 'general';

  if (
    /\b(?:mera\s+(?:naam|naa)|my\s+name|live\s+in|rehta|rehti|city|age|birthday|school|class)\b/i.test(
      factText
    )
  ) {
    category = 'personal';
  } else if (
    /\b(?:pasand|prefer|like|love|favorite|favourite)\b/i.test(factText)
  ) {
    category = 'preference';
  } else if (
    /\b(?:exam|test|meeting|kal|tomorrow|next\s+week|appointment)\b/i.test(
      factText
    )
  ) {
    category = 'event';
  } else if (
    /\b(?:friend|dost|bhai|brother|sister|father|mother|boss|sir|teacher)\b/i.test(
      factText
    )
  ) {
    category = 'contact';
  }

  results.push({fact: factText, category});
  return results;
}

export const MAX_PERMANENT_MEMORIES = 10000;
export const MAX_STORED_MESSAGES = 20000;
export const MAX_LOCALSTORAGE_MIRROR_MESSAGES = 250;

export function mergeMemories(
  existing: MemoryFact[],
  incoming: Array<{fact: string; category: MemoryFact['category']}>,
  nowLabel: string,
  nowMs: number = Date.now()
): MemoryFact[] {
  if (incoming.length === 0) return existing;
  const next = [...existing];
  const exactSet = new Set(next.map((m) => m.fact.trim().toLowerCase()));

  for (const item of incoming) {
    const normalized = item.fact.trim().toLowerCase();
    if (normalized.length < 3) continue;
    const duplicate =
      exactSet.has(normalized) ||
      (normalized.length > 12 &&
        next.some((m) => m.fact.trim().toLowerCase().includes(normalized)));
    if (!duplicate) {
      exactSet.add(normalized);
      next.unshift({
        id: `mem-${nowMs}-${Math.random().toString(36).slice(2, 6)}`,
        fact: item.fact.trim(),
        category: item.category,
        createdAt: nowLabel,
        timestampMs: nowMs,
      });
    }
  }

  // High-capacity IndexedDB Vault supports up to 10,000 permanent memories
  return next.slice(0, MAX_PERMANENT_MEMORIES);
}

export function searchMemories(
  memories: MemoryFact[],
  query: string,
  category: 'all' | MemoryFact['category'] = 'all'
): MemoryFact[] {
  const q = query.trim().toLowerCase();
  return memories.filter((m) => {
    if (category !== 'all' && m.category !== category) return false;
    if (!q) return true;
    return (
      m.fact.toLowerCase().includes(q) ||
      m.category.toLowerCase().includes(q) ||
      m.createdAt.toLowerCase().includes(q)
    );
  });
}

/**
 * Retrieves compact, relevant long-term memories + matching historical messages
 * so Jarvis remembers everything ever discussed while keeping low-bandwidth payloads tiny.
 */
export function retrieveRelevantContext(
  query: string,
  allMessages: ChatMessage[],
  memories: MemoryFact[],
  options?: {maxRecent?: number; maxRecalled?: number; maxMemories?: number}
): {
  recentHistory: Array<{role: string; text: string}>;
  recalledHistory: Array<{role: string; text: string; timestamp: string}>;
  relevantMemories: string[];
} {
  const maxRecent = options?.maxRecent ?? 8;
  const maxRecalled = options?.maxRecalled ?? 6;
  const maxMemories = options?.maxMemories ?? 25;

  const validMessages = allMessages.filter(
    (m) => (m.role === 'user' || m.role === 'assistant') && m.text.trim()
  );

  const recentSlice = validMessages.slice(-maxRecent);
  const olderSlice = validMessages.slice(0, Math.max(0, validMessages.length - maxRecent));

  const queryTokens = tokenizeForMemory(query);

  // Score older messages for keyword relevance to current question
  const scoredOlder: Array<{msg: ChatMessage; score: number}> = [];
  if (queryTokens.length > 0 && olderSlice.length > 0) {
    for (let i = 0; i < olderSlice.length; i++) {
      const m = olderSlice[i];
      const mTokens = new Set(tokenizeForMemory(m.text));
      let hits = 0;
      for (const qt of queryTokens) {
        if (mTokens.has(qt)) {
          hits += 2;
        } else {
          for (const mt of mTokens) {
            if (mt.includes(qt) || qt.includes(mt)) {
              hits += 1;
              break;
            }
          }
        }
      }
      if (hits > 0) {
        // Small recency bonus
        const recencyBoost = (i / olderSlice.length) * 0.5;
        scoredOlder.push({msg: m, score: hits + recencyBoost});
      }
    }
  }

  scoredOlder.sort((a, b) => b.score - a.score);
  const recalledHistory = scoredOlder.slice(0, maxRecalled).map((s) => ({
    role: s.msg.role,
    text: s.msg.text.slice(0, 200),
    timestamp: s.msg.timestamp,
  }));

  // Score memories so most relevant appear first, plus always include newest personal facts
  const scoredMemories = memories.map((mem, idx) => {
    const mTokens = new Set(tokenizeForMemory(mem.fact));
    let score = mem.category === 'personal' ? 1.5 : 0.5;
    score += Math.max(0, 1 - idx * 0.02); // newer memories slightly higher
    for (const qt of queryTokens) {
      if (mTokens.has(qt)) score += 3;
      else if (mem.fact.toLowerCase().includes(qt)) score += 1.5;
    }
    return {fact: mem.fact, score};
  });

  scoredMemories.sort((a, b) => b.score - a.score);
  const relevantMemories = scoredMemories
    .slice(0, maxMemories)
    .map((m) => m.fact);

  return {
    recentHistory: recentSlice.map((m) => ({
      role: m.role,
      text: m.text.slice(0, 260),
    })),
    recalledHistory,
    relevantMemories,
  };
}

/**
 * Instant 0ms offline/low-latency local recall when user asks a direct memory question
 * like "mera favorite game kya hai?" or "tumhe mere baare mein kya yaad hai?".
 */
export function tryLocalMemoryRecall(
  query: string,
  memories: MemoryFact[],
  allMessages: ChatMessage[],
  language: LanguageMode
): string | null {
  const lower = query.toLowerCase().trim();

  // Ask to list all remembered things
  if (
    /(?:kya\s+yaad\s+hai|ki\s+yaad\s+ae|what\s+do\s+you\s+remember|meri\s+memory|mere\s+baare\s+(?:mein|vich)|show\s+my\s+memories|سب\s+یاد|क्या\s+याद\s+है)/i.test(
      lower
    )
  ) {
    if (memories.length === 0) {
      return language === 'english'
        ? "You haven't asked me to save any facts yet — say 'Remember that...' anytime you want me to store something."
        : language === 'urdu'
          ? 'ابھی تک آپ نے کوئی بات محفوظ نہیں کروائی — جب چاہیں "یاد رکھنا" کہہ کر محفوظ کروا سکتے ہیں۔'
          : language === 'hindi'
            ? 'अभी तक आपने कोई बात सेव नहीं करवाई है — जब चाहें "याद रखना" कहकर सेव करवा सकते हैं।'
            : language === 'punjabi'
              ? 'Haje tak koi gall save nahi hoyi — jadon chaho "yaad rakhna" keh ke save karwa sakde ho.'
              : 'Abhi tak koi memory save nahi hui hai — jab chahein "Yaad rakhna..." keh kar save karwa sakte hain.';
    }
    const top = memories
      .slice(0, 5)
      .map((m) => m.fact)
      .join('; ');
    return language === 'english'
      ? `Certainly, here is what I remember: ${top}.`
      : language === 'urdu'
        ? `جی بالکل، مجھے یہ باتیں یاد ہیں: ${top}۔`
        : language === 'hindi'
          ? `जी बिल्कुल, मुझे यह बातें याद हैं: ${top}।`
          : language === 'punjabi'
            ? `Ji bilkul, menu eh gallan yaad ne: ${top}.`
            : `Ji bilkul, mujhe aapke baare mein yeh baatein yaad hain: ${top}.`;
  }

  // Specific recall question when offline or matching a saved memory cleanly
  const isRecallQuestion =
    /(?:mera|meri|mere|my|maine|main\s+ne|मेरा|मेरी)\s+.*?(?:kya\s+(?:hai|tha|thi)|ki\s+(?:ae|si)|what\s+is|what\s+was|kaun|kon|kahan|kithe|kab|kadon|batao|batayein|dass|dasso|क्या\s+है|बताओ)/i.test(
      lower
    );
  if (!isRecallQuestion || memories.length === 0) return null;

  const qTokens = tokenizeForMemory(query);
  if (qTokens.length === 0) return null;

  let bestMem: MemoryFact | null = null;
  let bestScore = 0;
  for (const mem of memories) {
    const mTokens = tokenizeForMemory(mem.fact);
    let score = 0;
    for (const qt of qTokens) {
      if (mTokens.includes(qt)) score += 2;
      else if (mem.fact.toLowerCase().includes(qt)) score += 1;
    }
    if (score > bestScore) {
      bestScore = score;
      bestMem = mem;
    }
  }

  // Only short-circuit locally if there's a strong direct match (at least 1 key noun match)
  if (bestMem && bestScore >= 2) {
    if (language === 'english') {
      return `I remember — you told me: ${bestMem.fact}.`;
    }
    if (language === 'urdu') {
      return `جی بالکل مجھے یاد ہے، آپ نے بتایا تھا: ${bestMem.fact}۔`;
    }
    if (language === 'hindi') {
      return `जी बिल्कुल, मुझे याद है — आपने बताया था: ${bestMem.fact}।`;
    }
    if (language === 'punjabi') {
      return `Ji bilkul menu yaad ae — tusi dassya si: ${bestMem.fact}.`;
    }
    return `Ji bilkul, mujhe yaad hai — aapne bataya tha: ${bestMem.fact}.`;
  }

  // Also check older user messages if offline
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    const pastUser = [...allMessages]
      .reverse()
      .find(
        (m) =>
          m.role === 'user' &&
          m.text.toLowerCase() !== lower &&
          qTokens.some((t) => m.text.toLowerCase().includes(t))
      );
    if (pastUser) {
      return language === 'english'
        ? `From our past conversation, you mentioned: "${pastUser.text}".`
        : `Hamari pichli baat se mujhe yaad hai, aapne kaha tha: "${pastUser.text}".`;
    }
  }

  return null;
}

/**
 * Strips bulky base64 image previews before saving chat archive to IndexedDB
 * so up to 20,000 conversation messages fit cleanly offline.
 */
export function sanitizeMessagesForStorage(messages: ChatMessage[]): ChatMessage[] {
  return messages
    .filter((m) => m.role !== 'error')
    .slice(-MAX_STORED_MESSAGES)
    .map((m) => ({
      id: m.id,
      role: m.role,
      text: m.text,
      timestamp: m.timestamp,
      timestampMs: m.timestampMs,
      actions: m.actions,
      sources: m.sources,
    }));
}

/**
 * Compact mirror slice for instant localStorage boot before IndexedDB hydrates.
 */
export function sanitizeMessagesForLocalStorage(
  messages: ChatMessage[]
): ChatMessage[] {
  return sanitizeMessagesForStorage(messages).slice(
    -MAX_LOCALSTORAGE_MIRROR_MESSAGES
  );
}
