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

const DB_NAME = 'jarvis_memory_vault_v1';
const DB_VERSION = 1;
const STORE_NAME = 'vault_kv';

export type VaultKey =
  | 'memories'
  | 'messages'
  | 'contacts'
  | 'notes'
  | 'tasks'
  | 'alarms'
  | 'routines'
  | 'profile';

export interface VaultSnapshot {
  memories?: MemoryFact[];
  messages?: ChatMessage[];
  contacts?: Contact[];
  notes?: SavedNote[];
  tasks?: TaskItem[];
  alarms?: AlarmItem[];
  routines?: Routine[];
  profile?: UserProfile;
}

export interface VaultStorageStats {
  backend: 'indexeddb' | 'localstorage';
  estimatedPayloadBytes: number;
  browserUsageBytes: number | null;
  browserQuotaBytes: number | null;
  maxMemoriesCapacity: number;
  maxMessagesCapacity: number;
}

let dbPromise: Promise<IDBDatabase | null> | null = null;

function openVaultDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') {
    return Promise.resolve(null);
  }
  if (dbPromise) return dbPromise;

  dbPromise = new Promise<IDBDatabase | null>((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => {
        dbPromise = null;
        resolve(null);
      };
      req.onblocked = () => resolve(null);
    } catch {
      dbPromise = null;
      resolve(null);
    }
  });

  return dbPromise;
}

export async function readVaultKey<T>(key: VaultKey): Promise<T | undefined> {
  const db = await openVaultDb();
  if (!db) return undefined;

  return new Promise<T | undefined>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(key);
      req.onsuccess = () => resolve(req.result as T | undefined);
      req.onerror = () => resolve(undefined);
    } catch {
      resolve(undefined);
    }
  });
}

export async function saveVaultKey<T>(key: VaultKey, value: T): Promise<boolean> {
  const db = await openVaultDb();
  if (!db) return false;

  return new Promise<boolean>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.put(value, key);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

export async function loadFullVaultSnapshot(): Promise<VaultSnapshot | null> {
  const db = await openVaultDb();
  if (!db) return null;

  const [memories, messages, contacts, notes, tasks, alarms, routines, profile] =
    await Promise.all([
      readVaultKey<MemoryFact[]>('memories'),
      readVaultKey<ChatMessage[]>('messages'),
      readVaultKey<Contact[]>('contacts'),
      readVaultKey<SavedNote[]>('notes'),
      readVaultKey<TaskItem[]>('tasks'),
      readVaultKey<AlarmItem[]>('alarms'),
      readVaultKey<Routine[]>('routines'),
      readVaultKey<UserProfile>('profile'),
    ]);

  return {
    memories,
    messages,
    contacts,
    notes,
    tasks,
    alarms,
    routines,
    profile,
  };
}

export async function saveFullVaultSnapshot(
  snapshot: VaultSnapshot
): Promise<boolean> {
  const db = await openVaultDb();
  if (!db) return false;

  return new Promise<boolean>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      (Object.keys(snapshot) as VaultKey[]).forEach((k) => {
        if (snapshot[k] !== undefined) {
          store.put(snapshot[k], k);
        }
      });
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

export async function getVaultStorageStats(
  currentData: VaultSnapshot
): Promise<VaultStorageStats> {
  const db = await openVaultDb();
  let estimatedPayloadBytes = 0;
  try {
    estimatedPayloadBytes = new TextEncoder().encode(
      JSON.stringify(currentData)
    ).length;
  } catch {
    estimatedPayloadBytes = 0;
  }

  let browserUsageBytes: number | null = null;
  let browserQuotaBytes: number | null = null;
  try {
    if (
      typeof navigator !== 'undefined' &&
      navigator.storage &&
      typeof navigator.storage.estimate === 'function'
    ) {
      const est = await navigator.storage.estimate();
      browserUsageBytes = typeof est.usage === 'number' ? est.usage : null;
      browserQuotaBytes = typeof est.quota === 'number' ? est.quota : null;
    }
  } catch {
    // Ignore storage estimate unavailability
  }

  return {
    backend: db ? 'indexeddb' : 'localstorage',
    estimatedPayloadBytes,
    browserUsageBytes,
    browserQuotaBytes,
    maxMemoriesCapacity: 10000,
    maxMessagesCapacity: 20000,
  };
}
