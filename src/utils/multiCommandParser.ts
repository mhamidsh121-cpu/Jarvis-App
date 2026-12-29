import type {LanguageMode} from '../types';

export interface SplitCompoundResult {
  commands: string[];
  isCompound: boolean;
}

const MAX_CHAINED_COMMANDS = 5;

// Separators that chain independent commands across English, Roman Urdu, Urdu, Hindi, and Punjabi
const COMPOUND_SEPARATOR_RE =
  /\s*(?:;\s*|\b(?:and\s+then|after\s+that|and\s+also|us\s*ke\s*baad|us\s*kay\s*baad|is\s*ke\s*baad|sath\s+mein|saath\s+mein|sath\s+hi|saath\s+hi|aur\s+phir|aur\s+fir|aur\s+saath|aur|and|then|phir|fir|also|te|اور\s+پھر|اس\s+کے\s+بعد|اور|پھر|और\s+फिर|उसके\s+बाद|और|फिर|ਅਤੇ|ਫਿਰ|ਤੇ)\b\s*)/gi;

// Phrases where "aur/and" belongs inside a single message body or math/comparison expression
const MESSAGE_BODY_GUARD_RE =
  /\b(?:whatsapp|sms|message|msg|text|email|mail)\b.*\b(?:ke|ki|that|saying|likho|bhejo|bol\s*do)\b/i;

const MATH_OR_COMPARE_GUARD_RE =
  /(?:\d+\s+(?:aur|and|plus|minus)\s+\d+|\b(?:difference|farq|compare|between|darmiyan|beech|versus|vs)\b)/i;

// High-signal action / query intent detector so we also catch hybrid compound utterances
// like "flashlight on karo aur aaj ki taza khabar batao"
const ACTIONABLE_CLAUSE_RE =
  /(?:\b(?:flashlight|flash\s*light|torch|batti|camera|selfie|call|phone|whatsapp|sms|alarm|timer|reminder|remind|note|task|todo|to-do|shopping|battery|time|waqt|wakt|date|tarikh|weather|mausam|brightness|roshni|volume|awaz|mute|unmute|song|gana|gaana|music|play|pause|resume|replay|restart|next|previous|stop|youtube|maps|google|chrome|instagram|facebook|tiktok|spotify|settings|calculator|dark\s*mode|light\s*mode|theme|pocket\s*mode|vibrate|download|install|translate|news|khabar|briefing|routine|water|pani|memory|yaad|remember|open|kholo|khol|band|on|off|karo|kar\s*do|batao|bata\s*do|dikhao|lagao|laga\s*do|likho|add|set|check|search|tell|show|turn|switch)\b|فلیش|بتی|کیمرہ|کال|الارم|ٹائمر|بیٹری|وقت|موسم|گانا|خبر|खोलो|बंद|ऑन|ऑफ|बताओ|दिखाओ|लगाओ|मौसम|समय)/i;

function cleanSubClause(raw: string): string {
  return raw
    .replace(/^[\s,.:;!?-]+|[\s,.:;!?-]+$/g, '')
    .replace(/^(?:ab|abhi|phir|fir|aur|and|then|also|please|zara|ذرا|پھر|اب)\s+/i, '')
    .trim();
}

/**
 * Splits a compound user utterance (e.g. "flashlight on karo aur time batao",
 * "battery batao, brightness full karo aur 5 minute ka timer lagao") into sequential
 * atomic commands while protecting message bodies, math, and single knowledge questions.
 */
