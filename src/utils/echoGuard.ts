/**
 * Pure voice-loop safety guards:
 *  - Barge-in / speech interruption ("Stop", "Jarvis stop", "Ruk jao", "Chup")
 *  - Conversation Sleep Mode commands ("Go to sleep", "Stop listening", "Good night Jarvis")
 *  - Self-echo rejection so Jarvis never treats its own TTS output as a user command
 *  - Unclear/empty transcript detection so Jarvis asks the user to repeat
 */

function normalizeWords(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .split(' ')
    .filter((w) => w.length >= 2);
}

/**
 * Returns true if the user wants Jarvis to immediately stop speaking (voice interruption / barge-in).
 */
export function isInterruptCommand(rawText: string, customWakeWord = 'Jarvis'): boolean {
  const cleaned = rawText
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return false;

  const custom = customWakeWord
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
    .trim();

  // Strip optional wake word prefix ("jarvis stop", "hey jarvis chup")
  const wakePrefixRe = new RegExp(
    `^(?:hey\\s+|ok\\s+|okay\\s+)?(?:jarvis|jervis|jarves|جاروس|जार्विस|ਜਾਰਵਿਸ${
      custom && custom.length >= 3 && custom !== 'jarvis' ? `|${custom}` : ''
    })\\s+`,
    'i'
  );
  const withoutWake = cleaned.replace(wakePrefixRe, '').trim();

  const candidates = [cleaned, withoutWake].filter(Boolean);
  const interruptPatterns = [
    /^(?:stop|stop speaking|stop talking|be quiet|quiet|shut up|silence|cancel|never ?mind|enough)$/,
    /^(?:ruk|ruko|ruk jao|chup|chup ho jao|chup kar|chup karo|bas|bas kar|bas karo|band kar|band karo|bolna band kar|bolna band karo|khamosh)$/,
    /^(?:रुक|रुको|रुक जाओ|चुप|चुप हो जाओ|बस करो|बंद करो|बोलना बंद करो)$/,
    /^(?:رک|رکو|رک جاؤ|چپ|چپ ہو جاؤ|بس کرو|بند کرو|بولنا بند کرو|خاموش)$/,
    /^(?:ਰੁਕ|ਰੁਕੋ|ਚੁੱਪ|ਬੱਸ ਕਰੋ|ਬੰਦ ਕਰੋ)$/,
  ];

  return candidates.some((c) => interruptPatterns.some((re) => re.test(c)));
}

/**
 * Returns true if the user explicitly wants Jarvis to exit ACTIVE MODE and return to SLEEP MODE.
 */
export function isSleepCommand(rawText: string, customWakeWord = 'Jarvis'): boolean {
  const cleaned = rawText
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return false;

  const custom = customWakeWord
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
    .trim();

  const wakePattern = `(?:jarvis|jervis|jarves|جاروس|जार्विस|ਜਾਰਵਿਸ${
    custom && custom.length >= 3 && custom !== 'jarvis' ? `|${custom}` : ''
  })`;

  const withoutWake = cleaned
    .replace(new RegExp(`^(?:hey\\s+|ok\\s+|okay\\s+)?${wakePattern}\\s+`, 'i'), '')
    .replace(new RegExp(`\\s+${wakePattern}$`, 'i'), '')
    .trim();

  const candidates = [cleaned, withoutWake].filter(Boolean);

  const sleepPatterns = [
    /^(?:go to sleep|sleep now|sleep mode|enter sleep mode|standby mode|go on standby|that s all|thats all|done for now|ok bye|bye|goodbye)$/,
    /^(?:stop listening|stop active listening|pause listening|don t listen|do not listen)$/,
    /^(?:good ?night|good night|shab bakhair|shubh ratri)$/,
    /^(?:so jao|so ja|so jao ab|sunna band karo|sunna band kar do|sunna band kar|ab so jao|aaram karo|aram karo|sleep kar do|inactive ho jao|bas itna hi|bas ho gaya|shukriya|thanks|thank you)$/,
    /^(?:سو جاؤ|سو جا|سننا بند کرو|سننا بند کر دو|شب بخیر|آرام کرو|بس اتنا ہی|بس ہو گیا|شکریہ)$/,
    /^(?:सो जाओ|सो जा|सुनना बंद करो|सुनना बंद कर दो|शुभ रात्रि|स्लीप मोड|बस इतना ही|धन्यवाद)$/,
    /^(?:ਸੌਂ ਜਾਓ|ਸੁਣਨਾ ਬੰਦ ਕਰੋ|ਸਲੀਪ ਮੋਡ|ਬੱਸ ਇੰਨਾ ਹੀ|ਧੰਨਵਾਦ)$/,
  ];

  return candidates.some((c) => sleepPatterns.some((re) => re.test(c)));
}

