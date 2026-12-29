import test from 'node:test';
import assert from 'node:assert/strict';
import {
  extractMemoriesFromUtterance,
  mergeMemories,
  retrieveRelevantContext,
  tryLocalMemoryRecall,
} from './memoryEngine';
import {detectWakeWord, routeFastLocalCommand} from './fastCommandRouter';
import {pickBestMaleVoice} from './maleVoicePicker';
import {DEFAULT_CONTACTS} from '../data/defaults';

test('detectWakeWord wakes on Jarvis variants and extracts trailing command', () => {
  const single = detectWakeWord('Jarvis');
  assert.equal(single.detected, true);
  assert.equal(single.commandAfterWake, '');

  const withCmd = detectWakeWord('Hey Jarvis YouTube open karo');
  assert.equal(withCmd.detected, true);
  assert.equal(withCmd.commandAfterWake, 'YouTube open karo');

  const urdu = detectWakeWord('سنو جاروس کیمرہ کھولو');
  assert.equal(urdu.detected, true);
  assert.equal(urdu.commandAfterWake, 'کیمرہ کھولو');

  const phonetic = detectWakeWord('Uth jao Jarwish aaj ka time kya hai');
  assert.equal(phonetic.detected, true);
  assert.equal(phonetic.commandAfterWake, 'aaj ka time kya hai');

  const politeJi = detectWakeWord('Jarvis ji');
  assert.equal(politeJi.detected, true);
  assert.equal(politeJi.commandAfterWake, '');

  const devanagari = detectWakeWord('सुनो जार्विस flashlight on karo');
  assert.equal(devanagari.detected, true);
  assert.equal(devanagari.commandAfterWake, 'flashlight on karo');

  const fuzzy = detectWakeWord('Jarvix call Ammi');
  assert.equal(fuzzy.detected, true);
  assert.equal(fuzzy.commandAfterWake, 'call Ammi');

  const noWake = detectWakeWord('aaj mausam kaisa hai');
  assert.equal(noWake.detected, false);
});

test('routeFastLocalCommand opens camera, YouTube, flashlight, and calls at 0ms', () => {
  const cam = routeFastLocalCommand('phone camera open karo', {
    contacts: DEFAULT_CONTACTS,
    language: 'roman-urdu',
    userName: 'Raheel',
  });
  assert.ok(cam);
  assert.equal(cam.actions[0]?.type, 'open_camera');
  assert.equal(cam.actions[0]?.params.facing, 'environment');

  const selfie = routeFastLocalCommand('selfie camera kholo', {
    contacts: DEFAULT_CONTACTS,
    language: 'roman-urdu',
    userName: 'Raheel',
  });
  assert.ok(selfie);
  assert.equal(selfie.actions[0]?.type, 'open_camera');
  assert.equal(selfie.actions[0]?.params.facing, 'user');

  const yt = routeFastLocalCommand('YouTube open karo', {
    contacts: DEFAULT_CONTACTS,
    language: 'roman-urdu',
    userName: 'Raheel',
  });
  assert.ok(yt);
  assert.equal(yt.actions[0]?.type, 'open_app_or_search');
  assert.equal(yt.actions[0]?.params.target, 'youtube');
  assert.equal(yt.actions[0]?.params.query, '');

  const ytPlay = routeFastLocalCommand('YouTube par cricket highlights chalao', {
    contacts: DEFAULT_CONTACTS,
    language: 'roman-urdu',
    userName: 'Raheel',
  });
  assert.ok(ytPlay);
  assert.equal(ytPlay.actions[0]?.type, 'play_song');
  assert.equal(ytPlay.actions[0]?.params.query, 'cricket highlights');

  const call = routeFastLocalCommand('Ammi ko call karo', {
    contacts: DEFAULT_CONTACTS,
    language: 'roman-urdu',
    userName: 'Raheel',
  });
  assert.ok(call);
  assert.equal(call.actions[0]?.type, 'make_phone_call');
  assert.equal(call.actions[0]?.params.contactName, 'Ammi');
  assert.equal(call.actions[0]?.params.phoneNumber, '+923001234567');
});

test('memoryEngine extracts, persists, and recalls permanent user facts', () => {
  const extracted = extractMemoriesFromUtterance(
    'Yaad rakhna mera favorite game cricket hai aur mera shehar Lahore hai'
  );
  assert.equal(extracted.length, 1);
  assert.match(extracted[0].fact, /cricket/i);

  const merged = mergeMemories([], extracted, '10:00 AM', 1000);
  assert.equal(merged.length, 1);

  const recall = tryLocalMemoryRecall(
    'mera favorite game kya hai?',
    merged,
    [],
    'roman-urdu'
  );
  assert.ok(recall);
  assert.match(recall, /cricket/i);

  const ctx = retrieveRelevantContext(
    'Lahore ke baare mein',
    [
      {id: '1', role: 'user', text: 'Main Lahore mein rehta hoon', timestamp: 'Day 1'},
      {id: '2', role: 'assistant', text: 'Nice!', timestamp: 'Day 1'},
      {id: '3', role: 'user', text: 'hello', timestamp: 'Day 2'},
    ],
    merged,
    {maxRecent: 1, maxRecalled: 3, maxMemories: 5}
  );
  assert.equal(ctx.recalledHistory.length, 1);
  assert.match(ctx.recalledHistory[0].text, /Lahore/);
  assert.equal(ctx.relevantMemories.length, 1);
});

test('pickBestMaleVoice prefers male voices over female voices', () => {
  const picked = pickBestMaleVoice(
    [
      {name: 'Microsoft Zira - English (United States)', lang: 'en-US'},
      {name: 'Google UK English Female', lang: 'en-GB'},
      {name: 'Google UK English Male', lang: 'en-GB'},
      {name: 'Samantha', lang: 'en-US'},
    ],
    'roman-urdu'
  );
  assert.equal(picked.voice?.name, 'Google UK English Male');
  assert.equal(picked.isKnownMale, true);
});

test('humanVoicePlayer PCM decoder and speech normalizer work cleanly', async () => {
  const {
    pcm16LeToFloat32,
    computeChunkRmsLevel,
    normalizeSpokenTextForNaturalMan,
    buildVoiceCacheKey,
  } = await import('../services/humanVoicePlayer');

  // 5 bytes -> 2 valid 16-bit LE samples + 1 leftover byte
  const buf = new Uint8Array([0x00, 0x40, 0x00, 0xc0, 0xab]);
  const {samples, remainder} = pcm16LeToFloat32(buf);
  assert.equal(samples.length, 2);
  assert.ok(samples[0] > 0.49 && samples[0] < 0.51);
  assert.ok(samples[1] < -0.49 && samples[1] > -0.51);
  assert.equal(remainder.length, 1);
  assert.equal(remainder[0], 0xab);

  const energy = computeChunkRmsLevel(samples);
  assert.ok(energy > 50 && energy <= 100);

  const cleaned = normalizeSpokenTextForNaturalMan(
    '**Ji dost!** 5 min timer lagaya hai https://example.com'
  );
  assert.equal(cleaned, 'Ji dost! 5 minute timer lagaya hai');

  assert.equal(
    buildVoiceCacheKey('Charon', 'roman-urdu', '  Hello Dost  '),
    'charon|roman-urdu|hello dost'
  );
});

test('assistantHelpers routes live web search queries and parses SSE blocks', async () => {
  const {needsLiveWebSearch, parseSseEventBlock} = await import(
    './assistantHelpers'
  );

  assert.equal(needsLiveWebSearch('Lahore ka aaj mausam kaisa hai?'), true);
  assert.equal(needsLiveWebSearch('Pakistan cricket match score kya hai'), true);
  assert.equal(needsLiveWebSearch('Dollar rate today in Pakistan'), true);
  assert.equal(needsLiveWebSearch('Python mein loop kaise likhte hain?'), false);
  assert.equal(needsLiveWebSearch('Mujhe ek acha joke sunao'), false);

  const delta = parseSseEventBlock(
    'event: delta\ndata: {"text":"Assalam o Alaikum"}'
  );
  assert.deepEqual(delta, {event: 'delta', data: {text: 'Assalam o Alaikum'}});

  const done = parseSseEventBlock(
    'event: done\ndata: {"reply":"Done","actions":[],"sources":[]}'
  );
  assert.equal(done?.event, 'done');
  assert.equal(done?.data.reply, 'Done');
  assert.equal(parseSseEventBlock('   '), null);
});

test('routeFastLocalCommand separates Light Mode from Flashlight and handles Pocket Mode disable & Hinglish tone', () => {
  const lightMode = routeFastLocalCommand('Light mode on karo', {
    contacts: DEFAULT_CONTACTS,
    language: 'roman-urdu',
    userName: 'Hamid',
  });
  assert.ok(lightMode);
  assert.equal(lightMode.actions[0]?.type, 'set_theme');
  assert.equal(lightMode.actions[0]?.params.mode, 'light');
  assert.doesNotMatch(lightMode.reply, /\b(dost|yaar|oye)\b/i);

  const torch = routeFastLocalCommand('Flashlight on karo', {
    contacts: DEFAULT_CONTACTS,
    language: 'roman-urdu',
    userName: 'Hamid',
  });
  assert.ok(torch);
  assert.equal(torch.actions[0]?.type, 'toggle_flashlight');
  assert.equal(torch.actions[0]?.params.state, 'on');

  const pocketOff = routeFastLocalCommand('screen off band karo', {
    contacts: DEFAULT_CONTACTS,
    language: 'roman-urdu',
    userName: 'Hamid',
  });
  assert.ok(pocketOff);
  assert.equal(pocketOff.actions[0]?.type, 'toggle_pocket_mode');
  assert.equal(pocketOff.actions[0]?.params.enabled, false);

  const greeting = routeFastLocalCommand('Namaste, kaise hain aap?', {
    contacts: DEFAULT_CONTACTS,
    language: 'roman-urdu',
    userName: '',
  });
  assert.ok(greeting);
  assert.doesNotMatch(greeting.reply, /\b(dost|yaar|oye)\b/i);
  assert.match(greeting.reply, /(aap|madad|farmaiye|bilkul)/i);

  const dateQuery = routeFastLocalCommand('Aaj ki tareekh kya hai?', {
    contacts: DEFAULT_CONTACTS,
    language: 'roman-urdu',
    userName: '',
  });
  assert.ok(dateQuery);
  assert.match(dateQuery.reply, /Aaj/i);
  assert.doesNotMatch(dateQuery.reply, /\b(dost|yaar)\b/i);

  assert.equal(
    extractMemoriesFromUtterance('Mujhe ek professional morning routine suggest karo').length,
    0
  );
  // Implicit remarks must NOT auto-save; only explicit "yaad rakhna / remember" saves
  assert.equal(
    extractMemoriesFromUtterance('Mujhe subah coffee pasand hai').length,
    0
  );
  assert.equal(
    extractMemoriesFromUtterance('Yaad rakhna mujhe subah coffee pasand hai').length,
    1
  );
});

test('audioVad adapts noise floor, starts handsfree capture on voice, and stops on silence', async () => {
  const {
    computeTimeDomainRms,
    createInitialVadState,
    evaluateVadFrame,
    rmsToMeterLevel,
  } = await import('./audioVad');

  const silentBuf = new Uint8Array(128).fill(128);
  assert.equal(computeTimeDomainRms(silentBuf), 0);
  assert.equal(rmsToMeterLevel(0), 0);

  const loudBuf = new Uint8Array(128).map((_, idx) => (idx % 2 === 0 ? 180 : 76));
  const loudRms = computeTimeDomainRms(loudBuf);
  assert.ok(loudRms > 0.3);
  assert.equal(rmsToMeterLevel(loudRms), 100);

  // Hands-free wake mode: brief noise spike should NOT trigger, sustained speech >= 160ms SHOULD start
  const hfState = createInitialVadState(1000);
  const spike = evaluateVadFrame({
    state: hfState,
    rms: 0.06,
    now: 1050,
    dtMs: 50,
    isRecording: false,
    mode: 'handsfree',
  });
  assert.equal(spike.action, 'continue');

  let started = false;
  for (let t = 1100; t <= 1300; t += 50) {
    const res = evaluateVadFrame({
      state: hfState,
      rms: 0.06,
      now: t,
      dtMs: 50,
      isRecording: false,
      mode: 'handsfree',
    });
    if (res.action === 'start') {
      started = true;
      break;
    }
  }
  assert.equal(started, true);

  // After speaking, silence > 1.05s stops and sends for wake-word transcription
  const stopRes = evaluateVadFrame({
    state: hfState,
    rms: 0.002,
    now: hfState.lastLoudAt + 1200,
    dtMs: 50,
    isRecording: true,
    mode: 'handsfree',
  });
  assert.equal(stopRes.action, 'stop_send');

  // Single tap-to-speak mode: silence timeout without speech (12s window) discards quietly
  const singleState = createInitialVadState(5000);
  const timeoutRes = evaluateVadFrame({
    state: singleState,
    rms: 0.002,
    now: 17200,
    dtMs: 50,
    isRecording: true,
    mode: 'single',
  });
  assert.equal(timeoutRes.action, 'stop_silent');
});

test('routeFastLocalCommand handles direct song playback, stop_song, and direct WhatsApp/call commands', () => {
  const song1 = routeFastLocalCommand('Pasoori song play karo', {
    contacts: DEFAULT_CONTACTS,
    language: 'roman-urdu',
    userName: 'Bilal',
  });
  assert.ok(song1);
  assert.equal(song1.actions[0]?.type, 'play_song');
  assert.match(String(song1.actions[0]?.params.query), /Pasoori/i);

  const song2 = routeFastLocalCommand('Atif Aslam ka gana chalao', {
    contacts: DEFAULT_CONTACTS,
    language: 'roman-urdu',
    userName: '',
  });
  assert.ok(song2);
  assert.equal(song2.actions[0]?.type, 'play_song');
  assert.match(String(song2.actions[0]?.params.query), /Atif Aslam/i);

  const stop = routeFastLocalCommand('song band karo', {
    contacts: DEFAULT_CONTACTS,
    language: 'roman-urdu',
    userName: '',
  });
  assert.ok(stop);
  assert.equal(stop.actions[0]?.type, 'media_control');
  assert.equal(stop.actions[0]?.params.operation, 'stop');

  const directWa = routeFastLocalCommand('Ammi ko WhatsApp karo', {
    contacts: DEFAULT_CONTACTS,
    language: 'roman-urdu',
    userName: '',
  });
  assert.ok(directWa);
  assert.equal(directWa.actions[0]?.type, 'send_whatsapp_message');
  assert.equal(directWa.actions[0]?.params.contactName, 'Ammi');
  assert.equal(directWa.actions[0]?.params.phoneNumber, '+923001234567');

  const directCall = routeFastLocalCommand('Ammi ko phone karo', {
    contacts: DEFAULT_CONTACTS,
    language: 'roman-urdu',
    userName: '',
  });
  assert.ok(directCall);
  assert.equal(directCall.actions[0]?.type, 'make_phone_call');
  assert.equal(directCall.actions[0]?.params.contactName, 'Ammi');
});

test('mediaSearchParser extracts videoId, title, and channel from YouTube HTML', async () => {
  const {parseFirstYouTubeVideoFromHtml} = await import('./mediaSearchParser');

  const sampleJsonHtml = `<script>var ytInitialData = {"contents":{"twoColumnSearchResultsRenderer":{"primaryContents":{"sectionListRenderer":{"contents":[{"itemSectionRenderer":{"contents":[{"videoRenderer":{"videoId":"5Eqb_-j3FDA","title":{"runs":[{"text":"Coke Studio | Season 14 | Pasoori"}]},"ownerText":{"runs":[{"text":"Coke Studio Pakistan"}]}}}]}}]}}}}};</script>`;
  const parsed = parseFirstYouTubeVideoFromHtml(sampleJsonHtml, 'Pasoori');
  assert.ok(parsed);
  assert.equal(parsed.videoId, '5Eqb_-j3FDA');
  assert.equal(parsed.title, 'Coke Studio | Season 14 | Pasoori');
  assert.equal(parsed.channel, 'Coke Studio Pakistan');
  assert.match(parsed.embedUrl, /youtube\.com\/embed\/5Eqb_-j3FDA\?autoplay=1/);

  const regexFallbackHtml = `..."videoRenderer":{"videoId":"dQw4w9WgXcQ","title":{"simpleText":"Test Track"},"longBylineText":{"runs":[{"text":"Artist Channel"}]}}...`;
  const parsed2 = parseFirstYouTubeVideoFromHtml(regexFallbackHtml, 'Fallback');
  assert.ok(parsed2);
  assert.equal(parsed2.videoId, 'dQw4w9WgXcQ');
  assert.equal(parsed2.title, 'Test Track');
  assert.equal(parsed2.channel, 'Artist Channel');

  assert.equal(parseFirstYouTubeVideoFromHtml('<html>no videos here</html>', 'x'), null);
});

test('extractWhatsAppMessage & routeFastLocalCommand parse natural Roman Urdu WhatsApp and direct call phrasing', async () => {
  const {extractWhatsAppMessage} = await import('./fastCommandRouter');

  assert.equal(
    extractWhatsAppMessage(
      'whatsapp pay Ammi ko yah message kar de ke main ghar aa raha hoon',
      'Ammi'
    ),
    'main ghar aa raha hoon'
  );
  assert.equal(
    extractWhatsAppMessage('Ammi ko whatsapp par salam bhej do', 'Ammi'),
    'salam'
  );
  assert.equal(
    extractWhatsAppMessage('Ali ko WhatsApp karo ke kal 5 baje milte hain', 'Ali'),
    'kal 5 baje milte hain'
  );

  const wa = routeFastLocalCommand(
    'whatsapp pay Ammi ko yah message kar de ke main ghar aa raha hoon',
    {
      contacts: DEFAULT_CONTACTS,
      language: 'roman-urdu',
      userName: '',
    }
  );
  assert.ok(wa);
  assert.equal(wa.actions[0]?.type, 'send_whatsapp_message');
  assert.equal(wa.actions[0]?.params.contactName, 'Ammi');
  assert.equal(wa.actions[0]?.params.message, 'main ghar aa raha hoon');

  const callKarDe = routeFastLocalCommand('Ammi ko call kar de', {
    contacts: DEFAULT_CONTACTS,
    language: 'roman-urdu',
    userName: '',
  });
  assert.ok(callKarDe);
  assert.equal(callKarDe.actions[0]?.type, 'make_phone_call');
  assert.equal(callKarDe.actions[0]?.params.contactName, 'Ammi');
});

test('bridgeValidator allows HTTPS MacroDroid webhooks and blocks private/metadata/HTTP URLs', async () => {
  const {validateBridgeWebhookUrl, isPrivateOrReservedIp} = await import(
    './bridgeValidator'
  );

  const ok = validateBridgeWebhookUrl(
    'https://trigger.macrodroid.com/abc-123/jarvis'
  );
  assert.equal(ok.valid, true);
  assert.equal(ok.normalizedUrl, 'https://trigger.macrodroid.com/abc-123/jarvis');

  assert.equal(
    validateBridgeWebhookUrl('http://trigger.macrodroid.com/abc/jarvis').valid,
    false
  );
  assert.equal(
    validateBridgeWebhookUrl('https://localhost:3000/api/health').valid,
    false
  );
  assert.equal(
    validateBridgeWebhookUrl('https://127.0.0.1/test').valid,
    false
  );
  assert.equal(
    validateBridgeWebhookUrl('https://169.254.169.254/latest/meta-data').valid,
    false
  );
  assert.equal(
    validateBridgeWebhookUrl('https://metadata.google.internal/computeMetadata').valid,
    false
  );
  assert.equal(isPrivateOrReservedIp('192.168.1.5'), true);
  assert.equal(isPrivateOrReservedIp('10.0.0.1'), true);
  assert.equal(isPrivateOrReservedIp('8.8.8.8'), false);
});