export function splitCompoundCommands(
  rawUtterance: string,
  canRouteLocally: (segment: string) => boolean
): SplitCompoundResult {
  const clean = rawUtterance.trim();
  if (!clean || clean.length < 8) {
    return {commands: clean ? [clean] : [], isCompound: false};
  }

  // Never tear apart WhatsApp/SMS message bodies ("Ammi ko WhatsApp karo ke main aur Ali aa rahe hain")
  if (MESSAGE_BODY_GUARD_RE.test(clean)) {
    return {commands: [clean], isCompound: false};
  }

  // Never split math ("5 aur 10 kitne hote hain") or comparisons ("Pakistan aur India mein farq")
  if (MATH_OR_COMPARE_GUARD_RE.test(clean) && !canRouteLocally(clean.split(COMPOUND_SEPARATOR_RE)[0] || '')) {
    return {commands: [clean], isCompound: false};
  }

  // First split by explicit conjunctions / semicolons
  const roughParts = clean
    .split(COMPOUND_SEPARATOR_RE)
    .flatMap((part) => {
      // Also split on commas when there are >= 2 distinct clauses separated by comma
      if (part.includes(',')) {
        const commaParts = part
          .split(/\s*,\s*/)
          .map(cleanSubClause)
          .filter((p) => p.length >= 3);
        const commaActionCount = commaParts.filter(
          (p) => canRouteLocally(p) || ACTIONABLE_CLAUSE_RE.test(p)
        ).length;
        if (commaParts.length >= 2 && commaActionCount >= 2) {
          return commaParts;
        }
      }
      return [part];
    })
    .map(cleanSubClause)
    .filter((p) => p.length >= 3);

  if (roughParts.length < 2) {
    return {commands: [clean], isCompound: false};
  }

  // Validate that at least one part routes locally as a real Jarvis command
  // AND every part looks like an actionable command/query (prevents splitting normal chat sentences!)
  let localRoutableCount = 0;
  let actionableCount = 0;
  for (const part of roughParts) {
    if (canRouteLocally(part)) {
      localRoutableCount += 1;
      actionableCount += 1;
    } else if (ACTIONABLE_CLAUSE_RE.test(part) && part.split(/\s+/).length >= 2) {
      actionableCount += 1;
    }
  }

  if (
    localRoutableCount >= 1 &&
    actionableCount === roughParts.length &&
    (localRoutableCount >= 2 || roughParts.length >= 2)
  ) {
    // Extra safety: if the WHOLE original string already routes cleanly as ONE single specific command
    // AND only 1 sub-part routes locally (e.g. "remember that Ali aur Sara mere dost hain"), keep it whole!
    if (localRoutableCount < 2 && canRouteLocally(clean)) {
      return {commands: [clean], isCompound: false};
    }
    return {
      commands: roughParts.slice(0, MAX_CHAINED_COMMANDS),
      isCompound: true,
    };
  }

  return {commands: [clean], isCompound: false};
}

/**
 * Merges replies from multiple sequentially executed commands into ONE natural,
 * smooth spoken response without robotic repetition ("Ji bilkul... Ji bilkul...").
 */
export function combineMultiCommandReplies(
  replies: string[],
  language: LanguageMode
): string {
  const cleaned = replies
    .map((r) => r.trim())
    .filter((r) => r.length > 0);
  if (cleaned.length === 0) return '';
  if (cleaned.length === 1) return cleaned[0];

  const deduped = cleaned.map((r, idx) => {
    if (idx === 0) return r;
    // Strip repetitive opening honorifics on 2nd/3rd/4th replies without ever eating numbers or payload words
    return r
      .replace(
        /^(?:(?:ji\s+bilkul|haan\s+ji|sure|done|okay|alright|جی\s+بالکل|जी\s+बिल्कुल|ਹਾਂ\s+ਜੀ)(?:\s+(?:sir|janab|boss|bhai|dost|veere|paaji|ji|sahib|saab|madam))?)[,،.!:\s]+/i,
        ''
      )
      .trim();
  });

  const joiner =
    language === 'urdu'
      ? '۔ اور '
      : language === 'hindi'
        ? '। और '
        : language === 'punjabi'
          ? '. Te '
          : language === 'english'
            ? '. Also, '
            : '. Aur ';

  return deduped
    .map((part, idx) => {
      if (idx === deduped.length - 1) return part;
      return part.replace(/[.۔।!]+$/, '');
    })
    .reduce((acc, part, idx) => {
      if (idx === 0) return part;
      const cleanAcc = acc.replace(/[.۔।!]+$/, '');
      return `${cleanAcc}${joiner}${part}`;
    }, '');
}
