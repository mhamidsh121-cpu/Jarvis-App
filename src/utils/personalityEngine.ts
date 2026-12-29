/**
 * Configurable AI Personalities & Response Style Engine (Section 1 & Section 14).
 * Pure TypeScript (Node 22 ESM compatible) so both server.ts and the browser UI
 * share identical presets, voice command parsers, and prompt instructions.
 */

export type AssistantPersonalityId =
  | 'professional'
  | 'friendly'
  | 'technical'
  | 'secretary'
  | 'news'
  | 'study'
  | 'productivity';

export type ResponseStyleMode = 'normal' | 'short' | 'detailed' | 'silent';

export interface PersonalityPreset {
  id: AssistantPersonalityId;
  label: string;
  shortDesc: string;
  promptDirective: string;
}

export const PERSONALITY_PRESETS: PersonalityPreset[] = [
  {
    id: 'professional',
    label: 'Professional Assistant',
    shortDesc: 'Calm, sharp, executive JARVIS tone',
    promptDirective:
      'Adopt a calm, composed, intelligent professional personal-assistant persona. Be clear, courteous, accurate, and action-oriented.',
  },
  {
    id: 'friendly',
    label: 'Friendly Assistant',
    shortDesc: 'Warm, approachable, conversational',
    promptDirective:
      'Adopt a warm, friendly, encouraging conversational tone while remaining respectful, helpful, and accurate.',
  },
  {
    id: 'technical',
    label: 'Technical Assistant',
    shortDesc: 'Precise engineering & coding depth',
    promptDirective:
      'Adopt a senior technical-engineer persona. Be structured, precise, and technically accurate with concrete steps, commands, or trade-offs.',
  },
  {
    id: 'secretary',
    label: 'Personal Secretary',
    shortDesc: 'Schedules, briefings, priorities & follow-ups',
    promptDirective:
      'Act as a proactive executive personal secretary. Prioritize schedules, reminders, meetings, deadlines, action items, and clear next steps.',
  },
  {
    id: 'news',
    label: 'News Assistant',
    shortDesc: 'Objective headlines & fact-checked summaries',
    promptDirective:
      'Act as a concise, objective news anchor and research briefer. Highlight key verified facts, dates, and sources neutrally.',
  },
  {
    id: 'study',
    label: 'Study Assistant',
    shortDesc: 'Step-by-step tutor & concept clarity',
    promptDirective:
      'Act as an encouraging step-by-step study tutor. Explain concepts clearly with simple examples and check understanding without overwhelming the learner.',
  },
  {
    id: 'productivity',
    label: 'Productivity Assistant',
    shortDesc: 'Goal-focused execution & time-blocking',
    promptDirective:
      'Act as a high-focus productivity coach. Break goals into small actionable steps, minimize fluff, and help prioritize high-impact work.',
  },
];

export function isValidPersonality(val: unknown): val is AssistantPersonalityId {
  return PERSONALITY_PRESETS.some((p) => p.id === val);
}

export function isValidResponseStyle(val: unknown): val is ResponseStyleMode {
  return val === 'normal' || val === 'short' || val === 'detailed' || val === 'silent';
}

export function getPersonalityPreset(id: AssistantPersonalityId): PersonalityPreset {
  return (
    PERSONALITY_PRESETS.find((p) => p.id === id) || PERSONALITY_PRESETS[0]
  );
}

/**
 * Generates concise system-prompt guidance for the active personality & response length/style.
 */