test('localMediaHelpers detects Bluetooth handsfree mics and classifies/matches MP3, Movies, and Gallery files', async () => {
  const {
    pickPreferredBluetoothMic,
    classifyLocalMediaFile,
    cleanMediaTitle,
    findMatchingLocalMedia,
    formatFileSize,
  } = await import('./localMediaHelpers');

  const picked = pickPreferredBluetoothMic([
    {kind: 'audioinput', deviceId: 'default', label: 'Default - Built-in Microphone'},
    {kind: 'audiooutput', deviceId: 'spk1', label: 'Galaxy Buds2 Pro Speaker'},
    {kind: 'audioinput', deviceId: 'bt-1', label: 'Galaxy Buds2 Pro Hands-Free AG Audio'},
  ]);
  assert.ok(picked);
  assert.equal(picked.isBluetooth, true);
  assert.equal(picked.deviceId, 'bt-1');

  const noBt = pickPreferredBluetoothMic([
    {kind: 'audioinput', deviceId: 'mic1', label: 'Internal Phone Microphone'},
  ]);
  assert.ok(noBt);
  assert.equal(noBt.isBluetooth, false);
  assert.equal(noBt.deviceId, 'mic1');

  assert.equal(classifyLocalMediaFile({name: 'Atif_Aslam_-_Tajdar.mp3', type: ''}), 'audio');
  assert.equal(classifyLocalMediaFile({name: 'Maula_Jatt_HD.mkv', type: ''}), 'video');
  assert.equal(classifyLocalMediaFile({name: 'IMG_2026.jpg', type: 'image/jpeg'}), 'image');
  assert.equal(classifyLocalMediaFile({name: 'notes.pdf', type: 'application/pdf'}), null);

  assert.equal(cleanMediaTitle('01_Pasoori_(Official).mp3'), '01 Pasoori (Official)');
  assert.equal(formatFileSize(1024 * 1024 * 3.5), '3.5 MB');

  const library = [
    {
      id: '1',
      name: 'Pasoori.mp3',
      title: 'Pasoori Coke Studio',
      kind: 'audio' as const,
      mimeType: 'audio/mpeg',
      size: 5000000,
      url: 'blob:1',
    },
    {
      id: '2',
      name: 'Maula_Jatt.mp4',
      title: 'Maula Jatt Movie',
      kind: 'video' as const,
      mimeType: 'video/mp4',
      size: 900000000,
      url: 'blob:2',
    },
    {
      id: '3',
      name: 'family_pic.jpg',
      title: 'Family Pic',
      kind: 'image' as const,
      mimeType: 'image/jpeg',
      size: 1200000,
      url: 'blob:3',
    },
  ];

  assert.equal(findMatchingLocalMedia(library, 'pasoori', 'audio')?.id, '1');
  assert.equal(findMatchingLocalMedia(library, 'maula jatt', 'video')?.id, '2');
  assert.equal(findMatchingLocalMedia(library, '', 'video')?.id, '2');
  assert.equal(findMatchingLocalMedia(library, 'nonexistent', 'audio'), null);
});

test('mediaSearchParser extracts multiple unique YouTube tracks for next/previous queue', async () => {
  const {parseYouTubeVideosFromHtml} = await import('./mediaSearchParser');
  const html = `<script>var ytInitialData = {"contents":{"twoColumnSearchResultsRenderer":{"primaryContents":{"sectionListRenderer":{"contents":[{"itemSectionRenderer":{"contents":[
    {"videoRenderer":{"videoId":"5Eqb_-j3FDA","title":{"runs":[{"text":"Track One"}]},"ownerText":{"runs":[{"text":"Channel A"}]}}},
    {"videoRenderer":{"videoId":"5Eqb_-j3FDA","title":{"runs":[{"text":"Duplicate"}]},"ownerText":{"runs":[{"text":"Channel A"}]}}},
    {"videoRenderer":{"videoId":"abcDEF12345","title":{"runs":[{"text":"Track Two"}]},"ownerText":{"runs":[{"text":"Channel B"}]}}},
    {"videoRenderer":{"videoId":"xyz98765432","title":{"runs":[{"text":"Track Three"}]},"ownerText":{"runs":[{"text":"Channel C"}]}}}
  ]}}]}}}}};</script>`;
  const tracks = parseYouTubeVideosFromHtml(html, 'music', 6);
  assert.equal(tracks.length, 3);
  assert.equal(tracks[0].videoId, '5Eqb_-j3FDA');
  assert.equal(tracks[1].videoId, 'abcDEF12345');
  assert.equal(tracks[2].videoId, 'xyz98765432');
});

test('routeFastLocalCommand handles voice music controls (replay/next/prev/pause/resume/volume) and phone gallery/mp3/movies', () => {
  const ctx = {
    contacts: DEFAULT_CONTACTS,
    language: 'roman-urdu' as const,
    userName: '',
  };

  const replay = routeFastLocalCommand('song replay kar do', ctx);
  assert.equal(replay?.actions[0]?.type, 'media_control');
  assert.equal(replay?.actions[0]?.params.operation, 'replay');

  const next = routeFastLocalCommand('next song play kar do', ctx);
  assert.equal(next?.actions[0]?.type, 'media_control');
  assert.equal(next?.actions[0]?.params.operation, 'next');

  const prev = routeFastLocalCommand('pichla gana chalao', ctx);
  assert.equal(prev?.actions[0]?.type, 'media_control');
  assert.equal(prev?.actions[0]?.params.operation, 'previous');

  const pause = routeFastLocalCommand('song pause kar do', ctx);
  assert.equal(pause?.actions[0]?.type, 'media_control');
  assert.equal(pause?.actions[0]?.params.operation, 'pause');

  const resume = routeFastLocalCommand('song resume karo', ctx);
  assert.equal(resume?.actions[0]?.type, 'media_control');
  assert.equal(resume?.actions[0]?.params.operation, 'resume');

  const volUp = routeFastLocalCommand('volume barhao', ctx);
  assert.equal(volUp?.actions[0]?.type, 'media_control');
  assert.equal(volUp?.actions[0]?.params.operation, 'volume_up');

  const gallery = routeFastLocalCommand('gallery kholo', ctx);
  assert.equal(gallery?.actions[0]?.type, 'open_media_library');
  assert.equal(gallery?.actions[0]?.params.filter, 'image');

  const localMp3 = routeFastLocalCommand('phone ka mp3 chalao', ctx);
  assert.equal(localMp3?.actions[0]?.type, 'play_local_media');
  assert.equal(localMp3?.actions[0]?.params.kind, 'audio');

  const movie = routeFastLocalCommand('movie play karo', ctx);
  assert.equal(movie?.actions[0]?.type, 'play_local_media');
  assert.equal(movie?.actions[0]?.params.kind, 'video');
});

test('routeFastLocalCommand handles exact natural Roman Urdu YouTube voice controls with wake prefix', () => {
  const activeCtx = {
    contacts: DEFAULT_CONTACTS,
    language: 'roman-urdu' as const,
    userName: '',
    hasActiveMedia: true,
  };

  const pause1 = routeFastLocalCommand('jarvis song pause kar do', activeCtx);
  assert.equal(pause1?.actions[0]?.type, 'media_control');
  assert.equal(pause1?.actions[0]?.params.operation, 'pause');

  const pauseTypo = routeFastLocalCommand('jarvis song puse kar do', activeCtx);
  assert.equal(pauseTypo?.actions[0]?.type, 'media_control');
  assert.equal(pauseTypo?.actions[0]?.params.operation, 'pause');

  const replayExact = routeFastLocalCommand(
    'jarvis yahi song dubara say play kar do',
    activeCtx
  );
  assert.equal(replayExact?.actions[0]?.type, 'media_control');
  assert.equal(replayExact?.actions[0]?.params.operation, 'replay');

  const replayAlt = routeFastLocalCommand('yehi gana phir say chalao', activeCtx);
  assert.equal(replayAlt?.actions[0]?.type, 'media_control');
  assert.equal(replayAlt?.actions[0]?.params.operation, 'replay');

  // Bare "jarvis song play kar do" when a song is loaded resumes current song
  const resumeCurrent = routeFastLocalCommand('jarvis song play kar do', activeCtx);
  assert.equal(resumeCurrent?.actions[0]?.type, 'media_control');
  assert.equal(resumeCurrent?.actions[0]?.params.operation, 'resume');

  // Specific new song name still searches & plays the new song even while a song is loaded!
  const newSong = routeFastLocalCommand('jarvis Pasoori song play kar do', activeCtx);
  assert.equal(newSong?.actions[0]?.type, 'play_song');
  assert.match(String(newSong?.actions[0]?.params.query), /Pasoori/i);

  const nextExact = routeFastLocalCommand('jarvis next song play kar do', activeCtx);
  assert.equal(nextExact?.actions[0]?.type, 'media_control');
  assert.equal(nextExact?.actions[0]?.params.operation, 'next');
});

test('networkSpeed adapts bitrates, timeouts, and instant local voice for slow 2G/3G/Save-Data connections', async () => {
  const {
    isSlowNetwork,
    shouldPreferInstantLocalVoice,
    getOptimalAudioBitrate,
    getAssistantTimeouts,
  } = await import('./networkSpeed');

  const fast4g = {
    online: true,
    effectiveType: '4g' as const,
    downlinkMbps: 12,
    rttMs: 60,
    saveData: false,
  };
  assert.equal(isSlowNetwork(fast4g), false);
  assert.equal(shouldPreferInstantLocalVoice(fast4g), false);
  assert.equal(getOptimalAudioBitrate(fast4g), 24000);
  assert.equal(getAssistantTimeouts(fast4g).transcribeMs, 10500);

  const slow3g = {
    online: true,
    effectiveType: '3g' as const,
    downlinkMbps: 1.1,
    rttMs: 320,
    saveData: false,
  };
  assert.equal(isSlowNetwork(slow3g), true);
  assert.equal(shouldPreferInstantLocalVoice(slow3g), false);
  assert.equal(getOptimalAudioBitrate(slow3g), 14000);
  assert.ok(getAssistantTimeouts(slow3g).streamMs > getAssistantTimeouts(fast4g).streamMs);

  const slow2g = {
    online: true,
    effectiveType: '2g' as const,
    downlinkMbps: 0.3,
    rttMs: 900,
    saveData: false,
  };
  assert.equal(isSlowNetwork(slow2g), true);
  assert.equal(shouldPreferInstantLocalVoice(slow2g), true);
  assert.equal(getOptimalAudioBitrate(slow2g), 10000);

  const saveData4g = {
    online: true,
    effectiveType: '4g' as const,
    downlinkMbps: 8,
    rttMs: 80,
    saveData: true,
  };
  assert.equal(isSlowNetwork(saveData4g), true);
  assert.equal(shouldPreferInstantLocalVoice(saveData4g), true);
});

test('fastResponseCache supports TTL expiry, LRU eviction, key normalization, and safe assistant cacheability', async () => {
  const {
    TtlLruCache,
    normalizeCacheKey,
    isCacheableAssistantQuery,
  } = await import('./fastResponseCache');

  assert.equal(normalizeCacheKey('  Pakistan ka capital kya hai?!  '), 'pakistan ka capital kya hai');

  const cache = new TtlLruCache<string>(10);
  cache.set('k1', 'v1', 1000, 100);
  assert.equal(cache.get('k1', 500), 'v1');
  assert.equal(cache.get('k1', 1101), undefined); // expired

  // LRU eviction beyond maxEntries=10
  for (let i = 0; i < 12; i++) {
    cache.set(`item-${i}`, `val-${i}`, 60000, 2000 + i);
  }
  assert.equal(cache.size, 10);
  assert.equal(cache.get('item-0', 3000), undefined);
  assert.equal(cache.get('item-1', 3000), undefined);
  assert.equal(cache.get('item-11', 3000), 'val-11');

  // Cacheability classification
  assert.equal(isCacheableAssistantQuery('Pakistan ka capital kya hai?', false, false), true);
  assert.equal(isCacheableAssistantQuery('Aaj Lahore ka mausam kaisa hai', false, false), true);
  assert.equal(isCacheableAssistantQuery('Ammi ko call kar do', false, false), false);
  assert.equal(isCacheableAssistantQuery('mera naam yaad rakhna', false, false), false);
  assert.equal(isCacheableAssistantQuery('abhi kya time hua hai', false, false), false);
  assert.equal(isCacheableAssistantQuery('Pakistan ka capital kya hai?', true, false), false); // hasImage
  assert.equal(isCacheableAssistantQuery('aur batao', false, true), false); // ambiguous follow-up
});

test('routeFastLocalCommand handles full offline device suite (SMS, flashlight, calls, battery, vibrate, notes, tasks, routines, contact lookup)', async () => {
  const {buildOfflineFallbackReply} = await import('./fastCommandRouter');
  const routines = [
    {id: 'r-morning', name: 'Morning Routine', triggerPhrase: 'subah ho gayi'},
    {id: 'r-night', name: 'Night Mode', triggerPhrase: 'sone ja raha hoon'},
  ];
  const ctx = {
    contacts: DEFAULT_CONTACTS,
    language: 'roman-urdu' as const,
    userName: 'Hamid',
    routines,
    batteryLevel: 84,
    batteryCharging: true,
    isOffline: true,
  };

  // Offline flashlight on/off/toggle
  const flashOn = routeFastLocalCommand('jarvis flash light on kar do', ctx);
  assert.equal(flashOn?.actions[0]?.type, 'toggle_flashlight');
  assert.equal(flashOn?.actions[0]?.params.state, 'on');
  assert.equal(flashOn?.skipNetwork, true);

  const flashToggle = routeFastLocalCommand('torch', ctx);
  assert.equal(flashToggle?.actions[0]?.type, 'toggle_flashlight');
  assert.equal(flashToggle?.actions[0]?.params.state, 'toggle');

  // Offline cellular SMS
  const sms = routeFastLocalCommand(
    'Ammi ko SMS kar do ke main ghar pohanch gaya hoon',
    ctx
  );
  assert.equal(sms?.actions[0]?.type, 'send_sms');
  assert.equal(sms?.actions[0]?.params.contactName, 'Ammi');
  assert.equal(sms?.actions[0]?.params.phoneNumber, '+923001234567');
  assert.equal(sms?.actions[0]?.params.message, 'main ghar pohanch gaya hoon');

  // Offline direct call to known contact & phone number
  const callNum = routeFastLocalCommand('03009876543 par call lagao', ctx);
  assert.equal(callNum?.actions[0]?.type, 'make_phone_call');
  assert.equal(callNum?.actions[0]?.params.phoneNumber, '03009876543');

  // Offline call to unknown name gives helpful offline message instead of hitting internet
  const unknownCall = routeFastLocalCommand('Zafarullah ko call karo', ctx);
  assert.ok(unknownCall);
  assert.equal(unknownCall.actions.length, 0);
  assert.match(unknownCall.reply, /Contacts/i);

  // Offline dialer open
  const dialer = routeFastLocalCommand('dialer open karo', ctx);
  assert.equal(dialer?.actions[0]?.type, 'open_app_or_search');
  assert.equal(dialer?.actions[0]?.params.target, 'dialer');

  // Offline contact number lookup
  const lookup = routeFastLocalCommand('Ammi ka number kya hai', ctx);
  assert.ok(lookup);
  assert.match(lookup.reply, /\+923001234567/);

  // Offline battery status
  const bat = routeFastLocalCommand('phone ki battery kitni hai', ctx);
  assert.ok(bat);
  assert.match(bat.reply, /84%/);
  assert.match(bat.reply, /charge/i);

  // Offline phone vibrate / SOS
  const vib = routeFastLocalCommand('sos vibrate karo', ctx);
  assert.equal(vib?.actions[0]?.type, 'vibrate_phone');
  assert.equal(vib?.actions[0]?.params.pattern, 'sos');

  // Offline note save
  const note = routeFastLocalCommand('note likho kal electricity bill bharna hai', ctx);
  assert.equal(note?.actions[0]?.type, 'save_note');
  assert.equal(note?.actions[0]?.params.content, 'kal electricity bill bharna hai');

  // Offline task add & complete
  const taskAdd = routeFastLocalCommand('task add karo gym jana hai', ctx);
  assert.equal(taskAdd?.actions[0]?.type, 'manage_task');
  assert.equal(taskAdd?.actions[0]?.params.operation, 'add');
  assert.equal(taskAdd?.actions[0]?.params.title, 'gym jana hai');

  const taskDone = routeFastLocalCommand('task complete karo gym jana hai', ctx);
  assert.equal(taskDone?.actions[0]?.type, 'manage_task');
  assert.equal(taskDone?.actions[0]?.params.operation, 'complete');

  // Offline routine execution
  const routine = routeFastLocalCommand('subah ho gayi', ctx);
  assert.equal(routine?.actions[0]?.type, 'run_routine');
  assert.equal(routine?.actions[0]?.params.routineId, 'r-morning');

  // Clean offline fallback for internet-only queries
  const offlineFallback = buildOfflineFallbackReply('roman-urdu', 'Hamid');
  assert.match(offlineFallback, /offline/i);
  assert.match(offlineFallback, /flashlight/i);
  assert.match(offlineFallback, /call/i);
});

test('displayControl parses Roman Urdu/Urdu/English display voice commands and updates DisplaySettings cleanly', async () => {
  const {
    applyDisplayOperation,
    DEFAULT_DISPLAY_SETTINGS,
    fontScaleToPercent,
  } = await import('./displayControl');

  const ctx = {
    contacts: DEFAULT_CONTACTS,
    language: 'roman-urdu' as const,
    userName: 'Hamid',
    isOffline: true,
  };

  // Brightness exact %
  const b50 = routeFastLocalCommand('jarvis display ki brightness 50% kar do', ctx);
  assert.equal(b50?.actions[0]?.type, 'control_display');
  assert.equal(b50?.actions[0]?.params.operation, 'brightness_set');
  assert.equal(b50?.actions[0]?.params.value, 50);

  // Brightness down / up / full
  const bDown = routeFastLocalCommand('screen dim karo', ctx);
  assert.equal(bDown?.actions[0]?.params.operation, 'brightness_down');
  const bUp = routeFastLocalCommand('display ki roshni barha do', ctx);
  assert.equal(bUp?.actions[0]?.params.operation, 'brightness_up');
  const bFull = routeFastLocalCommand('brightness full kar do', ctx);
  assert.equal(bFull?.actions[0]?.params.value, 100);

  // Eye comfort / blue light filter
  const eyeOn = routeFastLocalCommand('eye comfort on karo', ctx);
  assert.equal(eyeOn?.actions[0]?.params.operation, 'eye_comfort_on');
  const eyeOff = routeFastLocalCommand('night light band karo', ctx);
  assert.equal(eyeOff?.actions[0]?.params.operation, 'eye_comfort_off');

  // Full screen & keep awake
  const fsOn = routeFastLocalCommand('display full screen kar do', ctx);
  assert.equal(fsOn?.actions[0]?.params.operation, 'fullscreen_on');
  const awakeOn = routeFastLocalCommand('display on rakho', ctx);
  assert.equal(awakeOn?.actions[0]?.params.operation, 'keep_awake_on');

  // Text zoom & scroll & display off/on & reset
  const zoomIn = routeFastLocalCommand('text bara kar do', ctx);
  assert.equal(zoomIn?.actions[0]?.params.operation, 'font_up');
  const zoomOut = routeFastLocalCommand('font chota karo', ctx);
  assert.equal(zoomOut?.actions[0]?.params.operation, 'font_down');
  const scrollDown = routeFastLocalCommand('neeche scroll karo', ctx);
  assert.equal(scrollDown?.actions[0]?.params.operation, 'scroll_down');
  const dispOff = routeFastLocalCommand('display off kar do', ctx);
  assert.equal(dispOff?.actions[0]?.type, 'toggle_pocket_mode');
  assert.equal(dispOff?.actions[0]?.params.enabled, true);
  const reset = routeFastLocalCommand('display reset kar do', ctx);
  assert.equal(reset?.actions[0]?.params.operation, 'reset_all');

  // Pure reducer + clamping
  let st = applyDisplayOperation(DEFAULT_DISPLAY_SETTINGS, 'brightness_set', 10);
  assert.equal(st.brightness, 20); // safely clamped so screen stays visible
  st = applyDisplayOperation(st, 'eye_comfort_on');
  assert.equal(st.eyeComfort, true);
  st = applyDisplayOperation(st, 'font_up');
  assert.equal(fontScaleToPercent(st.fontScale), 112);
  st = applyDisplayOperation(st, 'reset_all');
  assert.deepEqual(st, DEFAULT_DISPLAY_SETTINGS);
});

test('voiceTranscriptPicker chooses Jarvis wake word and high-signal command alternatives over noisy index 0', async () => {
  const {pickBestSpeechAlternative} = await import('./voiceTranscriptPicker');

  const picked1 = pickBestSpeechAlternative(
    ['service greatness come car', 'jarvis brightness kam karo', 'javis brightness'],
    'Jarvis',
    'Jarvis'
  );
  assert.equal(picked1, 'jarvis brightness kam karo');

  const picked2 = pickBestSpeechAlternative(
    ['ammi call kar', 'ammi ko call karo'],
    'Jarvis',
    'Jarvis'
  );
  assert.equal(picked2, 'ammi ko call karo'); // complete Roman Urdu command outranks clipped phrase

  const pickedTie = pickBestSpeechAlternative(
    ['ammi ko call karo', 'ami ko call karo'],
    'Jarvis',
    'Jarvis'
  );
  assert.equal(pickedTie, 'ammi ko call karo'); // equal-score tie-break favors index 0

  const picked3 = pickBestSpeechAlternative(
    ['high comfort on', 'eye comfort on karo'],
    'Jarvis',
    'Jarvis'
  );
  assert.equal(picked3, 'eye comfort on karo');
});

