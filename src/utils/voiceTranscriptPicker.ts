import type {WakeSensitivity} from '../types.ts';
import {detectWakeWord} from './fastCommandRouter.ts';
import {normalizeRecognizedSpeech} from './voiceAudioHelpers.ts';

export {normalizeRecognizedSpeech};

const HIGH_SIGNAL_COMMAND_GLOBAL_RE =
  /(?:\b(?:jarvis|jervis|jarves|jarvish|jarbis|jarwis|jarbees|gervis|darvis|call|phone|whatsapp|sms|message|flashlight|flash|torch|batti|baal|bujha|camera|selfie|flip|capture|photo|scan|display|screen|brightness|roshni|ghatt|wadha|dim|bright|eye\s*comfort|night\s*light|full\s*screen|fullscreen|zoom|font|scroll|alarm|timer|jagana|battery|kinni|wakt|waqt|song|gana|gaana|music|play|pause|resume|replay|next|agla|previous|pichla|stop|rok|volume|mute|silent|settings|youtube|daraz|netflix|telegram|snapchat|twitter|linkedin|amazon|gallery|mp3|movie|note|notes|task|tasks|delete|clear|yaad|remember|open|kholo|khol|karo|kar\s+do|band|on|off|veere|paaji|weather|mausam|sleep|gmail|email|drive|backup|time|date)\b|جاروس|جارویس|جارس|بتی|گانا|فلیش|کیمرہ|بیٹری|وقت|اگلا|روک|بند|آن|موسم|जार्विस|कॉल|फ्लैश|कैमरा|अलार्म|गाना|रोक|बंद|मौसम|स्लीप|खोलो|ਜਾਰਵਿਸ)/gi;

const CRISP_COMPLETE_SHORT_CMD_RE =
  /^(?:(?:hey|ok|okay|suno|oye)\s+)?(?:(?:jarvis|jervis|jarves|jarvish|jarbees|gervis|darvis|جاروس|जार्विस|ਜਾਰਵਿਸ)\s+)?(?:(?:sir|boss|ji)\s+)?(?:stop|ruko|ruk\s+jao|chup|pause|resume|replay|restart|mute|unmute|next|previous|go\s+to\s+sleep|so\s+jao|good\s+night|(?:pause|resume|replay|restart|mute|unmute)\s+(?:karo|kar\s+do|kar\s+de|song|gana|music|timer)|(?:open|kholo|khol)\s+(?:youtube|whatsapp|camera|gmail|gallery|settings|memory|tools|contacts|cloud|daraz|netflix|telegram|snapchat|twitter|linkedin|amazon)|(?:youtube|whatsapp|camera|gmail|gallery|settings|dialer|memory|tools|contacts|daraz|netflix|telegram|snapchat|twitter|linkedin|amazon)\s+(?:open\s+karo|kholo|khol\s+do|khol\s+de|dikhao|band\s+karo|close\s+karo)|camera\s+(?:band|close|flip|switch|capture)(?:\s+karo|\s+kar\s+do)?|photo\s+(?:khinch|le|capture)(?:\s+lo|\s+karo)?|timer\s+(?:pause|resume|stop|band|cancel|status|kitna\s+bacha\s+hai)(?:\s+karo|\s+kar\s+do)?|(?:mere|my)\s+(?:tasks|notes)\s+(?:batao|parho|list|dikhao|read)|(?:flashlight|flash\s*light|torch|batti)\s+(?:on|off|band|baal|bujha)(?:\s+karo|\s+kar\s+do|\s+kar\s+de|\s+de)?|(?:next|previous|prev|agla|pichla|dusra|change)\s+(?:song|gana|gaana|track)(?:\s+play|\s+chalao|\s+lagao|\s+la\s+de|\s+karo|\s+kar\s+do)?|(?:song|gana|gaana|music)\s+(?:pause|resume|replay|restart|stop|band|rok|play|chalao|change)(?:\s+karo|\s+kar\s+do|\s+do)?|(?:volume|awaz|brightness|roshni)\s+(?:up|down|full|barhao|badhao|kam|ghatt|wadha)(?:\s+karo|\s+kar\s+do)?|(?:time|waqt|wakt|battery|weather|mausam)\s+(?:kya\s+hai|batao|bata\s+do|kinni\s+ae|kaisa\s+hai|dasso)|what\s+time\s+is\s+it|take\s+a\s+screenshot|screenshot\s+lo)$/i;

const TRAILING_INCOMPLETE_CONNECTOR_RE =
  /(?:\b(?:ke|ki|ka|ko|ko\s+batao|par|pe|pay|mein|main|se|say|aur|or|and|to|for|with|that|about|because|kyunki|agar|phir|bhi|lekin|magar|ya|nu|te|vich|da|di|de|likho|bhejo|message|batao\s+ke|karo\s+ke|send|tell|ask)\s*$|[,،:]\s*$)/i;