/**
 * Detects whether a recognized speech transcript is likely Jarvis's own TTS speaker output
 * leaking back into the microphone.
 *
 * Only runs when Jarvis is currently speaking or finished speaking within the echo window.
 */
export function isLikelySelfEcho(
  transcript: string,
  lastSpokenText: string,
  withinEchoWindow = true
): boolean {
  if (!withinEchoWindow) return false;
  const heard = transcript.trim().toLowerCase();
  const spoken = lastSpokenText.trim().toLowerCase();
  if (!heard || !spoken) return false;

  // Never suppress an explicit barge-in stop command
  if (isInterruptCommand(heard)) return false;

  const heardWords = normalizeWords(heard);
  const spokenWords = normalizeWords(spoken);
  if (heardWords.length === 0 || spokenWords.length === 0) return false;

  // Exact or near-exact substring echo (for short acknowledgements like "yes i'm listening")
  const normHeard = heardWords.join(' ');
  const normSpoken = spokenWords.join(' ');
  if (normHeard.length >= 4 && normSpoken.includes(normHeard)) {
    return true;
  }

  // Known Jarvis acknowledgement phrases that commonly echo back right after wake
  const ackPhrases = [
    'yes i m listening',
    'yes im listening',
    'yes sir i m listening',
    'ji farmaiye',
    'ji sun raha hoon',
    'haan ji bolo',
    'जी बोलिए मैं सुन रहा हूं',
    'جی فرمائیے',
  ];
  if (ackPhrases.some((p) => normHeard === p || (normHeard.length >= 6 && p.includes(normHeard)))) {
    return true;
  }

  // Word-overlap ratio check
  const spokenSet = new Set(spokenWords);
  let overlap = 0;
  for (const w of heardWords) {
    if (spokenSet.has(w)) {
      overlap += 1;
    } else if (w.length >= 4) {
      // Allow prefix match for clipped TTS audio
      for (const sw of spokenSet) {
        if (sw.length >= 4 && (sw.startsWith(w) || w.startsWith(sw))) {
          overlap += 0.8;
          break;
        }
      }
    }
  }

  const ratio = overlap / heardWords.length;
  // Short 1-2 word echo requires stronger match; longer echo requires >= 62% overlap
  // so legitimate follow-up questions reusing 1-2 topic words (e.g. "Lahore", "kal") are NEVER dropped!
  if (heardWords.length <= 2) {
    return ratio >= 0.8;
  }
  return ratio >= 0.62;
}

/**
 * Returns true if a captured transcript is too short/garbled/meaningless to execute,
 * meaning Jarvis should politely ask the user to repeat it.
 */
export function isUnclearTranscript(rawText: string): boolean {
  const trimmed = rawText.trim();
  if (!trimmed) return true;

  // Reject pure audio-model hallucinations like "00:00", "[silence]", "(music)"
  if (
    /^(?:\d{1,2}:\d{2}(?::\d{2})?)$/.test(trimmed) ||
    /^[\[(]\s*(?:silence|inaudible|no\s*speech|blank_audio|music|noise|background\s*noise)\s*[\])]$/i.test(
      trimmed
    )
  ) {
    return true;
  }

  const cleaned = trimmed
    .replace(/[^\p{L}\p{M}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleaned) return true;
  // Single non-numeric character or pure filler sounds
  if (cleaned.length <= 1 && !/^\d$/.test(cleaned)) return true;
  if (/^(?:uh+|um+|hmm+|hm+|ah+|eh+|oh+|mm+|aa+|हम्म|ہمم)$/i.test(cleaned)) {
    return true;
  }
  return false;
}