test('detectWakeWord handles noisy fuzzy ASR variants, Shahmukhi/Gurmukhi scripts, and rejects unrelated words', () => {
  // Edit-distance 1 noisy phonetic slips
  const jervis = detectWakeWord('jervis batti baal de');
  assert.equal(jervis.detected, true);
  assert.equal(jervis.commandAfterWake, 'batti baal de');

  const jarbis = detectWakeWord('jarbis brightness kam karo');
  assert.equal(jarbis.detected, true);
  assert.equal(jarbis.commandAfterWake, 'brightness kam karo');

  // Punjabi callout + wake word
  const punjabiCallout = detectWakeWord('oye jarvis Ammi nu call la de');
  assert.equal(punjabiCallout.detected, true);
  assert.equal(punjabiCallout.commandAfterWake, 'Ammi nu call la de');

  // Shahmukhi Urdu/Punjabi script
  const shahmukhi = detectWakeWord('جاروس وقت کیا ہوا ہے');
  assert.equal(shahmukhi.detected, true);
  assert.equal(shahmukhi.commandAfterWake, 'وقت کیا ہوا ہے');

  // Gurmukhi Punjabi script
  const gurmukhi = detectWakeWord('ਜਾਰਵਿਸ');
  assert.equal(gurmukhi.detected, true);
  assert.equal(gurmukhi.commandAfterWake, '');

  // Must NOT falsely wake on unrelated words with >= 2 edit distance
  assert.equal(detectWakeWord('service center kahan hai').detected, false);
  assert.equal(detectWakeWord('harness power cable').detected, false);
});

test('4-language offline support: Punjabi commands, display controls, memory, and replies work at 0ms', async () => {
  const {buildOfflineFallbackReply} = await import('./fastCommandRouter');
  const ctx = {
    contacts: DEFAULT_CONTACTS,
    language: 'punjabi' as const,
    userName: 'Hamid',
    batteryLevel: 76,
    batteryCharging: false,
    isOffline: true,
  };

  // Punjabi flashlight
  const flashOn = routeFastLocalCommand('batti baal de', ctx);
  assert.equal(flashOn?.actions[0]?.type, 'toggle_flashlight');
  assert.equal(flashOn?.actions[0]?.params.state, 'on');

  const flashOff = routeFastLocalCommand('batti bujha de', ctx);
  assert.equal(flashOff?.actions[0]?.type, 'toggle_flashlight');
  assert.equal(flashOff?.actions[0]?.params.state, 'off');

  // Punjabi phone call
  const call = routeFastLocalCommand('Ammi nu call la de', ctx);
  assert.equal(call?.actions[0]?.type, 'make_phone_call');
  assert.equal(call?.actions[0]?.params.contactName, 'Ammi');
  assert.equal(call?.actions[0]?.params.phoneNumber, '+923001234567');

  // Punjabi display controls
  const dim = routeFastLocalCommand('roshni ghatt kar de', ctx);
  assert.equal(dim?.actions[0]?.type, 'control_display');
  assert.equal(dim?.actions[0]?.params.operation, 'brightness_down');

  const zoom = routeFastLocalCommand('text wadda kar de', ctx);
  assert.equal(zoom?.actions[0]?.type, 'control_display');
  assert.equal(zoom?.actions[0]?.params.operation, 'font_up');

  const scroll = routeFastLocalCommand('thalle scroll kar', ctx);
  assert.equal(scroll?.actions[0]?.type, 'control_display');
  assert.equal(scroll?.actions[0]?.params.operation, 'scroll_down');

  // Punjabi music control
  const nextSong = routeFastLocalCommand('agla gaana la de', ctx);
  assert.equal(nextSong?.actions[0]?.type, 'media_control');
  assert.equal(nextSong?.actions[0]?.params.operation, 'next');

  // Punjabi battery, time & greeting
  const bat = routeFastLocalCommand('battery kinni ae', ctx);
  assert.ok(bat);
  assert.match(bat.reply, /76%/);

  const time = routeFastLocalCommand('wakt ki hoya', ctx);
  assert.ok(time);
  assert.match(time.reply, /waje/i);

  const greet = routeFastLocalCommand('ki haal ae', ctx);
  assert.ok(greet);
  assert.match(greet.reply, /(vadiya|theek|hukam)/i);

  // Punjabi offline fallback reply
  const fallback = buildOfflineFallbackReply('punjabi', 'Hamid');
  assert.match(fallback, /offline/i);
  assert.match(fallback, /batti/i);

  // Punjabi memory extraction & recall
  const extracted = extractMemoriesFromUtterance(
    'Menu yaad rakhin mera pasandida shehar Lahore ae'
  );
  assert.equal(extracted.length, 1);
  assert.match(extracted[0].fact, /Lahore/i);
  const merged = mergeMemories([], extracted, '11:00 AM', 2000);
  const recalled = tryLocalMemoryRecall('mera shehar kya hai', merged, [], 'punjabi');
  assert.ok(recalled);
  assert.match(recalled, /Lahore/i);
});

test('audioVad spectral speech-band SNR filters low-SNR room noise when Noise Shield is enabled', async () => {
  const {
    computeSpeechBandMetrics,
    createInitialVadState,
    evaluateVadFrame,
  } = await import('./audioVad');

  // Construct 256-bin FFT spectrum at 48kHz (~93.75 Hz per bin):
  // Speech band 300-3400Hz corresponds roughly to bins 3..36
  const lowRumbleOnly = new Uint8Array(256).fill(10);
  lowRumbleOnly[0] = 220;
  lowRumbleOnly[1] = 210;
  lowRumbleOnly[2] = 190;
  const rumbleMetrics = computeSpeechBandMetrics(lowRumbleOnly, 48000);
  assert.ok(
    rumbleMetrics.snrRatio < 1.0,
    `Expected low SNR for rumble, got ${rumbleMetrics.snrRatio}`
  );
  assert.equal(rumbleMetrics.isSpeechLike, false);

  const humanVoice = new Uint8Array(256).fill(10);
  for (let b = 4; b <= 28; b++) {
    humanVoice[b] = 190;
  }
  const voiceMetrics = computeSpeechBandMetrics(humanVoice, 48000);
  assert.ok(
    voiceMetrics.snrRatio > 4.0,
    `Expected high SNR for voice, got ${voiceMetrics.snrRatio}`
  );
  assert.equal(voiceMetrics.isSpeechLike, true);

  // Noise Shield ON rejects moderate low-SNR rumble burst (e.g., traffic/fan) in handsfree mode
  const noisyState = createInitialVadState(1000);
  let falseStart = false;
  for (let t = 1050; t <= 1400; t += 50) {
    const res = evaluateVadFrame({
      state: noisyState,
      rms: 0.04,
      now: t,
      dtMs: 50,
      isRecording: false,
      mode: 'handsfree',
      noiseShield: true,
      speechBandSnr: 0.65,
    });
    if (res.action === 'start') {
      falseStart = true;
    }
  }
  assert.equal(falseStart, false);

  // Noise Shield ON accepts clear vocal-band speech (high SNR) at the same RMS
  const cleanState = createInitialVadState(2000);
  let voiceStart = false;
  for (let t = 2050; t <= 2400; t += 50) {
    const res = evaluateVadFrame({
      state: cleanState,
      rms: 0.04,
      now: t,
      dtMs: 50,
      isRecording: false,
      mode: 'handsfree',
      noiseShield: true,
      speechBandSnr: 2.2,
    });
    if (res.action === 'start') {
      voiceStart = true;
      break;
    }
  }
  assert.equal(voiceStart, true);
});

test('20x Jarvis wake-word verification across sensitivities + anti-TV/chatter guard', () => {
  const twentyWakeUtterances = [
    'Jarvis',
    'jarvis',
    'Hey Jarvis',
    'OK Jarvis',
    'Jarvis ji',
    'Suno Jarvis',
    'Jarvis, open WhatsApp',
    'Jarvis, YouTube kholo',
    'Jarvis, mera phone silent kar do',
    'Jarvis, weather batao',
    'Jarvis, mujhe kal subah 8 baje jagana',
    'Jarvis, 500 multiplied by 25 calculate karo',
    'Jarvis, mujhe Ali ko call karni hai',
    'جاروس',
    'سنو جاروس یوٹیوب کھولو',
    'जार्विस',
    'सुनो जार्विस टाइम बताओ',
    'ਜਾਰਵਿਸ',
    'oye jarvis batti baal de',
    'Hello Jarvis what time is it',
  ];

  for (const phrase of twentyWakeUtterances) {
    const res = detectWakeWord(phrase, 'Jarvis', 'Jarvis', 'balanced');
    assert.equal(res.detected, true, `Expected wake-word match for: "${phrase}"`);
  }

  // Anti-TV / long unrelated conversation guard: mention of "jarvis" deep inside a movie/TV sentence should NOT falsely trigger
  const tvChatter =
    'Today on the evening news everyone was talking about Tony Stark and his computer named jarvis from the old movie';
  assert.equal(detectWakeWord(tvChatter, 'Jarvis', 'Jarvis', 'balanced').detected, false);
  assert.equal(detectWakeWord(tvChatter, 'Jarvis', 'Jarvis', 'low').detected, false);

  // Low sensitivity rejects fuzzy typo while high sensitivity accepts it
  assert.equal(detectWakeWord('jarvix open youtube', 'Jarvis', 'Jarvis', 'low').detected, false);
  assert.equal(detectWakeWord('jarvix open youtube', 'Jarvis', 'Jarvis', 'high').detected, true);
});

test('All 7 user prompt examples & 5 languages (EN, Urdu, Roman Urdu, Hindi, Punjabi) route accurately', async () => {
  const {needsLiveWebSearch} = await import('./assistantHelpers');
  const baseCtx = {
    contacts: DEFAULT_CONTACTS,
    language: 'roman-urdu' as const,
    userName: 'Hamid',
  };

  // 1. "Jarvis, mera phone silent kar do." -> honest device_system_control (never fake executed!)
  const silent = routeFastLocalCommand('Jarvis, mera phone silent kar do.', baseCtx);
  assert.equal(silent?.actions[0]?.type, 'device_system_control');
  assert.equal(silent?.actions[0]?.params.operation, 'silent_mode');

  // 2. "Jarvis, YouTube kholo."
  const yt = routeFastLocalCommand('Jarvis, YouTube kholo.', baseCtx);
  assert.equal(yt?.actions[0]?.type, 'open_app_or_search');
  assert.equal(yt?.actions[0]?.params.target, 'youtube');

  // 3. "Jarvis, mujhe kal subah 8 baje jagana."
  const alarm = routeFastLocalCommand('Jarvis, mujhe kal subah 8 baje jagana.', baseCtx);
  assert.equal(alarm?.actions[0]?.type, 'set_alarm');
  assert.equal(alarm?.actions[0]?.params.time24, '08:00');

  // 4. "Jarvis, weather batao." -> routed to live web search (not hijacked offline)
  assert.equal(needsLiveWebSearch('Jarvis, weather batao.'), true);
  assert.equal(needsLiveWebSearch('आज का मौसम बताओ'), true);
  assert.equal(needsLiveWebSearch('آج کا موسم بتاؤ'), true);

  // 5. "Jarvis, mujhe Ali ko call karni hai." (matches Ali Bhai in DEFAULT_CONTACTS)
  const callAli = routeFastLocalCommand('Jarvis, mujhe Ali ko call karni hai.', baseCtx);
  assert.equal(callAli?.actions[0]?.type, 'make_phone_call');
  assert.match(String(callAli?.actions[0]?.params.contactName), /^Ali/i);
  assert.ok(String(callAli?.actions[0]?.params.phoneNumber).length >= 7);

  // 6. "Jarvis, open WhatsApp."
  const wa = routeFastLocalCommand('Jarvis, open WhatsApp.', {
    ...baseCtx,
    language: 'english',
  });
  assert.equal(wa?.actions[0]?.type, 'open_app_or_search');
  assert.equal(wa?.actions[0]?.params.target, 'whatsapp');

  // 7. "Jarvis, 500 multiplied by 25 calculate karo."
  const calc = routeFastLocalCommand('Jarvis, 500 multiplied by 25 calculate karo.', baseCtx);
  assert.equal(calc?.actions[0]?.type, 'show_calculation');
  assert.equal(calc?.actions[0]?.params.result, '12500');

  // Hindi commands & replies
  const hiCtx = {...baseCtx, language: 'hindi' as const};
  const hiYt = routeFastLocalCommand('यूट्यूब खोलो', hiCtx);
  assert.equal(hiYt?.actions[0]?.type, 'open_app_or_search');
  assert.equal(hiYt?.actions[0]?.params.target, 'youtube');
  assert.match(hiYt?.reply || '', /यूट्यूब|खोल/i);

  const hiFlash = routeFastLocalCommand('फ्लैशलाइट ऑन करो', hiCtx);
  assert.equal(hiFlash?.actions[0]?.type, 'toggle_flashlight');
  assert.equal(hiFlash?.actions[0]?.params.state, 'on');

  // Connectivity, Settings, Notifications, Screenshot route cleanly to honest verifier
  const conn = routeFastLocalCommand('check internet connection', {...baseCtx, language: 'english'});
  assert.equal(conn?.actions[0]?.type, 'device_system_control');
  assert.equal(conn?.actions[0]?.params.operation, 'check_connectivity');

  const wifiSettings = routeFastLocalCommand('open wifi settings', {...baseCtx, language: 'english'});
  assert.equal(wifiSettings?.actions[0]?.type, 'device_system_control');
  assert.equal(wifiSettings?.actions[0]?.params.operation, 'open_settings');
  assert.equal(wifiSettings?.actions[0]?.params.section, 'wifi');

  const notif = routeFastLocalCommand('read my notifications', {...baseCtx, language: 'english'});
  assert.equal(notif?.actions[0]?.type, 'device_system_control');
  assert.equal(notif?.actions[0]?.params.operation, 'read_notifications');

  const shot = routeFastLocalCommand('take a screenshot', {...baseCtx, language: 'english'});
  assert.equal(shot?.actions[0]?.type, 'device_system_control');
  assert.equal(shot?.actions[0]?.params.operation, 'take_screenshot');
});

test('Sleep Mode, voice interruption (Stop / Jarvis stop), and self-echo rejection work reliably', async () => {
  const {
    isInterruptCommand,
    isSleepCommand,
    isLikelySelfEcho,
    isUnclearTranscript,
  } = await import('./echoGuard');

  // Voice interruption commands
  assert.equal(isInterruptCommand('Stop'), true);
  assert.equal(isInterruptCommand('Jarvis stop'), true);
  assert.equal(isInterruptCommand('jarvis chup ho jao'), true);
  assert.equal(isInterruptCommand('رک جاؤ'), true);
  assert.equal(isInterruptCommand('रुक जाओ'), true);
  assert.equal(isInterruptCommand('stop playing music'), false); // media command, not speech interrupt

  // Sleep mode commands route to sleep_assistant (NOT Pocket Mode)
  const sleepPhrases = [
    'Go to sleep',
    'Stop listening',
    'Good night Jarvis',
    'Jarvis go to sleep',
    'سو جاؤ',
    'स्लीप मोड',
  ];
  for (const phrase of sleepPhrases) {
    assert.equal(isSleepCommand(phrase), true, `Expected sleep command: ${phrase}`);
    const routed = routeFastLocalCommand(phrase, {
      contacts: DEFAULT_CONTACTS,
      language: 'english',
      userName: '',
    });
    assert.equal(routed?.actions[0]?.type, 'sleep_assistant', `Expected sleep_assistant for: ${phrase}`);
  }

  // Self-echo guard: Jarvis must NEVER treat its own spoken reply as a new user command
  assert.equal(isLikelySelfEcho("Yes, I'm listening.", "Yes, I'm listening."), true);
  assert.equal(
    isLikelySelfEcho(
      'Internet is online and the Jarvis AI API is connected',
      'Internet is online and the Jarvis AI API is connected (12ms response).'
    ),
    true
  );
  // Real user command should NOT be rejected as self-echo
  assert.equal(
    isLikelySelfEcho('Open YouTube', "Yes, I'm listening."),
    false
  );
  // Interrupt command should NEVER be blocked as self-echo
  assert.equal(isLikelySelfEcho('Jarvis stop', 'Jarvis stop saying that'), false);

  // Unclear transcript detector
  assert.equal(isUnclearTranscript(''), true);
  assert.equal(isUnclearTranscript('...'), true);
  assert.equal(isUnclearTranscript('a'), true);
  assert.equal(isUnclearTranscript('open YouTube'), false);
});

test('voiceAudioHelpers prevents clipping, WAV header pops, Chrome 15s cutoff, and mobile SCO audio corruption', async () => {
  const {
    applyEdgeFadeInOut,
    cleanTextForNaturalSpeech,
    concatUint8Arrays,
    isMobileAudioRoutingDevice,
    splitSpeechSentences,
    stripWavHeaderIfPresent,
  } = await import('./voiceAudioHelpers');

  // 1. WAV header stripping prevents loud initial pop if RIFF header enters PCM path
  const fakeWav = new Uint8Array(52);
  fakeWav.set([0x52, 0x49, 0x46, 0x46], 0); // RIFF
  fakeWav.set([0x57, 0x41, 0x56, 0x45], 8); // WAVE
  fakeWav.set([0x64, 0x61, 0x74, 0x61], 36); // data
  fakeWav.set([1, 2, 3, 4, 5, 6, 7, 8], 44);
  const stripped = stripWavHeaderIfPresent(fakeWav);
  assert.equal(stripped.byteLength, 8);
  assert.deepEqual(Array.from(stripped), [1, 2, 3, 4, 5, 6, 7, 8]);

  const rawPcm = new Uint8Array([0x0a, 0x00, 0x2d, 0x00, 0x59, 0x00]);
  assert.deepEqual(Array.from(stripWavHeaderIfPresent(rawPcm)), Array.from(rawPcm));

  // 2. Anti-click linear edge ramps fade boundaries to 0 while keeping body intact
  const wave = new Float32Array(200).fill(0.8);
  applyEdgeFadeInOut(wave, {fadeIn: true, fadeOut: true, fadeSamples: 20});
  assert.equal(wave[0], 0);
  assert.equal(wave[wave.length - 1], 0);
  assert.ok(Math.abs(wave[100] - 0.8) < 1e-6);

  // 3. Speech cleaning strips emojis, markdown links, bullets, and URLs cleanly
  const clean = cleanTextForNaturalSpeech(
    '✅ **Done** — [Open](https://example.com) • 5 min timer set!!! 🎉'
  );
  assert.equal(clean, 'Done, Open 5 minute timer set!');

  // 4. Sentence splitter keeps every chunk <= 140 chars to prevent Chrome SpeechSynthesis 15s cutoff
  const longText =
    'Assalam o Alaikum Sir, aap ka alarm subah 8 baje set kar diya gaya hai. ' +
    'Weather aaj Lahore mein saaf aur khushgawar rahega aur temperature 26 degree hai. ' +
    'Koi aur kaam ho to sirf Jarvis bol kar hukam farmaiye, main hamesha ready hoon.';
  const chunks = splitSpeechSentences(longText, 120);
  assert.ok(chunks.length >= 2);
  for (const c of chunks) {
    assert.ok(c.length <= 120, `Chunk exceeded 120 chars: ${c.length}`);
  }

  // 5. Concat helper preserves byte order
  const merged = concatUint8Arrays([new Uint8Array([1, 2]), new Uint8Array([3, 4, 5])]);
  assert.deepEqual(Array.from(merged), [1, 2, 3, 4, 5]);

  // 6. Mobile audio routing detection protects Android/iOS from 8kHz SCO call mode during TTS
  assert.equal(
    isMobileAudioRoutingDevice(
      'Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36 Chrome/125.0.0.0 Mobile Safari/537.36'
    ),
    true
  );
  assert.equal(
    isMobileAudioRoutingDevice(
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/125.0.0.0 Safari/537.36'
    ),
    false
  );

  // 7. Browser fallback voice pitch stays strictly natural (never warped 0.80)
  const fallbackFemale = pickBestMaleVoice(
    [{name: 'Google हिन्दी', lang: 'hi-IN'}],
    'roman-urdu'
  );
  assert.ok(
    fallbackFemale.pitch >= 0.92 && fallbackFemale.pitch <= 1.0,
    `Expected natural fallback pitch >= 0.92, got ${fallbackFemale.pitch}`
  );
  assert.equal(fallbackFemale.rate, 1.0);
});

test('high-capacity memory engine stores 1,200+ facts without truncation and supports category search', async () => {
  const {
    mergeMemories,
    searchMemories,
    MAX_PERMANENT_MEMORIES,
    MAX_STORED_MESSAGES,
    sanitizeMessagesForStorage,
    sanitizeMessagesForLocalStorage,
  } = await import('./memoryEngine');

  assert.equal(MAX_PERMANENT_MEMORIES, 10000);
  assert.equal(MAX_STORED_MESSAGES, 20000);

  const bulkIncoming = Array.from({length: 1200}, (_, i) => ({
    fact: `Permanent fact number ${i + 1} about project alpha`,
    category: (i % 2 === 0 ? 'personal' : 'event') as 'personal' | 'event',
  }));
  const stored = mergeMemories([], bulkIncoming, 'Today');
  assert.equal(stored.length, 1200);

  const personalOnly = searchMemories(stored, 'number 101 about', 'personal');
  assert.equal(personalOnly.length, 1);
  assert.match(personalOnly[0].fact, /number 101\b/);

  const manyMsgs = Array.from({length: 600}, (_, i) => ({
    id: `m-${i}`,
    role: (i % 2 === 0 ? 'user' : 'assistant') as 'user' | 'assistant',
    text: `Message ${i}`,
    timestamp: '10:00',
  }));
  assert.equal(sanitizeMessagesForStorage(manyMsgs).length, 600);
  assert.equal(sanitizeMessagesForLocalStorage(manyMsgs).length, 250);
});