/**
 * Merges consecutive SpeechRecognition result segments cleanly while deduplicating
 * Android Chrome's cumulative prefix-overlap quirk (e.g. ["call", "call Ammi", "call Ammi ko"]).
 */
export function mergeSpeechRecognitionSegments(segments: string[]): string {
  let merged = '';
  for (const raw of segments) {
    const seg = raw.replace(/\s+/g, ' ').trim();
    if (!seg) continue;
    if (!merged) {
      merged = seg;
      continue;
    }

    const mergedLower = merged.toLowerCase();
    const segLower = seg.toLowerCase();

    // Exact duplicate or already-included prefix/suffix
    if (segLower === mergedLower || mergedLower.endsWith(` ${segLower}`)) {
      continue;
    }
    // Cumulative Android replacement: new segment starts with everything we already had
    if (segLower.startsWith(mergedLower)) {
      merged = seg;
      continue;
    }

    // Word-level suffix-to-prefix overlap dedup (e.g. "ammi ko call" + "call karo" -> "ammi ko call karo")
    const mergedWords = merged.split(' ');
    const segWords = seg.split(' ');
    const maxOverlap = Math.min(mergedWords.length, segWords.length, 6);
    let overlapLen = 0;
    for (let k = maxOverlap; k >= 1; k--) {
      const tail = mergedWords.slice(mergedWords.length - k).join(' ').toLowerCase();
      const head = segWords.slice(0, k).join(' ').toLowerCase();
      if (tail === head) {
        overlapLen = k;
        break;
      }
    }

    if (overlapLen > 0) {
      const remainder = segWords.slice(overlapLen).join(' ');
      if (remainder) {
        merged = `${merged} ${remainder}`;
      }
    } else {
      merged = `${merged} ${seg}`;
    }
  }
  return merged.trim();
}

/**
 * Computes how long to wait after the last speech event before committing a spoken command.
 * Prevents cutting users off mid-sentence while keeping crisp short commands snappy.
 */
export function computeSpeechCommitDelayMs(
  text: string,
  isFinal: boolean
): number {
  const clean = text.trim();
  if (!clean) return 900;

  // Crisp, unmistakably complete short command (e.g., "flashlight on karo", "time batao", "pause")
  if (CRISP_COMPLETE_SHORT_CMD_RE.test(clean)) {
    return isFinal ? 220 : 480;
  }

  // Sentence clearly ends on a connector/preposition ("flashlight on karo aur...", "Ammi ko WhatsApp karo ke...")
  // -> give comfortable breathing room so chained multi-commands are NEVER cut off mid-sentence!
  if (TRAILING_INCOMPLETE_CONNECTOR_RE.test(clean)) {
    return isFinal ? 1250 : 1550;
  }

  const wordCount = clean.split(/\s+/).length;
  if (isFinal) {
    return wordCount >= 5 ? 620 : 680;
  }
  return wordCount >= 5 ? 920 : 1020;
}

/**
 * Given multiple SpeechRecognition alternatives (up to 5) for one spoken phrase,
 * picks the candidate most likely to match Jarvis wake word or a real
 * Urdu / Roman Urdu / Hindi / Punjabi / English assistant command instead of blindly taking index 0.
 */
export function pickBestSpeechAlternative(
  alternatives: string[],
  wakeWord = 'Jarvis',
  assistantName = 'Jarvis',
  sensitivity: WakeSensitivity = 'balanced'
): string {
  const cleaned = alternatives
    .map((a) => normalizeRecognizedSpeech(a || ''))
    .filter((a) => a.length > 0);
  if (cleaned.length === 0) return '';
  if (cleaned.length === 1) return cleaned[0];

  let bestText = cleaned[0];
  let bestScore = -1;

  for (let i = 0; i < cleaned.length; i++) {
    const candidate = cleaned[i];
    // Small prior for earlier (higher-confidence) ASR alternatives
    let score = Math.max(0, 4 - i);
    const wake = detectWakeWord(candidate, wakeWord, assistantName, sensitivity);
    if (wake.detected) {
      score += 12;
      if (wake.commandAfterWake.length >= 2) {
        score += 5;
      }
    }
    const matches = candidate.match(HIGH_SIGNAL_COMMAND_GLOBAL_RE);
    if (matches && matches.length > 0) {
      const uniqueCount = new Set(matches.map((m) => m.toLowerCase())).size;
      score += Math.min(4, uniqueCount) * 4;
    }
    if (score > bestScore) {
      bestScore = score;
      bestText = candidate;
    }
  }

  return bestText;
}
