import {
  AlarmItem,
  ChatMessage,
  Contact,
  MemoryFact,
  Routine,
  SavedNote,
  TaskItem,
  UserProfile,
} from '../types';

export interface JarvisBackupBundle {
  version: 2;
  app: 'jarvis-ai-assistant';
  exportedAt: string;
  stats: {
    memoriesCount: number;
    messagesCount: number;
    contactsCount: number;
    notesCount: number;
    tasksCount: number;
    alarmsCount: number;
    routinesCount: number;
  };
  profile?: Partial<UserProfile>;
  memories: MemoryFact[];
  messages: ChatMessage[];
  contacts: Contact[];
  notes: SavedNote[];
  tasks: TaskItem[];
  alarms: AlarmItem[];
  routines: Routine[];
}

export interface GmailHeader {
  name?: string;
  value?: string;
}

export interface GmailMessageSummary {
  id: string;
  threadId?: string;
  from: string;
  subject: string;
  date: string;
  snippet: string;
  unread: boolean;
}

/**
 * Formats byte count into a human-readable compact label (e.g. "42.8 KB", "1.4 MB").
 */
export function formatStorageBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  }
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

/**
 * UTF-8 safe Base64URL encoder (works in both Browser and Node.js without Buffer reliance).
 */
export function encodeUtf8ToBase64Url(input: string): string {
  const bytes = new TextEncoder().encode(input);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  const base64 =
    typeof btoa === 'function'
      ? btoa(binary)
      : Buffer.from(bytes).toString('base64');
  return base64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

/**
 * Encodes an RFC 2822 email message into Gmail API's base64url `raw` payload.
 * Uses RFC 2047 UTF-8 encoding for non-ASCII subjects (Urdu / Hindi / Punjabi safe).
 */
export function encodeGmailMimeMessage(params: {
  to: string;
  subject: string;
  body: string;
  from?: string;
}): string {
  const cleanTo = params.to.replace(/[\r\n]+/g, ' ').trim();
  const cleanSubject = params.subject.replace(/[\r\n]+/g, ' ').trim();
  const cleanBody = params.body.replace(/\r\n/g, '\n').replace(/\r/g, '\n');

  const hasNonAsciiSubject = /[^\x20-\x7E]/.test(cleanSubject);
  const encodedSubject = hasNonAsciiSubject
    ? `=?UTF-8?B?${encodeUtf8ToBase64Url(cleanSubject)
        .replace(/-/g, '+')
        .replace(/_/g, '/')}?=`
    : cleanSubject;

  const headers: string[] = [];
  if (params.from?.trim()) {
    headers.push(`From: ${params.from.replace(/[\r\n]+/g, ' ').trim()}`);
  }
  headers.push(`To: ${cleanTo}`);
  headers.push(`Subject: ${encodedSubject}`);
  headers.push('MIME-Version: 1.0');
  headers.push('Content-Type: text/plain; charset="UTF-8"');
  headers.push('Content-Transfer-Encoding: 8bit');

  const rawMime = `${headers.join('\r\n')}\r\n\r\n${cleanBody}`;
  return encodeUtf8ToBase64Url(rawMime);
}

/**
 * Extracts a clean header value from Gmail API payload headers.
 */
export function getGmailHeader(
  headers: GmailHeader[] | undefined,
  name: string
): string {
  if (!Array.isArray(headers)) return '';
  const target = name.toLowerCase();
  const found = headers.find((h) => h?.name?.toLowerCase() === target);
  return (found?.value || '').trim();
}

/**
 * Cleans HTML entities commonly returned in Gmail snippets.
 */
export function decodeGmailSnippet(snippet: string): string {
  return (snippet || '')
    .replace(/&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Builds a complete Jarvis Memory + Data backup JSON bundle ready for local download
 * or Google Drive upload.
 */
export function buildJarvisBackupBundle(data: {
  profile?: Partial<UserProfile>;
  memories: MemoryFact[];
  messages: ChatMessage[];
  contacts: Contact[];
  notes: SavedNote[];
  tasks: TaskItem[];
  alarms: AlarmItem[];
  routines: Routine[];
}): JarvisBackupBundle {
  const safeMessages = data.messages.slice(-20000).map((m) => ({
    ...m,
    imagePreview: undefined,
  }));
  const safeMemories = data.memories.slice(0, 10000);
  return {
    version: 2,
    app: 'jarvis-ai-assistant',
    exportedAt: new Date().toISOString(),
    stats: {
      memoriesCount: safeMemories.length,
      messagesCount: safeMessages.length,
      contactsCount: data.contacts.length,
      notesCount: data.notes.length,
      tasksCount: data.tasks.length,
      alarmsCount: data.alarms.length,
      routinesCount: data.routines.length,
    },
    profile: data.profile,
    memories: safeMemories,
    messages: safeMessages,
    contacts: data.contacts,
    notes: data.notes,
    tasks: data.tasks,
    alarms: data.alarms,
    routines: data.routines,
  };
}

/**
 * Validates and parses a Jarvis backup JSON string (supports both v1 legacy exports and v2 Drive bundles).
 */
export function parseAndValidateJarvisBackup(
  rawJson: string
): {ok: true; bundle: JarvisBackupBundle} | {ok: false; error: string} {
  try {
    const parsed = JSON.parse(rawJson) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object') {
      return {ok: false, error: 'Backup file is not a valid JSON object.'};
    }

    const rawMemories = Array.isArray(parsed.memories) ? parsed.memories : [];
    const rawMessages = Array.isArray(parsed.messages)
      ? parsed.messages
      : Array.isArray(parsed.conversations)
        ? parsed.conversations
        : [];
    const rawContacts = Array.isArray(parsed.contacts) ? parsed.contacts : [];
    const rawNotes = Array.isArray(parsed.notes) ? parsed.notes : [];
    const rawTasks = Array.isArray(parsed.tasks) ? parsed.tasks : [];
    const rawAlarms = Array.isArray(parsed.alarms) ? parsed.alarms : [];
    const rawRoutines = Array.isArray(parsed.routines) ? parsed.routines : [];

    const validMemories: MemoryFact[] = rawMemories
      .filter(
        (m): m is MemoryFact =>
          Boolean(m) &&
          typeof m === 'object' &&
          typeof (m as MemoryFact).fact === 'string' &&
          (m as MemoryFact).fact.trim().length > 0
      )
      .slice(0, 10000)
      .map((m, idx) => ({
        id: typeof m.id === 'string' && m.id ? m.id : `mem-restored-${Date.now()}-${idx}`,
        fact: m.fact.trim(),
        category:
          m.category === 'personal' ||
          m.category === 'preference' ||
          m.category === 'event' ||
          m.category === 'contact' ||
          m.category === 'general'
            ? m.category
            : 'general',
        createdAt: typeof m.createdAt === 'string' && m.createdAt ? m.createdAt : 'Restored',
        timestampMs:
          typeof m.timestampMs === 'number' && Number.isFinite(m.timestampMs)
            ? m.timestampMs
            : Date.now() - idx,
      }));

    const validMessages: ChatMessage[] = rawMessages
      .filter(
        (m): m is ChatMessage =>
          Boolean(m) &&
          typeof m === 'object' &&
          typeof (m as ChatMessage).text === 'string' &&
          ((m as ChatMessage).role === 'user' ||
            (m as ChatMessage).role === 'assistant')
      )
      .slice(-20000)
      .map((m, idx) => ({
        id: typeof m.id === 'string' && m.id ? m.id : `msg-restored-${Date.now()}-${idx}`,
        role: m.role,
        text: m.text,
        timestamp: typeof m.timestamp === 'string' ? m.timestamp : '',
        timestampMs:
          typeof m.timestampMs === 'number' ? m.timestampMs : undefined,
      }));

    if (
      validMemories.length === 0 &&
      validMessages.length === 0 &&
      rawContacts.length === 0 &&
      rawNotes.length === 0 &&
      rawTasks.length === 0 &&
      parsed.app !== 'jarvis-ai-assistant'
    ) {
      return {
        ok: false,
        error: 'This file does not contain recognizable Jarvis backup data.',
      };
    }

    const bundle: JarvisBackupBundle = {
      version: 2,
      app: 'jarvis-ai-assistant',
      exportedAt:
        typeof parsed.exportedAt === 'string'
          ? parsed.exportedAt
          : new Date().toISOString(),
      stats: {
        memoriesCount: validMemories.length,
        messagesCount: validMessages.length,
        contactsCount: rawContacts.length,
        notesCount: rawNotes.length,
        tasksCount: rawTasks.length,
        alarmsCount: rawAlarms.length,
        routinesCount: rawRoutines.length,
      },
      profile:
        parsed.profile && typeof parsed.profile === 'object'
          ? (parsed.profile as Partial<UserProfile>)
          : undefined,
      memories: validMemories,
      messages: validMessages,
      contacts: rawContacts as Contact[],
      notes: rawNotes as SavedNote[],
      tasks: rawTasks as TaskItem[],
      alarms: rawAlarms as AlarmItem[],
      routines: rawRoutines as Routine[],
    };

    return {ok: true, bundle};
  } catch {
    return {ok: false, error: 'Could not parse JSON backup file.'};
  }
}

export function isValidEmailAddress(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.trim());
}