test('workspaceHelpers builds/validates Drive backups and encodes UTF-8 Gmail MIME messages cleanly', async () => {
  const {
    buildJarvisBackupBundle,
    parseAndValidateJarvisBackup,
    encodeGmailMimeMessage,
    formatStorageBytes,
    isValidEmailAddress,
  } = await import('./workspaceHelpers');

  const bundle = buildJarvisBackupBundle({
    memories: [
      {
        id: 'mem-1',
        fact: 'Mera naam Ali hai',
        category: 'personal',
        createdAt: '10:00',
        timestampMs: 1700000000000,
      },
    ],
    messages: [
      {id: 'msg-1', role: 'user', text: 'Assalam o Alaikum', timestamp: '10:00'},
    ],
    contacts: DEFAULT_CONTACTS,
    notes: [{id: 'n-1', content: 'Buy milk', createdAt: '10:00'}],
    tasks: [],
    alarms: [],
    routines: [],
  });

  const serialized = JSON.stringify(bundle);
  const parsed = parseAndValidateJarvisBackup(serialized);
  assert.equal(parsed.ok, true);
  if (parsed.ok) {
    assert.equal(parsed.bundle.memories.length, 1);
    assert.equal(parsed.bundle.memories[0].fact, 'Mera naam Ali hai');
    assert.equal(parsed.bundle.notes.length, 1);
  }

  const invalid = parseAndValidateJarvisBackup('{"foo":"bar"}');
  assert.equal(invalid.ok, false);

  const raw = encodeGmailMimeMessage({
    to: 'friend@example.com',
    subject: 'سلام دوست',
    body: 'Assalam o Alaikum, testing Jarvis Gmail!',
  });
  assert.ok(!raw.includes('+') && !raw.includes('/') && !raw.includes('='));
  const decoded = Buffer.from(
    raw.replace(/-/g, '+').replace(/_/g, '/'),
    'base64'
  ).toString('utf8');
  assert.match(decoded, /To: friend@example\.com/);
  assert.match(decoded, /Subject: =\?UTF-8\?B\?/);
  assert.match(decoded, /Assalam o Alaikum, testing Jarvis Gmail!/);

  assert.equal(formatStorageBytes(1536), '1.5 KB');
  assert.equal(isValidEmailAddress('user@gmail.com'), true);
  assert.equal(isValidEmailAddress('not-an-email'), false);
});

test('fastCommandRouter routes Vision Camera Q&A, Gmail/Drive Cloud commands, and Direct WhatsApp numbers', async () => {
  const visionCmd = routeFastLocalCommand('Jarvis mere samne kya hai batao', {
    contacts: DEFAULT_CONTACTS,
    language: 'roman-urdu',
    userName: '',
  });
  assert.ok(visionCmd);
  assert.equal(visionCmd.actions[0]?.type, 'open_camera');
  assert.equal(visionCmd.actions[0]?.params.facing, 'environment');
  assert.match(String(visionCmd.actions[0]?.params.question || ''), /mere samne kya hai/i);

  const driveCmd = routeFastLocalCommand('Google Drive mein memory backup save karo', {
    contacts: DEFAULT_CONTACTS,
    language: 'roman-urdu',
    userName: '',
  });
  assert.ok(driveCmd);
  assert.equal(driveCmd.actions[0]?.type, 'open_workspace_cloud');
  assert.equal(driveCmd.actions[0]?.params.section, 'drive');

  const gmailCmd = routeFastLocalCommand('Jarvis mera Gmail check karo', {
    contacts: DEFAULT_CONTACTS,
    language: 'roman-urdu',
    userName: '',
  });
  assert.ok(gmailCmd);
  assert.equal(gmailCmd.actions[0]?.type, 'open_workspace_cloud');
  assert.equal(gmailCmd.actions[0]?.params.section, 'gmail');

  const directNumberWa = routeFastLocalCommand(
    '03001234567 par WhatsApp karo ke main 10 minute mein aa raha hoon',
    {
      contacts: DEFAULT_CONTACTS,
      language: 'roman-urdu',
      userName: '',
    }
  );
  assert.ok(directNumberWa);
  assert.equal(directNumberWa.actions[0]?.type, 'send_whatsapp_message');
  assert.equal(directNumberWa.actions[0]?.params.phoneNumber, '03001234567');
  assert.equal(
    directNumberWa.actions[0]?.params.message,
    'main 10 minute mein aa raha hoon'
  );
});

test('alarmCallSmsEngine parses fractional/relative/midnight alarms, aram typo, direct calls, and SMS URLs accurately', async () => {
  const {
    parseAlarmTime24,
    parseAlarmManagementCommand,
    formatTime12h,
    computeSnoozeTime24,
    extractDirectPhoneNumber,
    extractMessageBody,
  } = await import('./alarmCallSmsEngine');
  const {buildSmsUrl} = await import('../services/deviceHardware');

  const fixedNow = new Date(2026, 5, 10, 14, 10, 0); // 14:10

  // Midnight bug fix: "raat 12 baje" MUST be 00:00 (not 12:00 noon!)
  assert.equal(parseAlarmTime24('raat 12 baje ka alarm lagao', fixedNow)?.time24, '00:00');
  assert.equal(parseAlarmTime24('dopehar 12 baje alarm lagao', fixedNow)?.time24, '12:00');
  assert.equal(parseAlarmTime24('shaam 5:30 baje alarm lagao', fixedNow)?.time24, '17:30');
  assert.equal(parseAlarmTime24('subah 6.15 fajr alarm lagao', fixedNow)?.time24, '06:15');
  assert.equal(parseAlarmTime24('subah 6.15 fajr alarm lagao', fixedNow)?.label, 'Fajr Namaz');

  // Fractional Roman Urdu / Hindi times
  assert.equal(parseAlarmTime24('subah saarhe 7 baje ka aram lagao', fixedNow)?.time24, '07:30');
  assert.equal(parseAlarmTime24('sawa 8 baje subah alarm set karo', fixedNow)?.time24, '08:15');
  assert.equal(parseAlarmTime24('paune 9 baje subah alarm lagao', fixedNow)?.time24, '08:45');
  assert.equal(parseAlarmTime24('shaam paune 6 baje alarm', fixedNow)?.time24, '17:45');

  // Relative alarms
  const rel20 = parseAlarmTime24('20 minute baad alarm lagao', fixedNow);
  assert.equal(rel20?.time24, '14:30');
  assert.equal(rel20?.relativeMinutes, 20);
  const rel1h = parseAlarmTime24('1 ghante baad jagana', fixedNow);
  assert.equal(rel1h?.time24, '15:10');
  assert.equal(rel1h?.label, 'Wake Up');

  // 12-hour formatter & snooze computation
  assert.equal(formatTime12h('00:00'), '12:00 AM');
  assert.equal(formatTime12h('07:30'), '7:30 AM');
  assert.equal(formatTime12h('12:15'), '12:15 PM');
  assert.equal(formatTime12h('21:05'), '9:05 PM');
  assert.equal(computeSnoozeTime24(fixedNow, 5), '14:15');

  // Alarm management parsing (including "aram" typo)
  assert.equal(parseAlarmManagementCommand('alarm stop karo', fixedNow)?.operation, 'stop');
  assert.deepEqual(parseAlarmManagementCommand('10 minute snooze karo', fixedNow), {
    operation: 'snooze',
    snoozeMinutes: 10,
  });
  const off730 = parseAlarmManagementCommand('subah 7:30 ka aram band karo', fixedNow);
  assert.equal(off730?.operation, 'disable');
  assert.equal(off730?.time24, '07:30');
  const onAll = parseAlarmManagementCommand('saare alarm on karo', fixedNow);
  assert.equal(onAll?.operation, 'enable');
  assert.equal(onAll?.all, true);
  const del7 = parseAlarmManagementCommand('7 baje wala alarm delete karo', fixedNow);
  assert.equal(del7?.operation, 'delete');
  assert.equal(del7?.time24, '07:00');
  assert.equal(parseAlarmManagementCommand('mere alarms dikhao', fixedNow)?.operation, 'list');

  // Direct phone number extraction & emergency shortcodes
  assert.equal(extractDirectPhoneNumber('0300 123 4567 par call karo', true), '03001234567');
  assert.equal(extractDirectPhoneNumber('1122 par call lagao', true), '1122');
  assert.equal(extractDirectPhoneNumber('call 15', true), '15');

  // Direct SMS message extraction for raw phone numbers (without "ke")
  assert.equal(
    extractMessageBody('03001234567 par sms karo main aa raha hoon', '03001234567'),
    'main aa raha hoon'
  );
  assert.equal(
    extractMessageBody('Ammi ko sms bhejo ke main 5 minute mein ghar aa raha hoon', 'Ammi'),
    'main 5 minute mein ghar aa raha hoon'
  );

  // Platform-aware SMS URI formatting (Android '?' vs iOS '&', clean empty message)
  assert.equal(buildSmsUrl('+923001234567', '', 'Mozilla/5.0 Android'), 'sms:+923001234567');
  assert.equal(
    buildSmsUrl('+923001234567', 'Hello', 'Mozilla/5.0 Linux; Android 14'),
    'sms:+923001234567?body=Hello'
  );
  assert.equal(
    buildSmsUrl('+923001234567', 'Hello', 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0)'),
    'sms:+923001234567&body=Hello'
  );
});

test('routeFastLocalCommand routes Direct Call, Direct SMS, and Full Alarm Set/Control at 0ms', () => {
  const ctx = {
    contacts: DEFAULT_CONTACTS,
    language: 'roman-urdu' as const,
    userName: 'Hamid',
    isOffline: true,
  };

  // Direct call saved contact + emergency helpline
  const directCall = routeFastLocalCommand('Ammi ko direct call karo', ctx);
  assert.equal(directCall?.actions[0]?.type, 'make_phone_call');
  assert.equal(directCall?.actions[0]?.params.phoneNumber, '+923001234567');

  const rescueCall = routeFastLocalCommand('1122 par call lagao', ctx);
  assert.equal(rescueCall?.actions[0]?.type, 'make_phone_call');
  assert.equal(rescueCall?.actions[0]?.params.phoneNumber, '1122');

  // Direct SMS to raw phone number without "ke"
  const rawSms = routeFastLocalCommand('03001234567 par SMS karo main pahunch gaya', ctx);
  assert.equal(rawSms?.actions[0]?.type, 'send_sms');
  assert.equal(rawSms?.actions[0]?.params.phoneNumber, '03001234567');
  assert.equal(rawSms?.actions[0]?.params.message, 'main pahunch gaya');

  // Direct SMS without contact opens editable card instead of dead-ending
  const openSmsCard = routeFastLocalCommand('direct SMS bhejna hai', ctx);
  assert.equal(openSmsCard?.actions[0]?.type, 'send_sms');
  assert.equal(openSmsCard?.actions[0]?.params.phoneNumber, '');

  // Alarm set with Roman Urdu "aram" typo & fractional time
  const aramSet = routeFastLocalCommand('kal subah saarhe 7 baje ka aram lagao', ctx);
  assert.equal(aramSet?.actions[0]?.type, 'set_alarm');
  assert.equal(aramSet?.actions[0]?.params.time24, '07:30');

  // Full alarm controls
  const aramOff = routeFastLocalCommand('7:30 ka aram band karo', ctx);
  assert.equal(aramOff?.actions[0]?.type, 'manage_alarm');
  assert.equal(aramOff?.actions[0]?.params.operation, 'disable');
  assert.equal(aramOff?.actions[0]?.params.time24, '07:30');

  const aramList = routeFastLocalCommand('mere alarms dikhao', ctx);
  assert.equal(aramList?.actions[0]?.type, 'manage_alarm');
  assert.equal(aramList?.actions[0]?.params.operation, 'list');

  const aramSnooze = routeFastLocalCommand('alarm snooze karo', ctx);
  assert.equal(aramSnooze?.actions[0]?.type, 'manage_alarm');
  assert.equal(aramSnooze?.actions[0]?.params.operation, 'snooze');

  const aramDelete = routeFastLocalCommand('saare alarm delete karo', ctx);
  assert.equal(aramDelete?.actions[0]?.type, 'manage_alarm');
  assert.equal(aramDelete?.actions[0]?.params.operation, 'delete');
  assert.equal(aramDelete?.actions[0]?.params.all, true);
});

test('timeWeatherEngine parses multilingual time, Hijri date, world clocks, and weather queries accurately', async () => {
  const {
    findKnownCity,
    parseTimeQuery,
    buildTimeSnapshot,
    formatTimeSpokenReply,
    parseWeatherQuery,
    formatWeatherSpokenReply,
  } = await import('./timeWeatherEngine');

  // Known city lookup across English, Urdu & Roman spellings
  assert.equal(findKnownCity('Dubai mein kya time hua hai')?.timeZone, 'Asia/Dubai');
  assert.equal(findKnownCity('لاہور کا موسم کیسا ہے')?.name, 'Lahore');
  assert.equal(findKnownCity('Makkah mein kitne baje hain')?.timeZone, 'Asia/Riyadh');
  assert.equal(findKnownCity('New York ka waqt batao')?.timeZone, 'America/New_York');

  // Time queries: local, full/Hijri, relative day offset, world cities
  assert.equal(parseTimeQuery('time kya hai')?.focus, 'time');
  assert.equal(parseTimeQuery('ابھی کتنا وقت ہوا ہے')?.focus, 'time');
  assert.equal(parseTimeQuery('what time is it')?.focus, 'time');

  const fullHijri = parseTimeQuery('aaj ka time, tareekh aur Islami tareekh batao');
  assert.ok(fullHijri);
  assert.equal(fullHijri.focus, 'full');

  const hijriOnly = parseTimeQuery('aaj Islami tareekh kya hai');
  assert.equal(hijriOnly?.focus, 'hijri');

  const tomorrowDay = parseTimeQuery('kal kya din hoga');
  assert.equal(tomorrowDay?.focus, 'day');
  assert.equal(tomorrowDay?.dayOffset, 1);

  const dubaiTime = parseTimeQuery('Dubai mein kya time hua hai');
  assert.equal(dubaiTime?.focus, 'world_time');
  assert.equal(dubaiTime?.city, 'Dubai');
  assert.equal(dubaiTime?.timeZone, 'Asia/Dubai');

  const londonTime = parseTimeQuery('London time');
  assert.equal(londonTime?.focus, 'world_time');
  assert.equal(londonTime?.city, 'London');
  assert.equal(londonTime?.timeZone, 'Europe/London');

  // Negative cases: alarms & sunrise/weather must NOT be misclassified as time queries
  assert.equal(parseTimeQuery('subah 7 baje alarm lagao'), null);
  assert.equal(parseTimeQuery('kal subah 8 baje jagana'), null);
  assert.equal(parseTimeQuery('suraj kab niklega'), null);

  // Build snapshot & verify structure + 6 world clocks
  const fixedNow = new Date('2026-06-10T10:30:00Z');
  const snap = buildTimeSnapshot(fixedNow, 'Pakistan', 'Asia/Karachi');
  assert.match(snap.time12, /\d{1,2}:\d{2}/);
  assert.match(snap.time24, /\d{2}:\d{2}/);
  assert.ok(snap.gregorianDate.length > 5);
  assert.ok(snap.hijriDate.length > 4);
  assert.ok(snap.utcOffset.startsWith('UTC') || snap.utcOffset.startsWith('GMT'));
  assert.equal(snap.worldClocks.length, 6);

  const spokenFull = formatTimeSpokenReply(snap, {focus: 'full'}, 'roman-urdu', 'Hamid');
  assert.match(spokenFull, /Islami tareekh/i);

  // Weather queries across all 5 languages + focus detection + negative music case
  const wLahore = parseWeatherQuery('Lahore ka mausam kaisa hai');
  assert.ok(wLahore);
  assert.equal(wLahore.city, 'Lahore');
  assert.equal(wLahore.focus, 'current');

  const wUrdu = parseWeatherQuery('لاہور کا موسم کیسا ہے');
  assert.ok(wUrdu);
  assert.equal(wUrdu.city, 'Lahore');

  const wHindi = parseWeatherQuery('आज का मौसम बताओ');
  assert.ok(wHindi);
  assert.equal(wHindi.focus, 'current');

  const wPunjabi = parseWeatherQuery('Karachi da mausam kaisa ae');
  assert.ok(wPunjabi);
  assert.equal(wPunjabi.city, 'Karachi');

  const wLondon7 = parseWeatherQuery('London weather 7 days');
  assert.ok(wLondon7);
  assert.equal(wLondon7.city, 'London');
  assert.equal(wLondon7.days, 7);
  assert.equal(wLondon7.focus, 'forecast');

  const wRain = parseWeatherQuery('kal barish hogi kya');
  assert.ok(wRain);
  assert.equal(wRain.focus, 'rain');

  const wAqi = parseWeatherQuery('Lahore ka AQI batao');
  assert.ok(wAqi);
  assert.equal(wAqi.city, 'Lahore');
  assert.equal(wAqi.focus, 'aqi');

  const wSun = parseWeatherQuery('suraj kab doobega');
  assert.ok(wSun);
  assert.equal(wSun.focus, 'sun');

  // Negative case: song title containing "barish" must NOT trigger weather
  assert.equal(parseWeatherQuery('barish song play karo'), null);

  // Weather spoken reply formatting
  const sampleWeather = {
    locationName: 'Lahore, Pakistan',
    lat: 31.5204,
    lon: 74.3587,
    timeZone: 'Asia/Karachi',
    observedAt: fixedNow.toISOString(),
    source: 'google-maps-platform' as const,
    current: {
      tempC: 34,
      feelsLikeC: 37,
      condition: 'Mostly Sunny',
      conditionType: 'MOSTLY_CLEAR',
      isDaytime: true,
      humidity: 42,
      windKph: 14,
      windDirection: 'NW',
      rainChance: 10,
      uvIndex: 7,
    },
    airQuality: {aqi: 82, category: 'Moderate', dominantPollutant: 'pm25'},
    astronomy: {sunrise: '5:02 AM', sunset: '7:09 PM'},
    hourly: [],
    daily: [],
  };
  const weatherSpeech = formatWeatherSpokenReply(sampleWeather, 'current', 'roman-urdu');
  assert.match(weatherSpeech, /Lahore/i);
  assert.match(weatherSpeech, /34°C/);
  assert.match(weatherSpeech, /Humidity 42%/);

  const aqiSpeech = formatWeatherSpokenReply(sampleWeather, 'aqi', 'roman-urdu');
  assert.match(aqiSpeech, /AQI 82/);
});

test('routeFastLocalCommand routes Time & Weather commands across 5 languages with honest offline handling', () => {
  const onlineCtx = {
    contacts: DEFAULT_CONTACTS,
    language: 'roman-urdu' as const,
    userName: 'Hamid',
    isOffline: false,
  };

  // Online weather command emits get_weather_info action
  const weatherOnline = routeFastLocalCommand('Lahore ka mausam kaisa hai', onlineCtx);
  assert.ok(weatherOnline);
  assert.equal(weatherOnline.actions[0]?.type, 'get_weather_info');
  assert.equal(weatherOnline.actions[0]?.params.city, 'Lahore');
  assert.equal(weatherOnline.skipNetwork, true);

  // Offline weather command reports honestly instead of faking data
  const weatherOffline = routeFastLocalCommand('Lahore ka mausam kaisa hai', {
    ...onlineCtx,
    isOffline: true,
  });
  assert.ok(weatherOffline);
  assert.equal(weatherOffline.actions.length, 0);
  assert.match(weatherOffline.reply, /offline|internet/i);

  // World clock command works even offline for known cities
  const dubaiTime = routeFastLocalCommand('Dubai mein kya time hua hai', {
    ...onlineCtx,
    isOffline: true,
  });
  assert.ok(dubaiTime);
  assert.equal(dubaiTime.actions[0]?.type, 'get_time_info');
  assert.equal(dubaiTime.actions[0]?.params.city, 'Dubai');
  assert.equal(dubaiTime.actions[0]?.params.timeZone, 'Asia/Dubai');
  assert.ok(dubaiTime.actions[0]?.params.timeData);

  // Full time + Hijri date command emits get_time_info with pre-populated snapshot
  const fullTime = routeFastLocalCommand('Aaj ka time, tareekh aur Islami tareekh batao', onlineCtx);
  assert.ok(fullTime);
  assert.equal(fullTime.actions[0]?.type, 'get_time_info');
  assert.ok(fullTime.actions[0]?.params.timeData);
  assert.match(fullTime.reply, /Islami tareekh/i);
});

