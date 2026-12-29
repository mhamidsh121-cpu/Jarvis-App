import {LanguageMode} from '../types';

export interface VoiceLike {
  name: string;
  lang: string;
  localService?: boolean;
}

const MALE_KEYWORDS = [
  'male',
  'david',
  'mark',
  'guy',
  'ryan',
  'george',
  'daniel',
  'rishi',
  'prabhat',
  'madhur',
  'asad',
  'salman',
  'alex',
  'aaron',
  'arthur',
  'oliver',
  'james',
  'thomas',
  'reed',
  'fred',
  'christopher',
  'eric',
  'roger',
  'andrew',
  'brian',
  'william',
  'en-gb-x-gbd',
  'en-gb-x-rjs',
  'en-us-x-iom',
  'en-us-x-iob',
  'en-in-x-ene',
  'ur-pk-x-cfm',
];

const FEMALE_KEYWORDS = [
  'female',
  'samantha',
  'zira',
  'victoria',
  'karen',
  'moira',
  'tessa',
  'heera',
  'neerja',
  'aria',
  'jenny',
  'sonia',
  'libby',
  'uzma',
  'swara',
  'lekha',
  'susan',
  'hazel',
  'catherine',
  'allison',
  'ava',
  'sara',
  'nicky',
  'kathy',
  'en-gb-x-gba',
  'en-us-x-sfg',
];

export function scoreMaleVoice(voice: VoiceLike, language: LanguageMode): number {
  const name = voice.name.toLowerCase();
  const lang = voice.lang.toLowerCase();
  let score = 0;

  // Strongly prefer explicit male voices
  if (MALE_KEYWORDS.some((kw) => name.includes(kw))) {
    score += 100;
  }
  // Strongly penalize explicit female voices
  if (FEMALE_KEYWORDS.some((kw) => name.includes(kw))) {
    score -= 90;
  }

  // Prefer natural neural / online / British J.A.R.V.I.S. male voices
  if (name.includes('natural') || name.includes('online')) score += 25;
  if (voice.localService) score += 8;
  if (name.includes('google uk english male')) score += 60;
  if (
    name.includes('daniel') ||
    name.includes('arthur') ||
    name.includes('oliver') ||
    name.includes('george') ||
    name.includes('ryan') ||
    name.includes('en-gb-x-gbd') ||
    name.includes('en-gb-x-rjs')
  ) {
    score += 48;
  }
  if (name.includes('prabhat') || name.includes('asad') || name.includes('rishi')) {
    score += 35;
  }
  if (name.includes('guy')) {
    score += 30;
  }

  // Language match bonus (keep refined British male cadence strong for Roman Urdu & English)
  if (language === 'urdu') {
    if (lang.startsWith('ur')) score += 60;
    else if (lang.startsWith('hi')) score += 35;
    else if (lang.startsWith('en-gb')) score += 26;
    else if (lang === 'en-in') score += 20;
  } else if (language === 'hindi') {
    if (lang.startsWith('hi')) score += 65;
    else if (lang === 'en-in') score += 35;
    else if (lang.startsWith('ur')) score += 25;
  } else if (language === 'punjabi') {
    if (lang.startsWith('pa')) score += 60;
    else if (lang.startsWith('ur')) score += 45;
    else if (lang === 'en-in') score += 42;
    else if (lang.startsWith('hi')) score += 30;
    else if (lang.startsWith('en-gb')) score += 32;
  } else if (language === 'roman-urdu') {
    if (lang.startsWith('en-gb')) score += 48;
    else if (lang === 'en-in') score += 42;
    else if (lang.startsWith('en-us')) score += 30;
    else if (lang.startsWith('hi') || lang.startsWith('ur')) score += 25;
  } else {
    if (lang.startsWith('en-gb')) score += 58;
    else if (lang.startsWith('en-us')) score += 42;
    else if (lang.startsWith('en')) score += 30;
  }

  return score;
}

export function pickBestMaleVoice<T extends VoiceLike>(
  voices: T[],
  language: LanguageMode
): {voice: T | null; pitch: number; rate: number; isKnownMale: boolean} {
  if (!voices || voices.length === 0) {
    return {voice: null, pitch: 1.0, rate: 1.0, isKnownMale: false};
  }

  let best: T | null = null;
  let bestScore = -Infinity;

  for (const v of voices) {
    const s = scoreMaleVoice(v, language);
    if (s > bestScore) {
      bestScore = s;
      best = v;
    }
  }

  const isKnownMale = best
    ? MALE_KEYWORDS.some((kw) => best!.name.toLowerCase().includes(kw))
    : false;

  return {
    voice: best,
    // Keep pitch & rate strictly at 1.0 — Android/Chrome TTS engines introduce metallic
    // vocoder phase artifacts whenever pitch deviates from 1.0!
    pitch: 1.0,
    rate: 1.0,
    isKnownMale,
  };
}