export function buildPersonalityPromptSection(
  personality: AssistantPersonalityId = 'professional',
  responseStyle: ResponseStyleMode = 'normal'
): string {
  const preset = getPersonalityPreset(personality);
  let styleRule =
    'Keep spoken answers clear and concise (2-4 natural sentences unless more detail is explicitly needed).';
  if (responseStyle === 'short') {
    styleRule =
      'SHORT-ANSWER MODE ACTIVE: Reply in 1-2 crisp, direct sentences maximum. Zero filler or preamble.';
  } else if (responseStyle === 'detailed') {
    styleRule =
      'DETAILED-ANSWER MODE ACTIVE: Provide a thorough, well-structured explanation covering key details, steps, and reasoning clearly.';
  } else if (responseStyle === 'silent') {
    styleRule =
      'SILENT TEXT MODE ACTIVE: Keep the text reply clean, well-formatted, and concise for reading on screen.';
  }

  return `ACTIVE PERSONALITY (${preset.label}): ${preset.promptDirective}\nRESPONSE STYLE: ${styleRule}`;
}

export interface ParsedPersonalityCommand {
  personality?: AssistantPersonalityId;
  responseStyle?: ResponseStyleMode;
  label: string;
}

/**
 * Parses voice commands to switch AI personality or response mode at 0ms.
 * Examples:
 * - "technical assistant mode on karo"
 * - "study assistant bano"
 * - "short answer mode on"
 * - "detailed answer mode"
 * - "silent mode on karo" / "silent mode off"
 */
export function parsePersonalityVoiceCommand(
  rawText: string
): ParsedPersonalityCommand | null {
  const lower = rawText.trim().toLowerCase();
  if (!lower) return null;

  // Must mention mode / assistant / personality / style / bano / switch / set
  const hasModeIntent =
    /(?:mode|personality|assistant|style|bano|ban\s+jao|switch|set|karo|kar\s*do|on|off|active)/i.test(
      lower
    );
  if (!hasModeIntent) return null;

  // Response styles first
  if (/(?:short\s+answer|chhota\s+jawab|mukhtasar|brief\s+mode|short\s+mode)/i.test(lower)) {
    return {responseStyle: 'short', label: 'Short-Answer Mode'};
  }
  if (/(?:detailed\s+answer|detail\s+mode|tafseel|tafsil|long\s+answer|detailed\s+mode)/i.test(lower)) {
    return {responseStyle: 'detailed', label: 'Detailed-Answer Mode'};
  }
  if (/(?:normal\s+answer|normal\s+mode|default\s+style)/i.test(lower)) {
    return {responseStyle: 'normal', label: 'Normal Response Mode'};
  }
  if (
    /(?:assistant\s+silent|jarvis\s+silent|silent\s+reply|text\s+only\s+mode|mute\s+voice\s+mode)/i.test(
      lower
    )
  ) {
    const off = /\b(?:off|band|disable)\b/i.test(lower);
    return {
      responseStyle: off ? 'normal' : 'silent',
      label: off ? 'Voice Reply Restored' : 'Silent Mode',
    };
  }

  // Personalities
  if (/(?:professional\s+(?:mode|assistant|personality))/i.test(lower)) {
    return {personality: 'professional', label: 'Professional Assistant'};
  }
  if (/(?:friendly\s+(?:mode|assistant|personality)|dostana)/i.test(lower)) {
    return {personality: 'friendly', label: 'Friendly Assistant'};
  }
  if (/(?:technical\s+(?:mode|assistant|personality)|developer\s+mode|coding\s+assistant)/i.test(lower)) {
    return {personality: 'technical', label: 'Technical Assistant'};
  }
  if (/(?:personal\s+secretary|secretary\s+(?:mode|assistant|personality))/i.test(lower)) {
    return {personality: 'secretary', label: 'Personal Secretary'};
  }
  if (/(?:news\s+(?:mode|assistant|personality)|khabar\s+assistant)/i.test(lower)) {
    return {personality: 'news', label: 'News Assistant'};
  }
  if (/(?:study\s+(?:mode|assistant|personality)|tutor\s+mode|parhai\s+assistant)/i.test(lower)) {
    return {personality: 'study', label: 'Study Assistant'};
  }
  if (/(?:productivity\s+(?:mode|assistant|personality)|focus\s+assistant)/i.test(lower)) {
    return {personality: 'productivity', label: 'Productivity Assistant'};
  }

  return null;
}