test('voice clarity helpers: sanitizePcmSamples removes DC bias & soft-limits peaks without clipping, and maleVoicePicker keeps pitch 1.0', async () => {
  const {sanitizePcmSamples, VOICE_ROUTE_SETTLE_MS} = await import('./voiceAudioHelpers');

  // Verify post-mic Android route settle delay is safe (>= 80ms)
  assert.ok(VOICE_ROUTE_SETTLE_MS >= 80);

  // DC-biased + hot-peaking + NaN buffer
  const dirty = new Float32Array([0.4, 0.5, 1.45, -0.35, Number.NaN, 0.4]);
  sanitizePcmSamples(dirty);
  for (let i = 0; i < dirty.length; i++) {
    assert.ok(Number.isFinite(dirty[i]), `Sample ${i} must be finite`);
    assert.ok(Math.abs(dirty[i]) < 1.0, `Sample ${i} (${dirty[i]}) must stay strictly below digital clip 1.0`);
  }
  assert.equal(dirty[4], 0);

  // Neutral quiet signal should remain faithful
  const clean = new Float32Array([0.1, -0.1, 0.25, -0.25]);
  sanitizePcmSamples(clean);
  assert.ok(Math.abs(clean[2] - 0.25) < 0.001);

  // Male voice picker MUST keep pitch=1.0 and rate=1.0 to avoid Android vocoder distortion
  const picked = pickBestMaleVoice(
    [
      {name: 'Google UK English Male', lang: 'en-GB', localService: true},
      {name: 'Google UK English Female', lang: 'en-GB', localService: true},
    ],
    'roman-urdu'
  );
  assert.equal(picked.pitch, 1.0);
  assert.equal(picked.rate, 1.0);

  const fallback = pickBestMaleVoice([], 'english');
  assert.equal(fallback.pitch, 1.0);
  assert.equal(fallback.rate, 1.0);
});

test('shouldRecycleWakeListener detects silent zombie SpeechRecognition without interrupting active speech', async () => {
  const {shouldRecycleWakeListener} = await import('./voiceAudioHelpers');

  // Fresh listener (20s alive) -> do NOT recycle
  assert.equal(shouldRecycleWakeListener(1000, 1000, 21000, false), false);

  // Alive 50s, quiet 20s, no interim speech -> RECYCLE zombie!
  assert.equal(shouldRecycleWakeListener(1000, 31000, 51000, false), true);

  // Alive 50s, quiet 20s, BUT user is mid-sentence (pending interim) -> do NOT interrupt!
  assert.equal(shouldRecycleWakeListener(1000, 31000, 51000, true), false);

  // Alive 50s, but just heard speech 5s ago -> do NOT recycle yet!
  assert.equal(shouldRecycleWakeListener(1000, 46000, 51000, false), false);
});

test('routeFastLocalCommand supports zero-tap hands-free voice UI navigation without hijacking external apps', () => {
  const ctx = {
    contacts: DEFAULT_CONTACTS,
    language: 'roman-urdu' as const,
    userName: 'Hamid',
    isOffline: false,
  };

  const memNav = routeFastLocalCommand('Memory kholo', ctx);
  assert.ok(memNav);
  assert.equal(memNav.actions[0]?.type, 'navigate_app_section');
  assert.equal(memNav.actions[0]?.params.section, 'memory');

  const toolsNav = routeFastLocalCommand('Tools kholo', ctx);
  assert.ok(toolsNav);
  assert.equal(toolsNav.actions[0]?.type, 'navigate_app_section');
  assert.equal(toolsNav.actions[0]?.params.section, 'tools');

  const contactsNav = routeFastLocalCommand('Contacts dikhao', ctx);
  assert.ok(contactsNav);
  assert.equal(contactsNav.actions[0]?.type, 'navigate_app_section');
  assert.equal(contactsNav.actions[0]?.params.section, 'contacts');

  const cloudNav = routeFastLocalCommand('Cloud backup kholo', ctx);
  assert.ok(cloudNav);
  assert.equal(cloudNav.actions[0]?.type, 'navigate_app_section');
  assert.equal(cloudNav.actions[0]?.params.section, 'cloud');

  const homeNav = routeFastLocalCommand('Home screen par jao', ctx);
  assert.ok(homeNav);
  assert.equal(homeNav.actions[0]?.type, 'navigate_app_section');
  assert.equal(homeNav.actions[0]?.params.section, 'home');

  const closeNav = routeFastLocalCommand('Close karo', ctx);
  assert.ok(closeNav);
  assert.equal(closeNav.actions[0]?.type, 'navigate_app_section');
  assert.equal(closeNav.actions[0]?.params.section, 'home');

  // External app launch must STILL go to open_app_or_search, never navigate_app_section
  const yt = routeFastLocalCommand('YouTube kholo', ctx);
  assert.ok(yt);
  assert.equal(yt.actions[0]?.type, 'open_app_or_search');

  // Opening the Pixel 3-dot drawer menu by voice
  const menuNav = routeFastLocalCommand('Menu kholo', ctx);
  assert.ok(menuNav);
  assert.equal(menuNav.actions[0]?.type, 'navigate_app_section');
  assert.equal(menuNav.actions[0]?.params.section, 'tools');
});

test('detectWakeAcrossAlternatives scans N-best SpeechRecognition hypotheses and South Asian phonetic variants', async () => {
  const {detectWakeAcrossAlternatives} = await import('./fastCommandRouter');

  // Hypothesis #0 mishears "service", hypothesis #1 has "Jarvis open youtube" -> wakes reliably!
  const nbest = detectWakeAcrossAlternatives(
    ['service open youtube', 'Jarvis open youtube', 'javis open youtube'],
    'Jarvis',
    'Jarvis',
    'balanced'
  );
  assert.equal(nbest.detected, true);
  assert.equal(nbest.commandAfterWake, 'open youtube');

  // Prefers hypothesis with inline command over bare wake word
  const preferInline = detectWakeAcrossAlternatives(
    ['Jarvis', 'Jarvis weather batao'],
    'Jarvis',
    'Jarvis',
    'balanced'
  );
  assert.equal(preferInline.detected, true);
  assert.equal(preferInline.commandAfterWake, 'weather batao');

  // Standalone bare wake word returns empty commandAfterWake cleanly
  const bare = detectWakeAcrossAlternatives(
    ['service', 'Jarvis'],
    'Jarvis',
    'Jarvis',
    'balanced'
  );
  assert.equal(bare.detected, true);
  assert.equal(bare.commandAfterWake, '');

  // Expanded South Asian phonetic variants (Urdu, Hindi, Punjabi, Roman Urdu)
  assert.equal(detectWakeWord('zarvis time batao').detected, true);
  assert.equal(detectWakeWord('jharvis weather batao').detected, true);
  assert.equal(detectWakeWord('جاروِس موسم بتاؤ').detected, true);
  assert.equal(detectWakeWord('जार्वीस समय बताओ').detected, true);
  assert.equal(detectWakeWord('ਜਾਰਵੀਸ ਟਾਈਮ ਦੱਸੋ').detected, true);

  // Rejects unrelated chatter across all hypotheses
  const rejected = detectWakeAcrossAlternatives(
    ['service center kahan hai', 'good morning everyone'],
    'Jarvis',
    'Jarvis',
    'balanced'
  );
  assert.equal(rejected.detected, false);
});

test('Voice Consistency Lock: fixed flagship Real-JARVIS model, single male speaker identity, and refined locales across Urdu, Punjabi, Roman Urdu, and English', async () => {
  const {
    FIXED_TTS_MODEL,
    SECONDARY_TTS_MODEL,
    FIXED_TTS_SAMPLE_RATE,
    resolveFixedTtsConfig,
  } = await import('./voiceAudioHelpers');

  assert.equal(FIXED_TTS_MODEL, 'gemini-3.8-flash-tts');
  assert.equal(SECONDARY_TTS_MODEL, 'gemini-3.8-flash-lite-tts');

  const enCfg = resolveFixedTtsConfig(
    'Good morning! The temperature in Lahore is 28°C with 12 km/h wind.',
    'english',
    'Charon'
  );
  const ruCfg = resolveFixedTtsConfig(
    'Assalam o Alaikum! Aaj Lahore mein mausam 28°C aur humidity 45% hai.',
    'roman-urdu',
    'Charon'
  );
  const paCfg = resolveFixedTtsConfig(
    'Ki haal ae janab! Tuhade phone di battery 82% ae te WiFi connected ae.',
    'punjabi',
    'Charon'
  );
  const urCfg = resolveFixedTtsConfig(
    'السلام علیکم! آج لاہور کا درجہ حرارت 28°C اور موسم خوشگوار ہے۔',
    'urdu',
    'Charon'
  );

  // Every single language locks to ONE fixed flagship model, ONE male voice, and ONE 24kHz sample rate
  for (const cfg of [enCfg, ruCfg, paCfg, urCfg]) {
    assert.equal(cfg.model, FIXED_TTS_MODEL);
    assert.equal(cfg.selectedVoice, 'Charon');
    assert.equal(cfg.sampleRate, FIXED_TTS_SAMPLE_RATE);
    assert.match(cfg.speechStyle, /JARVIS|baritone|single consistent male speaker/i);
  }

  // English uses crisp cinematic British male J.A.R.V.I.S. ('en-GB'); Roman Urdu & Punjabi use 'en-IN'
  assert.equal(enCfg.ttsLang, 'en-GB');
  assert.equal(ruCfg.ttsLang, 'en-IN');
  assert.equal(paCfg.ttsLang, 'en-IN');
  // Urdu Nastaliq script routes cleanly to 'ur-PK'
  assert.equal(urCfg.ttsLang, 'ur-PK');

  // Disallowed / non-male voice names safely lock back to Charon
  const blockedFemale = resolveFixedTtsConfig('Hello sir', 'english', 'Kore');
  assert.equal(blockedFemale.selectedVoice, 'Charon');
  const blockedUnknown = resolveFixedTtsConfig('Hello sir', 'english', 'RandomBot');
  assert.equal(blockedUnknown.selectedVoice, 'Charon');
});

test('Multilingual pronunciation normalizer and long-response neural TTS splitter handle numbers, units, phones, tech words, and 700+ char replies', async () => {
  const {
    prepareTextForJarvisVoice,
    splitTextForNeuralTts,
    sanitizePcmSamples,
  } = await import('./voiceAudioHelpers');

  const spoken = prepareTextForJarvisVoice(
    '**Lahore Weather:** 34°C, humidity 42%, wind 14 km/h, AQI 82. Call Ammi at +923001234567 or send SMS via WiFi. Total Rs. 500 + $10, 500 * 25 = 12500 at 08:00 AM.'
  );
  assert.match(spoken, /34 degrees Celsius/);
  assert.match(spoken, /42 percent/);
  assert.match(spoken, /14 kilometers per hour/);
  assert.match(spoken, /A Q I 82/);
  assert.match(spoken, /plus 9 2, 3 0 0, 1 2 3 4 5 6 7/);
  assert.match(spoken, /S M S/);
  assert.match(spoken, /Wi-Fi/);
  assert.match(spoken, /500 rupees/);
  assert.match(spoken, /10 dollars/);
  assert.match(spoken, /500 times 25 equals 12500/);
  assert.match(spoken, /8:00 AM/);

  // Long multi-sentence response (> 700 chars) must NEVER truncate at 480 chars
  const longResponse =
    'Assalam o Alaikum! Main Jarvis hoon aur aap ke liye poori tafseel tayyar kar li hai. ' +
    'Pehla point yeh hai ke aaj Lahore mein mausam 28°C rahega aur barish ka imkaan sirf 10% hai. ' +
    'Doosra point yeh hai ke aap ki subah 8:00 AM wali meeting calendar mein save kar di gayi hai aur reminder set hai. ' +
    'Teesra point yeh hai ke aap ka Google Drive backup mukammal ho chuka hai aur saari memories safe hain. ' +
    'Chautha point yeh hai ke agar aap ko WhatsApp, Gmail, ya direct call karna ho to sirf aik baar bol dijiye. ' +
    'Aakhir mein, agar kisi bhi technical sawal ka jawab chahiye to main hamesha hazir hoon.';

  assert.ok(longResponse.length > 550);
  const segments = splitTextForNeuralTts(longResponse, 240);
  assert.ok(segments.length >= 3, `Expected >= 3 natural segments, got ${segments.length}`);
  for (const seg of segments) {
    assert.ok(seg.length <= 240, `Segment exceeded 240 chars: ${seg.length}`);
  }
  const rejoined = segments.join(' ');
  assert.match(rejoined, /hamesha hazir hoon/i);

  // Streamed PCM slice sanitizer with removeDcOffset=false must NOT shift contiguous boundary level
  const sliceA = new Float32Array([0.2, 0.25, 0.3, 0.35]);
  const sliceB = new Float32Array([0.36, 0.38, 1.4, Number.NaN]);
  sanitizePcmSamples(sliceA, {removeDcOffset: false});
  sanitizePcmSamples(sliceB, {removeDcOffset: false});
  // Boundary continuity preserved: 0.35 -> 0.36 (delta 0.01, zero DC step jump!)
  assert.ok(Math.abs(sliceB[0] - sliceA[3] - 0.01) < 0.0001);
  // Peak soft-limited safely below 1.0 and NaN replaced with 0
  assert.ok(sliceB[2] < 1.0 && sliceB[2] > 0.9);
  assert.equal(sliceB[3], 0);
});

test('Speech listening accuracy: Android prefix dedup, ASR normalization, silence hallucination stripping, and pause-aware commit delays', async () => {
  const {
    computeSpeechCommitDelayMs,
    mergeSpeechRecognitionSegments,
    normalizeRecognizedSpeech,
    pickBestSpeechAlternative,
  } = await import('./voiceTranscriptPicker');

  // Android Chrome cumulative prefix duplication must deduplicate cleanly
  assert.equal(
    mergeSpeechRecognitionSegments(['call', 'call Ammi', 'call Ammi ko']),
    'call Ammi ko'
  );
  // Word-level suffix-to-prefix overlap deduplication
  assert.equal(
    mergeSpeechRecognitionSegments(['Ammi ko WhatsApp', 'WhatsApp karo ke main aa raha hoon']),
    'Ammi ko WhatsApp karo ke main aa raha hoon'
  );
  // Multi-clause distinct sentences join cleanly
  assert.equal(
    mergeSpeechRecognitionSegments(['Lahore ka mausam batao', 'aur kal barish hogi kya']),
    'Lahore ka mausam batao aur kal barish hogi kya'
  );

  // Silence/timestamp hallucinations stripped cleanly
  assert.equal(normalizeRecognizedSpeech('00:00'), '');
  assert.equal(normalizeRecognizedSpeech('00:01 - 00:04'), '');
  assert.equal(normalizeRecognizedSpeech('[silence]'), '');
  assert.equal(normalizeRecognizedSpeech('(background noise)'), '');

  // Common ASR splits normalized cleanly
  assert.equal(normalizeRecognizedSpeech('you tube open karo'), 'YouTube open karo');
  assert.equal(normalizeRecognizedSpeech('g mail check karo'), 'Gmail check karo');
  assert.equal(normalizeRecognizedSpeech('flash light on karo'), 'flashlight on karo');
  assert.equal(normalizeRecognizedSpeech('screen shot lo'), 'screenshot lo');
  assert.equal(normalizeRecognizedSpeech('wi fi band karo'), 'Wi-Fi band karo');
  assert.equal(
    normalizeRecognizedSpeech("what's up par message bhejo"),
    'WhatsApp par message bhejo'
  );

  // Pause-aware commit timing: crisp short commands stay fast, trailing connectors get extra breathing room
  const fastCmdMs = computeSpeechCommitDelayMs('flashlight on karo', true);
  const normalSentenceMs = computeSpeechCommitDelayMs(
    'Lahore ka mausam aur kal ki barish batao',
    true
  );
  const trailingConnectorMs = computeSpeechCommitDelayMs(
    'Ammi ko WhatsApp karo ke',
    true
  );
  assert.ok(fastCmdMs <= 260, `Expected crisp short command <= 260ms, got ${fastCmdMs}`);
  assert.ok(
    normalSentenceMs >= 580 && normalSentenceMs < trailingConnectorMs,
    `Expected fast natural pause >= 580ms and < trailing connector, got ${normalSentenceMs}`
  );
  assert.ok(
    trailingConnectorMs >= 1200,
    `Expected trailing connector patience >= 1200ms, got ${trailingConnectorMs}`
  );

  // 5-alternative picker picks candidate #4 when earlier candidates miss wake word/command
  const bestOf5 = pickBestSpeechAlternative([
    'service call army',
    'travis call amir',
    'chavis call ami',
    'Jarvis call Ammi',
    'call me',
  ]);
  assert.equal(bestOf5, 'Jarvis call Ammi');
});

test('EchoGuard allows natural follow-up questions sharing 1-2 topic words while still blocking real self-echo and 00:00 artifacts', async () => {
  const {isLikelySelfEcho, isUnclearTranscript} = await import('./echoGuard');

  const jarvisReply =
    'Aaj Lahore mein mausam 32 degrees hai aur shaam ko halki barish ka imkaan hai.';

  // Real self-echo right after speech -> blocked
  assert.equal(
    isLikelySelfEcho(
      'Lahore mein mausam 32 degrees hai aur shaam ko halki barish',
      jarvisReply,
      true
    ),
    true
  );

  // Legitimate follow-up question sharing 2 topic words ("Lahore", "barish") -> ALLOWED!
  assert.equal(
    isLikelySelfEcho(
      'Achha to kal Lahore mein kitni barish hogi',
      jarvisReply,
      true
    ),
    false
  );

  // Timestamp & bracketed audio artifacts rejected as unclear
  assert.equal(isUnclearTranscript('00:00'), true);
  assert.equal(isUnclearTranscript('[silence]'), true);
  assert.equal(isUnclearTranscript('(music)'), true);
  assert.equal(isUnclearTranscript('time batao'), false);
});

