import {Contact, LanguageMode, Routine, TaskItem, UserProfile} from '../types';

export const DEFAULT_USER_PROFILE: UserProfile = {
  userName: '',
  userAge: '',
  userClass: '',
  assistantName: 'Jarvis',
  wakeWord: 'Jarvis',
  useGeminiVoice: true,
  geminiVoice: 'Charon',
};

export const DEFAULT_CONTACTS: Contact[] = [
  {
    id: 'contact-ammi',
    name: 'Ammi',
    aliases: ['Mom', 'Ami', 'Mother', 'Walida'],
    phone: '+923001234567',
    relation: 'Family',
  },
  {
    id: 'contact-abbu',
    name: 'Abbu',
    aliases: ['Dad', 'Abu', 'Father', 'Papa'],
    phone: '+923009876543',
    relation: 'Family',
  },
  {
    id: 'contact-ali',
    name: 'Ali Bhai',
    aliases: ['Ali', 'Bhai', 'Brother'],
    phone: '+923215551234',
    relation: 'Family',
  },
  {
    id: 'contact-bilal',
    name: 'Bilal',
    aliases: ['Colleague Bilal', 'Bilal Office'],
    phone: '+923334445566',
    relation: 'Work',
  },
];

export const DEFAULT_TASKS: TaskItem[] = [
  {
    id: 'task-default-1',
    title: 'Review today’s schedule & priorities',
    done: false,
    createdAt: 'Today',
  },
];

export const DEFAULT_ROUTINES: Routine[] = [
  {
    id: 'routine-night-pocket',
    name: 'Off-Screen Pocket Mode',
    triggerPhrase: 'Pocket screen off',
    description: 'Flashlight band kar ke AMOLED screen-off listening on karta hai.',
    actions: [
      {type: 'toggle_flashlight', params: {state: 'off'}},
      {type: 'toggle_pocket_mode', params: {enabled: true}},
    ],
  },
  {
    id: 'routine-emergency-sos',
    name: 'Emergency Light & Alert',
    triggerPhrase: 'Emergency mode',
    description: 'Flashlight on karta hai aur SOS vibration alert deta hai.',
    actions: [
      {type: 'toggle_flashlight', params: {state: 'on'}},
      {type: 'vibrate_phone', params: {pattern: 'sos'}},
    ],
  },
  {
    id: 'routine-focus-timer',
    name: 'Deep Focus (25 Min)',
    triggerPhrase: 'Focus mode',
    description: '25 minute ka productivity focus timer start karta hai.',
    actions: [
      {type: 'set_timer', params: {durationSeconds: 1500, label: 'Focus Session'}},
    ],
  },
];

export const QUICK_COMMANDS: Record<
  LanguageMode,
  Array<{label: string; command: string}>
> = {
  'roman-urdu': [
    {label: 'Live Mausam', command: 'Lahore ka mausam kaisa hai'},
    {label: 'Time & Hijri Date', command: 'Aaj ka time, tareekh aur Islami tareekh batao'},
    {label: 'Phone Camera', command: 'Phone camera open karo'},
    {label: 'YouTube Open', command: 'YouTube open karo'},
  ],
  urdu: [
    {label: 'تازہ موسم', command: 'لاہور کا موسم کیسا ہے'},
    {label: 'وقت اور اسلامی تاریخ', command: 'آج کا وقت اور اسلامی تاریخ بتاؤ'},
    {label: 'کیمرہ کھولیں', command: 'فون کیمرہ کھولو'},
    {label: 'یوٹیوب کھولیں', command: 'یوٹیوب کھولو'},
  ],
  hindi: [
    {label: 'ताज़ा मौसम', command: 'आज का मौसम बताओ'},
    {label: 'समय और तारीख़', command: 'अभी क्या समय और तारीख़ है'},
    {label: 'सुबह 8 अलार्म', command: 'मुझे कल सुबह 8 बजे जगाना'},
    {label: 'कैलकुलेट करें', command: '500 multiplied by 25 calculate karo'},
  ],
  punjabi: [
    {label: 'Ajj Da Mausam', command: 'Lahore da mausam kaisa ae'},
    {label: 'Wakt Te Tareekh', command: 'Is wele ki wakt hoya ae'},
    {label: 'Ammi Nu Call', command: 'Jarvis Ammi nu call la de'},
    {label: 'Gaana Chala De', command: 'Jarvis Pasoori gaana chala de'},
  ],
  english: [
    {label: 'Live Weather', command: 'What is the weather in Lahore'},
    {label: 'Time & World Clock', command: 'Tell me the time, date and Hijri date'},
    {label: 'Check Internet', command: 'Check internet connection'},
    {label: 'Calculate', command: '500 multiplied by 25 calculate'},
  ],
};