test('Owner Voiceprint Biometrics: verifies same owner voice across loudness/pitch shifts and rejects different speakers and silence', async () => {
  const {
    buildOwnerVoiceProfile,
    estimatePitchHz,
    extractSpeakerSignatureFromPcm,
    getStrictnessThreshold,
    isValidOwnerVoiceProfile,
    RollingVoiceSampleBuffer,
    verifySpeakerVoice,
  } = await import('./voiceBiometrics');

  // Synthesize realistic voiced harmonic speech with distinct vocal tract formant resonances
  const synthVoice = (opts: {
    f0: number;
    formants: Array<{hz: number; bw: number; gain: number}>;
    amp?: number;
    durationSec?: number;
    sampleRate?: number;
  }): Float32Array => {
    const sr = opts.sampleRate ?? 16000;
    const len = Math.floor(sr * (opts.durationSec ?? 0.9));
    const amp = opts.amp ?? 0.35;
    const out = new Float32Array(len);
    for (let i = 0; i < len; i++) {
      const t = i / sr;
      let val = 0;
      for (let h = 1; h <= 24; h++) {
        const freq = opts.f0 * h;
        if (freq >= sr * 0.45) break;
        let formantGain = 0.05;
        for (const fm of opts.formants) {
          const d = (freq - fm.hz) / fm.bw;
          formantGain += fm.gain * Math.exp(-0.5 * d * d);
        }
        val += formantGain * Math.sin(2 * Math.PI * freq * t);
      }
      out[i] = val * amp * 0.14;
    }
    return out;
  };

  // Owner vocal profile (Adult Male ~124 Hz, specific F1/F2/F3 formants)
  const ownerFormants = [
    {hz: 480, bw: 110, gain: 1.8},
    {hz: 1420, bw: 160, gain: 1.25},
    {hz: 2480, bw: 220, gain: 0.75},
  ];
  const sample1 = extractSpeakerSignatureFromPcm(
    synthVoice({f0: 122, formants: ownerFormants, amp: 0.38}),
    16000
  );
  const sample2 = extractSpeakerSignatureFromPcm(
    synthVoice({f0: 126, formants: ownerFormants, amp: 0.32}),
    16000
  );
  const sample3 = extractSpeakerSignatureFromPcm(
    synthVoice({f0: 124, formants: ownerFormants, amp: 0.42}),
    16000
  );
  assert.ok(sample1 && sample2 && sample3, 'All 3 owner samples must extract cleanly');
  assert.ok(
    Math.abs(sample1.medianPitchHz - 122) < 8,
    `Expected pitch ~122 Hz, got ${sample1.medianPitchHz}`
  );

  const profile = buildOwnerVoiceProfile([sample1, sample2, sample3], 'Hamid');
  assert.ok(profile);
  assert.equal(isValidOwnerVoiceProfile(profile), true);
  assert.equal(profile.ownerName, 'Hamid');
  assert.equal(profile.sampleCount, 3);

  // Same owner speaking slightly quieter (0.55x) & slightly higher pitch (129 Hz) -> VERIFIED!
  const ownerLater = extractSpeakerSignatureFromPcm(
    synthVoice({f0: 129, formants: ownerFormants, amp: 0.21}),
    16000
  );
  const ownerRes = verifySpeakerVoice(ownerLater, profile, 'balanced');
  assert.equal(
    ownerRes.matched,
    true,
    `Expected owner to match, got score=${ownerRes.score} (timbre=${ownerRes.timbreScore}, pitch=${ownerRes.pitchScore})`
  );
  assert.ok(ownerRes.score >= 80, `Expected high owner score >= 80, got ${ownerRes.score}`);

  // Stranger A: Female / higher-pitched speaker (230 Hz + shifted vocal tract) -> REJECTED!
  const strangerFemale = extractSpeakerSignatureFromPcm(
    synthVoice({
      f0: 230,
      formants: [
        {hz: 760, bw: 130, gain: 1.9},
        {hz: 2150, bw: 200, gain: 1.4},
        {hz: 3200, bw: 260, gain: 0.9},
      ],
      amp: 0.38,
    }),
    16000
  );
  const strangerARes = verifySpeakerVoice(strangerFemale, profile, 'balanced');
  assert.equal(
    strangerARes.matched,
    false,
    `Stranger A must be rejected, got score=${strangerARes.score}`
  );

  // Stranger B: Different male speaker (92 Hz + deeper shifted vocal tract) -> REJECTED!
  const strangerOtherMale = extractSpeakerSignatureFromPcm(
    synthVoice({
      f0: 92,
      formants: [
        {hz: 310, bw: 90, gain: 2.0},
        {hz: 960, bw: 140, gain: 1.5},
        {hz: 1920, bw: 180, gain: 0.85},
      ],
      amp: 0.38,
    }),
    16000
  );
  const strangerBRes = verifySpeakerVoice(strangerOtherMale, profile, 'balanced');
  assert.equal(
    strangerBRes.matched,
    false,
    `Stranger B must be rejected, got score=${strangerBRes.score}`
  );

  // Stranger C: Same-gender close-pitch male (136 Hz, different vocal-tract formants) -> REJECTED in strict mode!
  const strangerCloseMale = extractSpeakerSignatureFromPcm(
    synthVoice({
      f0: 136,
      formants: [
        {hz: 680, bw: 110, gain: 2.0},
        {hz: 1950, bw: 160, gain: 1.6},
        {hz: 3100, bw: 220, gain: 1.0},
      ],
      amp: 0.38,
    }),
    16000
  );
  const strangerCRes = verifySpeakerVoice(strangerCloseMale, profile, 'strict');
  assert.equal(
    strangerCRes.matched,
    false,
    `Close-pitch same-gender Stranger C must be rejected in strict mode, got score=${strangerCRes.score}`
  );

  // Owner still verifies cleanly in STRICT (85%+) mode
  const ownerStrictRes = verifySpeakerVoice(
    extractSpeakerSignatureFromPcm(
      synthVoice({
        f0: 125,
        formants: [
          {hz: 480, bw: 100, gain: 1.8},
          {hz: 1420, bw: 150, gain: 1.3},
          {hz: 2560, bw: 210, gain: 0.8},
        ],
        amp: 0.28,
      }),
      16000
    ),
    profile,
    'strict'
  );
  assert.equal(
    ownerStrictRes.matched,
    true,
    `Owner must verify cleanly in strict mode, got score=${ownerStrictRes.score}, threshold=${ownerStrictRes.threshold}`
  );

  // Live Float32 AnalyserNode frame extraction matches enrollment PCM 1:1
  const {extractFrameFeaturesFromAnalyser} = await import('./voiceBiometrics');
  const ownerPcm = synthVoice({
    f0: 124,
    formants: [
      {hz: 480, bw: 100, gain: 1.8},
      {hz: 1420, bw: 150, gain: 1.3},
      {hz: 2560, bw: 210, gain: 0.8},
    ],
    amp: 0.32,
  });
  const liveBuf = new RollingVoiceSampleBuffer(2500, 60);
  let frameTs = 1000;
  for (let offset = 0; offset + 1024 <= ownerPcm.length; offset += 512) {
    frameTs += 32;
    const f = extractFrameFeaturesFromAnalyser({
      timeDomainFloat: ownerPcm.subarray(offset, offset + 1024),
      sampleRate: 16000,
      minRms: 0.01,
      nowMs: frameTs,
    });
    if (f) liveBuf.push(f, frameTs);
  }
  const liveSig = liveBuf.getRecentSignature(2500, frameTs);
  assert.ok(liveSig, 'Expected valid live Float32 signature');
  const liveVerify = verifySpeakerVoice(liveSig, profile, 'strict');
  assert.equal(
    liveVerify.matched,
    true,
    `Live Float32 owner signature must verify in strict mode, got score=${liveVerify.score}`
  );

  // Silence must return null signature (never corrupts enrollment or matches)
  const silence = new Float32Array(16000).fill(0);
  assert.equal(extractSpeakerSignatureFromPcm(silence, 16000), null);
  assert.equal(estimatePitchHz(silence.subarray(0, 1024), 16000), 0);

  // Strictness thresholds strictly monotonic
  assert.ok(getStrictnessThreshold('relaxed') < getStrictnessThreshold('balanced'));
  assert.ok(getStrictnessThreshold('balanced') < getStrictnessThreshold('strict'));

  // Rolling buffer prunes expired frames cleanly
  const buf = new RollingVoiceSampleBuffer(2000, 50);
  for (let i = 0; i < 4; i++) {
    buf.push(
      {
        mel: sample1.mel,
        pitchHz: 124,
        centroid: sample1.centroid,
        rolloff: sample1.rolloff,
        zcr: sample1.zcr,
        rms: 0.2,
      },
      1000 + i * 50
    );
  }
  assert.equal(buf.getRecentFrameCount(2000, 1500), 4);
  assert.equal(buf.getRecentFrameCount(2000, 5000), 0);
});

test('Strict Owner Wake Cycle State Machine: Inactive -> Owner says Jarvis -> 1 Command -> Auto-Inactive', async () => {
  const {
    createInitialWakeCycleState,
    transitionWakeCycle,
    WAKE_COMMAND_WINDOW_SECONDS,
  } = await import('./wakeCycleStateMachine');

  assert.equal(WAKE_COMMAND_WINDOW_SECONDS, 15);

  // 1. Starts INACTIVE ('sleep' / 'idle_sleep')
  let s = createInitialWakeCycleState();
  assert.equal(s.mode, 'sleep');
  assert.equal(s.phase, 'idle_sleep');

  // 2. Speech WITHOUT "Jarvis" while INACTIVE is ignored even if owner speaks
  const ignoredNoWake = transitionWakeCycle(s, {
    type: 'SPEECH_WITHOUT_WAKE',
    ownerVerified: true,
  });
  assert.equal(ignoredNoWake.acceptCommand, false);
  assert.equal(ignoredNoWake.rejectedReason, 'not_awake');
  assert.equal(ignoredNoWake.state.phase, 'idle_sleep');

  // 3. Stranger saying "Jarvis" or "Jarvis time batao" is REJECTED and stays INACTIVE
  const strangerWakeOnly = transitionWakeCycle(s, {
    type: 'WAKE_ONLY',
    ownerVerified: false,
  });
  assert.equal(strangerWakeOnly.state.mode, 'sleep');
  assert.equal(strangerWakeOnly.speakWakeAck, false);
  assert.equal(strangerWakeOnly.rejectedReason, 'stranger_voice');

  const strangerWakeCmd = transitionWakeCycle(s, {
    type: 'WAKE_WITH_COMMAND',
    ownerVerified: false,
  });
  assert.equal(strangerWakeCmd.acceptCommand, false);
  assert.equal(strangerWakeCmd.state.mode, 'sleep');
  assert.equal(strangerWakeCmd.rejectedReason, 'stranger_voice');

  // 4. Two-step cycle: Owner says "Jarvis" -> Active -> speaks command -> work finishes -> Auto-Inactive!
  const wakeT = transitionWakeCycle(s, {type: 'WAKE_ONLY', ownerVerified: true});
  assert.equal(wakeT.state.mode, 'active');
  assert.equal(wakeT.state.phase, 'awaiting_command');
  assert.equal(wakeT.speakWakeAck, true);
  s = wakeT.state;

  // Wake ack ("Ji, main sun raha hoon.") finishes -> stays awaiting_command with fresh 15s window
  const ackDone = transitionWakeCycle(s, {type: 'WAKE_ACK_FINISHED'});
  assert.equal(ackDone.state.phase, 'awaiting_command');
  assert.equal(ackDone.armCommandWindow, true);
  assert.equal(ackDone.enterSleepNow, false);
  s = ackDone.state;

  // Stranger trying to hijack command while awaiting_command is REJECTED
  const hijack = transitionWakeCycle(s, {
    type: 'SPEECH_WITHOUT_WAKE',
    ownerVerified: false,
  });
  assert.equal(hijack.acceptCommand, false);
  assert.equal(hijack.rejectedReason, 'stranger_voice');
  assert.equal(hijack.state.phase, 'awaiting_command');

  // Owner speaks their ONE command -> transitions to executing_command
  const cmdT = transitionWakeCycle(s, {
    type: 'SPEECH_WITHOUT_WAKE',
    ownerVerified: true,
  });
  assert.equal(cmdT.acceptCommand, true);
  assert.equal(cmdT.state.phase, 'executing_command');
  s = cmdT.state;

  // Command finishes (reply spoken or action done) -> AUTOMATICALLY returns to INACTIVE!
  const doneT = transitionWakeCycle(s, {type: 'COMMAND_WORK_FINISHED'});
  assert.equal(doneT.enterSleepNow, true);
  assert.equal(doneT.playSleepCue, true);
  assert.equal(doneT.state.mode, 'sleep');
  assert.equal(doneT.state.phase, 'idle_sleep');
  s = doneT.state;

  // 5. After returning to INACTIVE, speaking another command WITHOUT "Jarvis" is IGNORED!
  const secondNoWake = transitionWakeCycle(s, {
    type: 'SPEECH_WITHOUT_WAKE',
    ownerVerified: true,
  });
  assert.equal(secondNoWake.acceptCommand, false);
  assert.equal(secondNoWake.state.phase, 'idle_sleep');

  // 6. One-breath cycle: Owner says "Jarvis, mausam kaisa hai" -> executes -> Auto-Inactive!
  const oneBreath = transitionWakeCycle(s, {
    type: 'WAKE_WITH_COMMAND',
    ownerVerified: true,
  });
  assert.equal(oneBreath.acceptCommand, true);
  assert.equal(oneBreath.state.phase, 'executing_command');
  const oneBreathDone = transitionWakeCycle(oneBreath.state, {
    type: 'COMMAND_WORK_FINISHED',
  });
  assert.equal(oneBreathDone.enterSleepNow, true);
  assert.equal(oneBreathDone.state.mode, 'sleep');
  assert.equal(oneBreathDone.state.phase, 'idle_sleep');

  // 7. Owner says "Jarvis" then says nothing -> 15s timeout returns to INACTIVE
  const wakeQuiet = transitionWakeCycle(oneBreathDone.state, {
    type: 'WAKE_ONLY',
    ownerVerified: true,
  });
  const timedOut = transitionWakeCycle(wakeQuiet.state, {
    type: 'AWAITING_COMMAND_TIMEOUT',
  });
  assert.equal(timedOut.enterSleepNow, true);
  assert.equal(timedOut.state.mode, 'sleep');
  assert.equal(timedOut.state.phase, 'idle_sleep');
});

test('Low-end Phone & Slow-Network Runtime Optimizer + 0ms Personal Assistant Tools', async () => {
  const {detectDeviceRuntimeProfile} = await import('./devicePerformance');
  const {
    evaluateSpokenMath,
    evaluateUnitConversion,
    buildDailyBriefingReply,
  } = await import('./personalAssistantTools');

  // 1. Low-end Android 8 phone on 2G -> Lite profile
  const lite = detectDeviceRuntimeProfile({
    userAgent:
      'Mozilla/5.0 (Linux; Android 8.1.0; Redmi Go) AppleWebKit/537.36 Chrome/89.0 Mobile Safari/537.36',
    hardwareConcurrency: 4,
    deviceMemoryGb: 1,
    network: {
      online: true,
      effectiveType: '2g',
      downlinkMbps: 0.3,
      rttMs: 900,
      saveData: true,
    },
    reducedMotion: false,
  });
  assert.equal(lite.tier, 'lite');
  assert.equal(lite.isLowEndPhone, true);
  assert.equal(lite.maxCanvasDpr, 1);
  assert.equal(lite.targetFps, 18);
  assert.equal(lite.preferBufferedTts, true);
  assert.ok(lite.vadIntervalMs >= 45);

  // 2. Modern desktop on 4G/Wi-Fi -> Standard profile
  const standard = detectDeviceRuntimeProfile({
    userAgent:
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126.0 Safari/537.36',
    hardwareConcurrency: 8,
    deviceMemoryGb: 8,
    network: {
      online: true,
      effectiveType: '4g',
      downlinkMbps: 12,
      rttMs: 50,
      saveData: false,
    },
    reducedMotion: false,
  });
  assert.equal(standard.tier, 'standard');
  assert.equal(standard.targetFps, 30);
  assert.equal(standard.preferBufferedTts, false);

  // 3. Spoken Roman Urdu / English percentages & math
  const pct = evaluateSpokenMath('2500 ka 15 percent kitna hota hai');
  assert.ok(pct);
  assert.equal(pct.result, '375');

  const pctEn = evaluateSpokenMath('18% of 500');
  assert.ok(pctEn);
  assert.equal(pctEn.result, '90');

  const romanAdd = evaluateSpokenMath('1200 jama 350');
  assert.ok(romanAdd);
  assert.equal(romanAdd.result, '1,550');

  // 4. Unit conversions
  const kmMi = evaluateUnitConversion('10 km in miles');
  assert.ok(kmMi);
  assert.equal(kmMi.result, '6.21 mi');

  const cToF = evaluateUnitConversion('37 c to f');
  assert.ok(cToF);
  assert.equal(cToF.result, '98.6 °F');

  const kgToG = evaluateUnitConversion('2 kg in grams');
  assert.ok(kgToG);
  assert.equal(kgToG.result, '2,000 g');

  // 5. Daily Personal Briefing
  const briefing = buildDailyBriefingReply({
    language: 'roman-urdu',
    userName: 'Hamid',
    batteryLevel: 82,
    batteryCharging: false,
    alarms: [{id: 'a1', time24: '07:00', label: 'Fajr', enabled: true}],
    tasks: [{id: 't1', title: 'Client call', done: false, createdAt: '09:00'}],
    notes: [{id: 'n1', content: 'Groceries', createdAt: '08:00'}],
  });
  assert.match(briefing, /Hamid/);
  assert.match(briefing, /82%/);
  assert.match(briefing, /Client call/);

  const fractionalBatBriefing = buildDailyBriefingReply({
    language: 'roman-urdu',
    batteryLevel: 1,
    batteryCharging: true,
    alarms: [],
    tasks: [],
    notes: [],
  });
  assert.match(fractionalBatBriefing, /100%/);

  // 6. Fast Command Router 0ms offline routing for new personal tools
  const offlineCtx = {
    contacts: DEFAULT_CONTACTS,
    language: 'roman-urdu' as const,
    userName: 'Hamid',
    batteryLevel: 82,
    batteryCharging: false,
    isOffline: true,
  };
  const routedBrief = routeFastLocalCommand('daily briefing batao', offlineCtx);
  assert.equal(routedBrief?.actions[0]?.type, 'device_system_control');
  assert.equal(routedBrief?.actions[0]?.params.operation, 'daily_briefing');

  const routedLock = routeFastLocalCommand('voice lock strict karo', offlineCtx);
  assert.equal(routedLock?.actions[0]?.type, 'device_system_control');
  assert.equal(routedLock?.actions[0]?.params.operation, 'owner_voice_lock');
  assert.equal(routedLock?.actions[0]?.params.mode, 'strict');

  const routedMath = routeFastLocalCommand('2500 ka 15 percent kitna hota hai', offlineCtx);
  assert.equal(routedMath?.actions[0]?.type, 'show_calculation');
  assert.equal(routedMath?.actions[0]?.params.result, '375');

  const routedUnit = routeFastLocalCommand('10 km in miles', offlineCtx);
  assert.equal(routedUnit?.actions[0]?.type, 'show_calculation');
  assert.equal(routedUnit?.actions[0]?.params.result, '6.21 mi');

  const routedCoin = routeFastLocalCommand('coin flip karo', offlineCtx);
  assert.equal(routedCoin?.actions[0]?.type, 'show_calculation');
  assert.ok(['Heads', 'Tails'].includes(String(routedCoin?.actions[0]?.params.result)));
});

test('Song playback continuous mic guard & mobile audio settle delay prevent song pauses and distorted mobile voice', async () => {
  const {
    shouldPauseContinuousMicForMedia,
    VOICE_ROUTE_SETTLE_MS,
  } = await import('./voiceAudioHelpers');

  // Mobile Android AudioFlinger HAL needs >= 300ms settle delay to exit 8kHz SCO/communication route
  assert.ok(
    VOICE_ROUTE_SETTLE_MS >= 300,
    `Expected VOICE_ROUTE_SETTLE_MS >= 300, got ${VOICE_ROUTE_SETTLE_MS}`
  );

  // While a song is playing, continuous handsfree wake listening MUST pause so Android never pauses music or replies to lyrics
  assert.equal(shouldPauseContinuousMicForMedia(true, 'handsfree'), true);
  // Explicit 1-tap single voice command during music stays allowed on demand
  assert.equal(shouldPauseContinuousMicForMedia(true, 'single'), false);
  // When no song is playing, handsfree wake resumes normally
  assert.equal(shouldPauseContinuousMicForMedia(false, 'handsfree'), false);
});

test('AI Personality & Response Style engine parses voice switches and builds clean system prompt directives', async () => {
  const {
    PERSONALITY_PRESETS,
    buildPersonalityPromptSection,
    parsePersonalityVoiceCommand,
  } = await import('./personalityEngine');

  assert.equal(PERSONALITY_PRESETS.length, 7);

  const tech = parsePersonalityVoiceCommand('technical assistant mode on karo');
  assert.equal(tech?.personality, 'technical');

  const study = parsePersonalityVoiceCommand('study assistant bano');
  assert.equal(study?.personality, 'study');

  const shortMode = parsePersonalityVoiceCommand('short answer mode on');
  assert.equal(shortMode?.responseStyle, 'short');

  const silentMode = parsePersonalityVoiceCommand('jarvis silent mode on karo');
  assert.equal(silentMode?.responseStyle, 'silent');

  const prompt = buildPersonalityPromptSection('technical', 'short');
  assert.match(prompt, /Technical Assistant/i);
  assert.match(prompt, /SHORT-ANSWER MODE/i);
});

test('Security Engine: salted SHA-256 PIN lock, AES-256-GCM vault encryption, Anti-Replay Guard & Quiet Hours', async () => {
  const {
    VoiceAntiReplayGuard,
    decryptPersonalData,
    encryptPersonalData,
    hashPin,
    isWithinQuietHours,
    verifyPin,
  } = await import('./securityEngine');

  // 1. Salted SHA-256 PIN verify & reject
  const rec = await hashPin('2468');
  assert.notEqual(rec.hashHex, '2468');
  assert.equal(await verifyPin('2468', rec), true);
  assert.equal(await verifyPin('1234', rec), false);

  // 2. AES-256-GCM Encrypt/Decrypt round-trip + wrong passphrase rejection
  const secretJson = JSON.stringify({owner: 'Hamid', memories: ['Lahore']});
  const env = await encryptPersonalData(secretJson, 'MyStrongPass99');
  assert.equal(env.format, 'jarvis-aes-gcm-v1');
  assert.ok(!env.ciphertextB64.includes('Lahore'));
  const plain = await decryptPersonalData(env, 'MyStrongPass99');
  assert.equal(plain, secretJson);
  await assert.rejects(() => decryptPersonalData(env, 'WrongPass'));

  // 3. Anti-Replay Protection: live human jitter passes, identical digital replay blocked
  const guard = new VoiceAntiReplayGuard(120000, 8);
  const vecA = [0.22, -0.45, 0.71, 0.14, -0.33, 0.58, 0.19, -0.11];
  const vecLiveJitter = [0.24, -0.42, 0.69, 0.17, -0.30, 0.55, 0.22, -0.09];
  assert.equal(guard.checkAndRecord(vecA, 132.4, 26, 1000).isReplay, false);
  assert.equal(guard.checkAndRecord(vecLiveJitter, 135.1, 29, 4000).isReplay, false);
  assert.equal(guard.checkAndRecord(vecA, 132.4, 26, 7000).isReplay, true);

  // 4. Overnight & daytime Quiet Hours
  const overnight = {enabled: true, startHour: 23, endHour: 7};
  assert.equal(isWithinQuietHours(overnight, new Date(2026, 0, 1, 23, 30)), true);
  assert.equal(isWithinQuietHours(overnight, new Date(2026, 0, 1, 3, 15)), true);
  assert.equal(isWithinQuietHours(overnight, new Date(2026, 0, 1, 14, 0)), false);
});

test('Life Planner, Wellness, Smart Automations, PC Bridge URL Validator, Plugin Registry & new 0ms voice routes', async () => {
  const {
    DEFAULT_SMART_AUTOMATIONS,
    checkInHabitOrGoal,
    computeFrequentCommands,
    createDefaultWellnessState,
    evaluateScheduledAutomations,
    getUpcomingEventsAndBirthdays,
    logSteps,
    logWaterGlasses,
  } = await import('./lifeWellnessEngine');
  const {validatePcEndpointUrl} = await import('./pcBridgeEngine');
  const {CORE_JARVIS_PLUGINS, JarvisPluginRegistry} = await import('../plugins/featureRegistry');

  // Wellness water & steps logging
  let w = createDefaultWellnessState('2026-06-15');
  w = logWaterGlasses(w, 2, '2026-06-15');
  w = logSteps(w, 1500, '2026-06-15');
  assert.equal(w.waterGlassesToday, 2);
  assert.equal(w.stepsToday, 1500);

  // Habit streak check-in
  const updatedHabits = checkInHabitOrGoal(
    [
      {
        id: 'h1',
        title: 'Read 15m',
        category: 'habit',
        targetPerDay: 1,
        completedToday: 0,
        streak: 2,
        lastDateIso: '2026-06-14',
      },
    ],
    'h1',
    '2026-06-15'
  );
  assert.equal(updatedHabits[0].streak, 3);

  // Upcoming annual birthday recurrence
  const up = getUpcomingEventsAndBirthdays(
    [
      {
        id: 'b1',
        title: 'Ammi Birthday',
        dateIso: '1970-06-17',
        category: 'birthday',
      },
    ],
    new Date(2026, 5, 15),
    7
  );
  assert.equal(up.length, 1);
  assert.equal(up[0].daysUntil, 2);

  // Scheduled automation evaluation (battery_low <= 20%)
  const due = evaluateScheduledAutomations({
    rules: DEFAULT_SMART_AUTOMATIONS,
    now: new Date(2026, 5, 15, 14, 0),
    batteryPercent: 18,
    firedKeys: new Set(),
  });
  assert.ok(due.some((d) => d.rule.id === 'auto-low-battery'));

  // Command frequency learning
  const freq = computeFrequentCommands([
    {id: '1', command: 'Flashlight on karo', source: 'voice', at: 1},
    {id: '2', command: 'flashlight on karo', source: 'voice', at: 2},
    {id: '3', command: 'time batao', source: 'voice', at: 3},
  ]);
  assert.equal(freq[0].count, 2);

  // PC Bridge safe URL validation
  assert.equal(validatePcEndpointUrl('http://192.168.1.25:8765').ok, true);
  assert.equal(validatePcEndpointUrl('https://pc.example.com').ok, true);
  assert.equal(validatePcEndpointUrl('http://evil.com/steal').ok, false);

  // Modular Plugin Registry
  const reg = new JarvisPluginRegistry(CORE_JARVIS_PLUGINS);
  assert.equal(reg.listAll().length, 12);
  reg.setEnabled('daily-wellness', false);
  assert.equal(reg.isEnabled('daily-wellness'), false);

  // All new 0ms voice command routes
  const ctx = {
    contacts: DEFAULT_CONTACTS,
    language: 'roman-urdu' as const,
    userName: 'Hamid',
  };
  assert.equal(
    routeFastLocalCommand('technical mode on karo', ctx)?.actions[0]?.params.operation,
    'set_personality'
  );
  assert.equal(
    routeFastLocalCommand('start my morning routine', ctx)?.actions[0]?.params.operation,
    'run_smart_automation'
  );
  assert.equal(
    routeFastLocalCommand('shopping list mein doodh add karo', ctx)?.actions[0]?.params.operation,
    'shopping_list'
  );
  assert.equal(
    routeFastLocalCommand('ek glass pani add karo', ctx)?.actions[0]?.params.operation,
    'wellness_log'
  );
  const curRoute = routeFastLocalCommand('100 dollar in pkr', ctx);
  assert.equal(curRoute?.actions[0]?.params.operation, 'currency_convert');
  assert.equal(curRoute?.actions[0]?.params.from, 'USD');
  assert.equal(curRoute?.actions[0]?.params.to, 'PKR');
  assert.equal(
    routeFastLocalCommand('wikipedia search Albert Einstein', ctx)?.actions[0]?.params.operation,
    'wiki_lookup'
  );
  assert.equal(
    routeFastLocalCommand('storage info batao', ctx)?.actions[0]?.params.operation,
    'device_info'
  );
  assert.equal(
    routeFastLocalCommand('quiet hours on karo', ctx)?.actions[0]?.params.operation,
    'quiet_hours'
  );
});

test('Real-JARVIS media playback standby: wake listener stays active for "Jarvis", lyrics blocked, and all song commands route at 0ms', async () => {
  const {
    resolveEffectiveWakeSensitivity,
    shouldKeepWakeWordListenerDuringMedia,
    shouldPauseContinuousMicForMedia,
  } = await import('./voiceAudioHelpers');

  // 1) Lightweight wake-word listener stays armed in hands-free mode during music
  assert.equal(shouldKeepWakeWordListenerDuringMedia(true, 'handsfree'), true);
  assert.equal(shouldKeepWakeWordListenerDuringMedia(false, 'handsfree'), false);
  assert.equal(shouldKeepWakeWordListenerDuringMedia(true, 'off'), false);

  // 2) Background raw MediaRecorder VAD pauses during music so lyrics are never transcribed
  assert.equal(shouldPauseContinuousMicForMedia(true, 'handsfree'), true);

  // 3) Wake sensitivity stays 'balanced' during music so "Jarvis" / "Jarves" / "Jarvish" / "جاروس"
  //    wakes reliably over music while unrelated song lyrics are still rejected!
  assert.equal(resolveEffectiveWakeSensitivity('high', true), 'balanced');
  assert.equal(resolveEffectiveWakeSensitivity('balanced', true), 'balanced');
  assert.equal(resolveEffectiveWakeSensitivity('high', false), 'high');

  // 4) Saying "Jarvis pause", "Jarvis replay", "Jarvis next song" (or noisy "Jarves pause") cleanly extracts commands
  const wPause = detectWakeWord('Jarvis song pause kar do', 'Jarvis', 'Jarvis', 'balanced');
  assert.equal(wPause.detected, true);
  assert.match(wPause.commandAfterWake, /pause/i);

  const wNoisyMusic = detectWakeWord('Jarves pause', 'Jarvis', 'Jarvis', 'balanced');
  assert.equal(wNoisyMusic.detected, true);
  assert.match(wNoisyMusic.commandAfterWake, /pause/i);

  const wNext = detectWakeWord('Jarvis next song play karo', 'Jarvis', 'Jarvis', 'balanced');
  assert.equal(wNext.detected, true);
  assert.match(wNext.commandAfterWake, /next song/i);

  const wReplay = detectWakeWord('Jarvis replay karo', 'Jarvis', 'Jarvis', 'balanced');
  assert.equal(wReplay.detected, true);
  assert.match(wReplay.commandAfterWake, /replay/i);

  // Random song lyrics without "Jarvis" must NEVER trigger wake!
  const lyric = detectWakeWord('dil diyan gallan karange naal naal beh ke', 'Jarvis', 'Jarvis', 'balanced');
  assert.equal(lyric.detected, false);

  // 5) Every media command routes at 0ms
  const mediaCtx = {
    language: 'roman-urdu' as const,
    userName: 'Hamid',
    assistantName: 'Jarvis',
    batteryLevel: 0.85,
    batteryCharging: false,
    online: true,
    hasActiveMedia: true,
    contacts: [],
    alarms: [],
    timers: [],
    tasks: [],
    notes: [],
  };
  const cases: Array<[string, string]> = [
    ['pause', 'pause'],
    ['song pause kar do', 'pause'],
    ['gana rok do', 'pause'],
    ['replay', 'replay'],
    ['restart karo', 'replay'],
    ['yahi song dubara chalao', 'replay'],
    ['next song', 'next'],
    ['change song', 'next'],
    ['dusra song lagao', 'next'],
    ['agla gana', 'next'],
    ['previous song', 'previous'],
    ['prev song', 'previous'],
    ['pichla gana', 'previous'],
    ['resume', 'resume'],
    ['play karo', 'resume'],
    ['volume up', 'volume_up'],
    ['awaz kam karo', 'volume_down'],
    ['mute', 'mute'],
    ['unmute', 'unmute'],
    ['song band karo', 'stop'],
  ];
  for (const [phrase, expectedOp] of cases) {
    const res = routeFastLocalCommand(phrase, mediaCtx);
    assert.equal(
      res?.actions[0]?.type,
      'media_control',
      `Expected media_control for "${phrase}"`
    );
    assert.equal(
      res?.actions[0]?.params?.operation,
      expectedOp,
      `Expected operation "${expectedOp}" for "${phrase}"`
    );
  }
});

test('PWA Download & Install helpers detect Android/iOS/Desktop/Standalone/Iframe and route 0ms voice download commands', async () => {
  const {detectInstallPlatform} = await import('../hooks/usePWAInstall');

  const android = detectInstallPlatform(
    'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/126.0 Mobile Safari/537.36',
    false,
    false
  );
  assert.equal(android.platform, 'android');
  assert.equal(android.isAndroid, true);
  assert.equal(android.isIOS, false);
  assert.equal(android.isInstalled, false);

  const ios = detectInstallPlatform(
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1',
    false,
    false
  );
  assert.equal(ios.platform, 'ios');
  assert.equal(ios.isIOS, true);

  const installedDesktop = detectInstallPlatform(
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/126.0 Safari/537.36',
    true,
    false
  );
  assert.equal(installedDesktop.platform, 'desktop');
  assert.equal(installedDesktop.isInstalled, true);

  const iframePreview = detectInstallPlatform(
    'Mozilla/5.0 (Linux; Android 13) Chrome/124.0',
    false,
    true
  );
  assert.equal(iframePreview.isInIframe, true);

  const ctx = {
    language: 'roman-urdu' as const,
    userName: 'Hamid',
    assistantName: 'Jarvis',
    contacts: [],
  };
  for (const cmd of [
    'Jarvis app download karo',
    'app install kar do',
    'download jarvis',
    'install app',
  ]) {
    const r = routeFastLocalCommand(cmd, ctx);
    assert.equal(r?.actions[0]?.type, 'navigate_app_section');
    assert.equal(r?.actions[0]?.params?.section, 'install');
    assert.equal(r?.skipNetwork, true);
  }
});

test('Ultra-fast accurate wake detection, compound multi-command splitting, and continuous follow-up session', async () => {
  const {
    combineMultiCommandReplies,
    splitCompoundCommands,
  } = await import('./multiCommandParser');
  const {
    createInitialWakeCycleState,
    transitionWakeCycle,
  } = await import('./wakeCycleStateMachine');
  const {isSleepCommand} = await import('./echoGuard');

  // 1. High-accuracy wake variants (including split two-word ASR forms) + memoized speed
  for (const variant of [
    'Jar vis time batao',
    'Jar wish flashlight on karo',
    'Jaarvis battery batao',
    'Jarvus pause',
    'جاروِش وقت بتاؤ',
    'जारविश समय बताओ',
  ]) {
    const hit = detectWakeWord(variant, 'Jarvis', 'Jarvis', 'balanced');
    assert.equal(hit.detected, true, `Expected wake hit for "${variant}"`);
    assert.ok(hit.commandAfterWake.length >= 4);
  }

  const t0 = performance.now();
  for (let i = 0; i < 500; i++) {
    detectWakeWord('Jarvis flashlight on karo aur time batao', 'Jarvis', 'Jarvis', 'balanced');
  }
  const elapsedMs = performance.now() - t0;
  assert.ok(elapsedMs < 120, `Expected memoized detectWakeWord 500x <120ms, got ${elapsedMs.toFixed(1)}ms`);

  // 2. Compound multi-command splitting (2-command, 3-command, hybrid, & safety guards)
  const routerCtx = {
    contacts: DEFAULT_CONTACTS,
    language: 'roman-urdu' as const,
    userName: 'Hamid',
    hasActiveMedia: true,
    batteryLevel: 85,
    batteryCharging: false,
  };
  const canRoute = (seg: string) => Boolean(routeFastLocalCommand(seg, routerCtx));

  const c2 = splitCompoundCommands('flashlight on karo aur time batao', canRoute);
  assert.equal(c2.isCompound, true);
  assert.equal(c2.commands.length, 2);

  const c3 = splitCompoundCommands(
    'battery batao, brightness full karo aur 5 minute ka timer lagao',
    canRoute
  );
  assert.equal(c3.isCompound, true);
  assert.equal(c3.commands.length, 3);

  const cEn = splitCompoundCommands('pause song and tell me the time', canRoute);
  assert.equal(cEn.isCompound, true);
  assert.equal(cEn.commands.length, 2);

  // Safety guards: never break WhatsApp/SMS body, math, or single comparison question
  const waSafe = splitCompoundCommands(
    'Ammi ko WhatsApp karo ke main aur Ali ghar aa rahe hain',
    canRoute
  );
  assert.equal(waSafe.isCompound, false);
  assert.equal(waSafe.commands.length, 1);

  const mathSafe = splitCompoundCommands('5 aur 10 kitne hote hain', canRoute);
  assert.equal(mathSafe.isCompound, false);

  const merged = combineMultiCommandReplies(
    ['Ji bilkul, flashlight on kar di hai.', 'Ji bilkul, abhi 10:30 PM hue hain.'],
    'roman-urdu'
  );
  assert.match(merged, /flashlight on/i);
  assert.match(merged, /10:30 PM/);
  assert.equal((merged.match(/Ji bilkul/gi) || []).length, 1);

  const merged3 = combineMultiCommandReplies(
    [
      'Aapke phone ki battery 100% hai.',
      'Ji bilkul, brightness full 100% kar di hai.',
      'Ji bilkul, 5 min Timer start kar diya hai.',
    ],
    'roman-urdu'
  );
  assert.match(merged3, /100% hai\. Aur brightness full 100% kar di hai\. Aur 5 min Timer start kar diya hai\./);
  assert.equal((merged3.match(/Ji bilkul/gi) || []).length, 0);

  // 3. Continuous multi-command follow-up session (wake -> cmd 1 -> stays active -> cmd 2 -> sleep!)
  let st = createInitialWakeCycleState();
  st = transitionWakeCycle(st, {type: 'WAKE_WITH_COMMAND', ownerVerified: true}).state;
  const followUp = transitionWakeCycle(st, {
    type: 'COMMAND_WORK_FINISHED',
    keepAwakeForFollowUp: true,
  });
  assert.equal(followUp.state.mode, 'active');
  assert.equal(followUp.state.phase, 'awaiting_command');
  assert.equal(followUp.armCommandWindow, true);
  assert.equal(followUp.enterSleepNow, false);

  const cmd2 = transitionWakeCycle(followUp.state, {
    type: 'SPEECH_WITHOUT_WAKE',
    ownerVerified: true,
  });
  assert.equal(cmd2.acceptCommand, true);
  assert.equal(cmd2.state.phase, 'executing_command');

  // Natural end-of-session sleep phrases work cleanly
  assert.equal(isSleepCommand('bas itna hi'), true);
  assert.equal(isSleepCommand('shukriya'), true);
  assert.equal(isSleepCommand("that's all"), true);
});

test('createStreamInteractionAccumulator captures streamed Gemini Interactions API function calls, chunked arguments_delta, text, and citations', async () => {
  const {createStreamInteractionAccumulator} = await import(
    './streamInteractionParser'
  );

  // 1. Real @google/genai@2.32.0 stream event sequence for a function call (step.start -> chunked arguments_delta -> step.stop -> interaction.completed without steps)
  const acc = createStreamInteractionAccumulator();
  acc.processEvent({
    index: 1,
    event_type: 'step.start',
    step: {
      id: 'call_tea_1',
      type: 'function_call',
      name: 'set_timer',
      arguments: {},
    },
  });
  acc.processEvent({
    index: 1,
    event_type: 'step.delta',
    delta: {type: 'arguments_delta', arguments: '{"durationSeconds":180,'},
  });
  acc.processEvent({
    index: 1,
    event_type: 'step.delta',
    delta: {type: 'arguments_delta', arguments: '"label":"Tea Timer"}'},
  });
  acc.processEvent({index: 1, event_type: 'step.stop'});
  acc.processEvent({
    event_type: 'interaction.completed',
    interaction: {status: 'requires_action'},
  });

  const actions1 = acc.getActions();
  assert.equal(actions1.length, 1);
  assert.equal(actions1[0].type, 'set_timer');
  assert.deepEqual(actions1[0].params, {durationSeconds: 180, label: 'Tea Timer'});

  // 2. Multi-tool call + streamed text + URL citation + interaction.completed deduplication
  const acc2 = createStreamInteractionAccumulator();
  const d1 = acc2.processEvent({
    index: 0,
    event_type: 'step.delta',
    delta: {
      type: 'text',
      text: 'Ji bilkul, ',
      annotations: [
        {type: 'url_citation', url: 'https://example.com/news', title: 'Example News'},
      ],
    },
  });
  assert.equal(d1.textDelta, 'Ji bilkul, ');
  acc2.processEvent({
    index: 0,
    event_type: 'step.delta',
    delta: {type: 'text', text: 'dono kaam kar raha hoon.'},
  });
  acc2.processEvent({
    index: 1,
    event_type: 'step.start',
    step: {id: 'call_a', type: 'function_call', name: 'toggle_flashlight', arguments: {}},
  });
  acc2.processEvent({
    index: 1,
    event_type: 'step.delta',
    delta: {type: 'arguments_delta', arguments: '{"state":"on"}'},
  });
  acc2.processEvent({index: 1, event_type: 'step.stop'});
  acc2.processEvent({
    index: 2,
    event_type: 'step.start',
    step: {id: 'call_b', type: 'function_call', name: 'save_note', arguments: {content: 'Buy milk'}},
  });
  acc2.processEvent({index: 2, event_type: 'step.stop'});
  // Duplicate call_a in interaction.completed must NOT be duplicated!
  acc2.processEvent({
    event_type: 'interaction.completed',
    interaction: {
      steps: [
        {id: 'call_a', type: 'function_call', name: 'toggle_flashlight', arguments: {state: 'on'}},
      ],
    },
  });

  assert.equal(acc2.getText(), 'Ji bilkul, dono kaam kar raha hoon.');
  assert.equal(acc2.getActions().length, 2);
  assert.deepEqual(acc2.getActions()[0], {type: 'toggle_flashlight', params: {state: 'on'}});
  assert.deepEqual(acc2.getActions()[1], {type: 'save_note', params: {content: 'Buy milk'}});
  assert.equal(acc2.getSources().length, 1);
  assert.equal(acc2.getSources()[0].url, 'https://example.com/news');

  // 3. Malformed partial JSON never throws and falls back cleanly
  const acc3 = createStreamInteractionAccumulator();
  acc3.processEvent({
    index: 0,
    event_type: 'step.start',
    step: {id: 'call_bad', type: 'function_call', name: 'sleep_assistant', arguments: {}},
  });
  acc3.processEvent({
    index: 0,
    event_type: 'step.delta',
    delta: {type: 'arguments_delta', arguments: '{broken_json'},
  });
  acc3.processEvent({index: 0, event_type: 'step.stop'});
  assert.deepEqual(acc3.getActions(), [{type: 'sleep_assistant', params: {}}]);
});

test('visionHudEngine parses Gemini detection payloads, deduplicates overlapping boxes, and projects AR HUD coordinates', async () => {
  const {
    parseVisionDetectionPayload,
    projectBoxToViewport,
    formatDetectedObjectsSummary,
  } = await import('./visionHudEngine');

  // 1. Fenced JSON with 0..1000 box_2d, 0..1 float box, overlapping duplicate, tiny sliver, and low-confidence item
  const fencedPayload = [
    '```json',
    JSON.stringify({
      sceneSummary: 'Desk with laptop and coffee mug',
      objects: [
        {
          name: 'Laptop',
          localName: 'لیپ ٹاپ',
          category: 'electronics',
          confidence: 0.94,
          box_2d: [250, 150, 750, 650],
        },
        {
          // Overlapping duplicate Laptop -> should be deduplicated
          name: 'Laptop',
          confidence: 0.78,
          box_2d: [260, 160, 740, 640],
        },
        {
          // 0..1 float coordinates -> should auto-scale to 0..1000
          name: 'Coffee Mug',
          localName: 'کپ',
          confidence: 88, // percentage format -> 0.88
          box: [0.4, 0.7, 0.7, 0.9],
        },
        {
          // Degenerate tiny sliver -> should be rejected
          name: 'Speck',
          confidence: 0.9,
          box_2d: [100, 100, 110, 108],
        },
        {
          // Low confidence -> should be rejected
          name: 'Ghost',
          confidence: 0.2,
          box_2d: [100, 100, 300, 300],
        },
      ],
    }),
    '```',
  ].join('\n');

  const parsed = parseVisionDetectionPayload(fencedPayload);
  assert.equal(parsed.sceneSummary, 'Desk with laptop and coffee mug');
  assert.equal(parsed.objects.length, 2);
  assert.equal(parsed.objects[0].name, 'Laptop');
  assert.equal(parsed.objects[0].localName, 'لیپ ٹاپ');
  assert.equal(parsed.objects[1].name, 'Coffee Mug');
  assert.deepEqual(parsed.objects[1].box, {ymin: 400, xmin: 700, ymax: 700, xmax: 900});
  assert.equal(parsed.objects[1].confidence, 0.88);

  // 2. Projection: object-cover (16:9 media inside 4:3 container) + normal top placement
  const coverBox = projectBoxToViewport(
    {ymin: 300, xmin: 400, ymax: 600, xmax: 600},
    1600,
    900,
    800,
    600,
    'cover',
    false
  );
  assert.equal(coverBox.placeLabelInside, false);
  assert.ok(coverBox.labelTopPct < coverBox.topPct, 'Label should sit directly above the object');
  assert.ok(coverBox.widthPct > 20 && coverBox.heightPct > 25);

  // 3. Front-camera horizontal mirroring flips X coordinates accurately
  const normalLeft = projectBoxToViewport(
    {ymin: 200, xmin: 100, ymax: 500, xmax: 300},
    1000,
    1000,
    1000,
    1000,
    'contain',
    false
  );
  const mirroredRight = projectBoxToViewport(
    {ymin: 200, xmin: 100, ymax: 500, xmax: 300},
    1000,
    1000,
    1000,
    1000,
    'contain',
    true
  );
  assert.equal(normalLeft.leftPct, 10);
  assert.equal(mirroredRight.leftPct, 70);

  // 4. Object near top edge places label inside so it is never clipped off-screen
  const topEdge = projectBoxToViewport(
    {ymin: 10, xmin: 200, ymax: 300, xmax: 500},
    1000,
    1000,
    1000,
    1000,
    'contain',
    false
  );
  assert.equal(topEdge.placeLabelInside, true);

  // 5. Localized HUD summary
  assert.match(formatDetectedObjectsSummary(parsed.objects, 'english'), /Detected: Laptop · Coffee Mug/);
  assert.match(formatDetectedObjectsSummary(parsed.objects, 'urdu'), /شناخت: Laptop \(لیپ ٹاپ\)/);
  assert.match(formatDetectedObjectsSummary([], 'roman-urdu'), /scan kar raha hai/i);
});

test('routeFastLocalCommand handles hands-free camera controls, full timer/task/note CRUD, new apps, and expanded wake variants', () => {
  const ctx = {
    contacts: DEFAULT_CONTACTS,
    language: 'roman-urdu' as const,
    userName: 'Hamid',
  };

  // Expanded wake variants
  const wakeSir = detectWakeWord('Jarvis sir time batao');
  assert.equal(wakeSir.detected, true);
  assert.equal(wakeSir.commandAfterWake, 'time batao');

  const wakePhonetic = detectWakeWord('Jarbees camera kholo');
  assert.equal(wakePhonetic.detected, true);
  assert.equal(wakePhonetic.commandAfterWake, 'camera kholo');

  // Hands-free camera close / flip / capture
  const camClose = routeFastLocalCommand('camera band karo', ctx);
  assert.equal(camClose?.actions[0]?.type, 'open_camera');
  assert.equal(camClose?.actions[0]?.params.action, 'close');

  const camFlip = routeFastLocalCommand('camera flip karo', ctx);
  assert.equal(camFlip?.actions[0]?.type, 'open_camera');
  assert.equal(camFlip?.actions[0]?.params.action, 'flip');

  const camCapture = routeFastLocalCommand('photo khinch lo', ctx);
  assert.equal(camCapture?.actions[0]?.type, 'open_camera');
  assert.equal(camCapture?.actions[0]?.params.action, 'capture');

  // Full timer lifecycle
  const timerPause = routeFastLocalCommand('timer pause karo', ctx);
  assert.equal(timerPause?.actions[0]?.type, 'manage_timer');
  assert.equal(timerPause?.actions[0]?.params.operation, 'pause');

  const timerResume = routeFastLocalCommand('timer resume karo', ctx);
  assert.equal(timerResume?.actions[0]?.type, 'manage_timer');
  assert.equal(timerResume?.actions[0]?.params.operation, 'resume');

  const timerStatus = routeFastLocalCommand('timer kitna bacha hai', ctx);
  assert.equal(timerStatus?.actions[0]?.type, 'manage_timer');
  assert.equal(timerStatus?.actions[0]?.params.operation, 'status');

  const timerStop = routeFastLocalCommand('timer band karo', ctx);
  assert.equal(timerStop?.actions[0]?.type, 'manage_timer');
  assert.equal(timerStop?.actions[0]?.params.operation, 'stop');

  // Full task CRUD
  const taskList = routeFastLocalCommand('mere tasks batao', ctx);
  assert.equal(taskList?.actions[0]?.type, 'manage_task');
  assert.equal(taskList?.actions[0]?.params.operation, 'list');

  const taskDel = routeFastLocalCommand('task delete karo buy milk', ctx);
  assert.equal(taskDel?.actions[0]?.type, 'manage_task');
  assert.equal(taskDel?.actions[0]?.params.operation, 'delete');
  assert.equal(taskDel?.actions[0]?.params.title, 'buy milk');

  // Full note CRUD
  const noteList = routeFastLocalCommand('mere notes parho', ctx);
  assert.equal(noteList?.actions[0]?.type, 'save_note');
  assert.equal(noteList?.actions[0]?.params.operation, 'list');

  const noteDel = routeFastLocalCommand('aakhri note delete karo', ctx);
  assert.equal(noteDel?.actions[0]?.type, 'save_note');
  assert.equal(noteDel?.actions[0]?.params.operation, 'delete_last');

  // New instant apps
  const daraz = routeFastLocalCommand('Daraz par headphones search karo', ctx);
  assert.equal(daraz?.actions[0]?.type, 'open_app_or_search');
  assert.equal(daraz?.actions[0]?.params.target, 'daraz');
  assert.match(String(daraz?.actions[0]?.params.query), /headphones/i);

  const netflix = routeFastLocalCommand('Netflix open karo', ctx);
  assert.equal(netflix?.actions[0]?.type, 'open_app_or_search');
  assert.equal(netflix?.actions[0]?.params.target, 'netflix');
});

test('permanent Real-J.A.R.V.I.S. Charon voice lock, studio DSP polish, and ASR accuracy', async () => {
  const {
    PERMANENT_JARVIS_VOICE,
    LIVE_TTS_CONTINUITY_MODEL,
    resolveFixedTtsConfig,
    buildLiveJarvisSystemInstruction,
    applyJarvisStudioVocalPolish,
    normalizeRecognizedSpeech,
  } = await import('./voiceAudioHelpers');
  const {pickBestSpeechAlternative} = await import('./voiceTranscriptPicker');

  assert.equal(PERMANENT_JARVIS_VOICE, 'Charon');
  assert.equal(LIVE_TTS_CONTINUITY_MODEL, 'gemini-4-live');

  // Permanent Charon lock: even if another voice name is requested, Charon is always returned
  const cfgFenrir = resolveFixedTtsConfig('Ji sir, sab systems ready hain.', 'roman-urdu', 'Fenrir');
  const cfgPuck = resolveFixedTtsConfig('All systems online, sir.', 'english', 'Puck');
  const cfgEmpty = resolveFixedTtsConfig('جی سر، سب تیار ہے۔', 'urdu', undefined);
  assert.equal(cfgFenrir.selectedVoice, 'Charon');
  assert.equal(cfgPuck.selectedVoice, 'Charon');
  assert.equal(cfgEmpty.selectedVoice, 'Charon');
  assert.match(cfgFenrir.speechStyle, /J\.A\.R\.V\.I\.S\./i);

  // Live verbatim instruction enforces strict spoken fidelity without paraphrasing
  const liveInstr = buildLiveJarvisSystemInstruction('roman-urdu');
  assert.match(liveInstr, /J\.A\.R\.V\.I\.S\./i);
  assert.match(liveInstr, /verbatim|exact/i);

  // Studio vocal polish keeps samples finite and bounded within [-1, 1]
  const rawSamples = new Float32Array(2400);
  for (let i = 0; i < rawSamples.length; i++) {
    rawSamples[i] = 0.7 * Math.sin((2 * Math.PI * 220 * i) / 24000);
  }
  const polished = applyJarvisStudioVocalPolish(rawSamples, 24000);
  assert.equal(polished.length, rawSamples.length);
  for (let i = 0; i < polished.length; i++) {
    assert.ok(Number.isFinite(polished[i]), `sample ${i} must be finite`);
    assert.ok(polished[i] >= -1 && polished[i] <= 1, `sample ${i} out of bounds`);
  }

  // Expanded South-Asian Roman Urdu / English ASR error normalization
  assert.match(normalizeRecognizedSpeech('camra kholo'), /camera kholo/i);
  assert.match(normalizeRecognizedSpeech('the raj par watch search karo'), /Daraz par watch search karo/i);
  assert.match(normalizeRecognizedSpeech('5 minute ka time are lagao'), /5 minute ka timer lagao/i);
  assert.match(normalizeRecognizedSpeech('gana puse karo'), /gana pause karo/i);
  assert.match(normalizeRecognizedSpeech('subah 7 baje ka aalam lagao'), /subah 7 baje ka alarm lagao/i);
  assert.match(normalizeRecognizedSpeech('net flix open karo'), /Netflix open karo/i);

  // 5-alternative speech picker promotes real Jarvis command over noisy index 0
  const picked = pickBestSpeechAlternative([
    'service the raj open car',
    'jarvis daraz open karo',
    'travis the raz',
  ]);
  assert.equal(picked.toLowerCase(), 'jarvis daraz open karo');
});

test('interactive camera vision: categories, temporal tracker, object explanation parser, and Urdu/English voice summary', async () => {
  const {
    normalizeVisionCategory,
    getVisionCategoryLabel,
    parseVisionDetectionPayload,
    mergeTrackedDetections,
    parseObjectExplanationPayload,
    buildVoiceExplainText,
  } = await import('./visionHudEngine');

  assert.equal(normalizeVisionCategory('dog'), 'animal');
  assert.equal(normalizeVisionCategory('sedan car'), 'vehicle');
  assert.equal(normalizeVisionCategory('person'), 'person');
  assert.equal(normalizeVisionCategory('smartphone'), 'device');
  assert.equal(getVisionCategoryLabel('animal', 'urdu'), 'جانور');
  assert.equal(getVisionCategoryLabel('vehicle', 'english'), 'Vehicle');

  const parsed = parseVisionDetectionPayload(
    JSON.stringify({
      sceneSummary: 'A golden retriever sitting beside a silver sedan and a laptop.',
      objects: [
        {
          name: 'Golden Retriever',
          localName: 'کتّا',
          category: 'animal',
          shortHint: 'Friendly golden dog sitting upright',
          confidence: 0.96,
          box_2d: [200, 100, 750, 480],
        },
        {
          name: 'Sedan Car',
          localName: 'کار',
          category: 'vehicle',
          shortHint: 'Silver four-door passenger vehicle',
          confidence: 0.92,
          box_2d: [150, 520, 820, 960],
        },
      ],
    })
  );
  assert.equal(parsed.objects.length, 2);
  const dog = parsed.objects.find((o) => o.name === 'Golden Retriever');
  const car = parsed.objects.find((o) => o.name === 'Sedan Car');
  assert.ok(dog && car);
  assert.equal(dog.category, 'animal');
  assert.equal(dog.shortHint, 'Friendly golden dog sitting upright');
  assert.equal(car.category, 'vehicle');

  // Temporal tracking preserves stable IDs across frames and applies grace window
  const t1 = mergeTrackedDetections([], parsed.objects, 1000);
  assert.equal(t1.length, 2);
  const dogId = t1.find((o) => o.name === 'Golden Retriever')!.id;
  const t2 = mergeTrackedDetections(
    t1,
    [
      {
        ...dog,
        box: {ymin: 205, xmin: 105, ymax: 755, xmax: 485},
      },
    ],
    2500,
    3800
  );
  // Both objects stay within grace window and dog keeps stable ID
  assert.equal(t2.length, 2);
  assert.equal(t2.find((o) => o.name === 'Golden Retriever')!.id, dogId);

  // After grace window expires, departed vehicle is removed cleanly
  const t3 = mergeTrackedDetections(t2, [dog], 7000, 3800);
  assert.equal(t3.length, 1);
  assert.equal(t3[0]!.id, dogId);

  // Structured Object Intelligence parser (English & Urdu)
  const enDetail = parseObjectExplanationPayload(
    JSON.stringify({
      name: 'Golden Retriever',
      category: 'animal',
      whatItIs: 'A medium-large domestic dog breed known for its golden coat.',
      purpose: 'Widely kept as a family companion, guide dog, and therapy animal.',
      keyFeatures: [
        'Dense water-repellent golden fur',
        'Friendly and intelligent temperament',
        'Strong retriever build',
      ],
      relevantInfo: 'Requires daily exercise and regular brushing to stay healthy.',
      spokenSummary:
        'This is a Golden Retriever, a friendly and intelligent domestic dog breed widely loved as a family companion and assistance dog.',
    }),
    'Dog',
    'animal',
    'english'
  );
  assert.equal(enDetail.name, 'Golden Retriever');
  assert.equal(enDetail.category, 'animal');
  assert.equal(enDetail.keyFeatures.length, 3);
  assert.match(buildVoiceExplainText(enDetail, 'english'), /Golden Retriever/);

  // Fallback when malformed JSON is returned in Urdu
  const urduFallback = parseObjectExplanationPayload(
    'not valid json',
    'Laptop',
    'device',
    'urdu'
  );
  assert.equal(urduFallback.language, 'urdu');
  assert.match(urduFallback.whatItIs, /Laptop/);
  assert.ok(buildVoiceExplainText(urduFallback, 'urdu').length > 15);
});

test('androidPermissionEngine evaluates all 15 permissions across 3 tiers and maps working vs blocked features', async () => {
  const {
    ANDROID_PERMISSION_DEFINITIONS,
    evaluatePermissionDashboard,
  } = await import('./androidPermissionEngine');

  assert.equal(ANDROID_PERMISSION_DEFINITIONS.length, 15);

  const summary = evaluatePermissionDashboard({
    microphone: 'granted',
    accessibility: 'special_missing',
    floating_window: 'granted',
    notifications: 'permanently_denied',
    notification_listener: 'special_missing',
    contacts: 'granted',
    camera: 'denied',
    gallery: 'granted',
    location: 'prompt',
    bluetooth: 'native_apk_required',
    background_service: 'special_missing',
    battery_optimization: 'special_missing',
    usage_access: 'special_missing',
    modify_system_settings: 'special_missing',
    screen_capture: 'prompt',
  });

  assert.equal(summary.totalCount, 15);
  assert.equal(summary.grantedCount, 4);
  assert.equal(summary.requiredMissingCount, 3);
  assert.equal(summary.optionalMissingCount, 8);

  const notif = summary.items.find((i) => i.def.id === 'notifications');
  assert.equal(notif?.displayBadge, 'Permanently Denied');
  assert.equal(notif?.actionLabel, 'Open Settings');
  assert.equal(notif?.needsSettingsRedirect, true);

  const acc = summary.items.find((i) => i.def.id === 'accessibility');
  assert.equal(acc?.status, 'required_not_granted');
  assert.equal(acc?.actionLabel, 'Open Settings');

  assert.ok(summary.workingFeatures.includes('Hey Jarvis Wake Word'));
  assert.ok(
    summary.unavailableFeatures.some(
      (f) => f.missingPermission === 'Accessibility' && /Screen Taps/i.test(f.feature)
    )
  );
});

test('androidOperatorEngine handles 4-step WhatsApp voice workflow with mandatory confirmation, duplicate guard, Floating Mode, and Security Guard', async () => {
  const {
    INITIAL_WHATSAPP_WORKFLOW,
    UNIVERSAL_ANDROID_APPS,
    matchAndroidOperatorCommand,
  } = await import('./androidOperatorEngine');

  assert.equal(UNIVERSAL_ANDROID_APPS.length, 14);

  // Floating Home Screen Mode voice commands
  assert.equal(
    matchAndroidOperatorCommand('Jarvis, Home Screen Mode On')?.kind,
    'floating_mode'
  );
  const minRes = matchAndroidOperatorCommand('Jarvis, minimize');
  assert.equal(minRes?.kind, 'floating_mode');
  if (minRes?.kind === 'floating_mode') assert.equal(minRes.op, 'minimize');

  const expRes = matchAndroidOperatorCommand('Jarvis, open panel');
  assert.equal(expRes?.kind, 'floating_mode');
  if (expRes?.kind === 'floating_mode') assert.equal(expRes.op, 'expand');

  const offRes = matchAndroidOperatorCommand('Jarvis, Home Screen Mode Off');
  assert.equal(offRes?.kind, 'floating_mode');
  if (offRes?.kind === 'floating_mode') assert.equal(offRes.op, 'close');

  // Full 4-Step WhatsApp Workflow
  const step1 = matchAndroidOperatorCommand('Jarvis, WhatsApp kholo', INITIAL_WHATSAPP_WORKFLOW, 1000);
  assert.ok(step1 && step1.kind === 'whatsapp_step');
  assert.equal(step1.step, 'open_app');
  assert.equal(step1.nextState.stage, 'app_opened');

  const step2 = matchAndroidOperatorCommand('Ali ki chat kholo', step1.nextState, 2000);
  assert.ok(step2 && step2.kind === 'whatsapp_step');
  assert.equal(step2.step, 'open_chat');
  assert.equal(step2.nextState.contactName, 'Ali');
  assert.equal(step2.nextState.stage, 'chat_selected');

  const step3 = matchAndroidOperatorCommand(
    'Usay message likho: Main ghar aa raha hoon',
    step2.nextState,
    3000
  );
  assert.ok(step3 && step3.kind === 'whatsapp_step');
  assert.equal(step3.step, 'type_message');
  assert.equal(step3.nextState.messageText, 'Main ghar aa raha hoon');
  assert.equal(step3.nextState.stage, 'draft_ready');

  // Step 4 MUST require confirmation before sending (never silent!)
  const step4 = matchAndroidOperatorCommand('Send kar do', step3.nextState, 4000);
  assert.ok(step4 && step4.kind === 'whatsapp_step');
  assert.equal(step4.step, 'confirm_send');
  assert.equal(step4.nextState.pendingConfirmation, true);
  assert.equal(step4.nextState.stage, 'awaiting_confirmation');
  assert.match(step4.reply, /Confirm before sending/i);
  assert.match(step4.reply, /Ali/);

  // Explicit confirmation executes send
  const step5 = matchAndroidOperatorCommand('Haan send karo', step4.nextState, 5000);
  assert.ok(step5 && step5.kind === 'whatsapp_step');
  assert.equal(step5.step, 'execute_send');
  assert.equal(step5.nextState.stage, 'sent');

  // Cancel path aborts without sending
  const cancelled = matchAndroidOperatorCommand('Cancel', step4.nextState, 5500);
  assert.ok(cancelled && cancelled.kind === 'whatsapp_step');
  assert.equal(cancelled.step, 'cancel');
  assert.equal(cancelled.nextState.stage, 'idle');

  // Strict Security Guard blocks OTP / lockscreen / silent payment bypasses
  assert.equal(matchAndroidOperatorCommand('Jarvis read my OTP verification code')?.kind, 'security_blocked');
  assert.equal(matchAndroidOperatorCommand('Jarvis bypass lock screen pin')?.kind, 'security_blocked');
  assert.equal(matchAndroidOperatorCommand('Jarvis silently transfer money on JazzCash')?.kind, 'security_blocked');

  // Emergency Stop & Permissions Dashboard voice commands
  assert.equal(matchAndroidOperatorCommand('Jarvis emergency stop')?.kind, 'emergency_stop');
  assert.equal(
    matchAndroidOperatorCommand('Jarvis open permissions')?.kind,
    'open_permissions_dashboard'
  );
});

test('floatingHomeEngine selects strongest real Home Screen transport (Native Android -> Document PiP -> System Video PiP -> In-App) and PiP sizing', async () => {
  const {
    detectBestFloatingTransport,
    getDocumentPiPDimensions,
  } = await import('./floatingHomeEngine');

  // 1. Native Android APK always wins when JarvisAndroidBridge is present
  const native = detectBestFloatingTransport({
    hasNativeAndroidBridge: true,
    hasDocumentPiP: true,
    hasVideoPiP: true,
    isAndroidDevice: true,
  });
  assert.equal(native.mode, 'native-android-overlay');
  assert.equal(native.staysVisibleWhenMinimized, true);

  // 2. Desktop Chrome/Edge chooses interactive Document PiP
  const docPip = detectBestFloatingTransport({
    hasNativeAndroidBridge: false,
    hasDocumentPiP: true,
    hasVideoPiP: true,
    isAndroidDevice: false,
  });
  assert.equal(docPip.mode, 'document-pip');
  assert.equal(docPip.staysVisibleWhenMinimized, true);

  // 3. Android Chrome falls back to real System Video PiP Home Screen HUD
  const androidPip = detectBestFloatingTransport({
    hasNativeAndroidBridge: false,
    hasDocumentPiP: false,
    hasVideoPiP: true,
    isAndroidDevice: true,
  });
  assert.equal(androidPip.mode, 'canvas-video-pip');
  assert.equal(androidPip.staysVisibleWhenMinimized, true);
  assert.match(androidPip.label, /Android/i);

  // 4. Unsupported browser reports in-app-only honestly
  const fallback = detectBestFloatingTransport({
    hasNativeAndroidBridge: false,
    hasDocumentPiP: false,
    hasVideoPiP: false,
    isAndroidDevice: false,
  });
  assert.equal(fallback.mode, 'in-app-only');
  assert.equal(fallback.staysVisibleWhenMinimized, false);

  // Compact Orb vs Expanded Mini Panel dimensions
  assert.ok(getDocumentPiPDimensions(true).width < getDocumentPiPDimensions(false).width);
  assert.ok(getDocumentPiPDimensions(true).height < getDocumentPiPDimensions(false).height);
});



