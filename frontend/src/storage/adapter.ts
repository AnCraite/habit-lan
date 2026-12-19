import {
  createDefaultSkipTags,
  createEmptyDatabaseState,
  type DatabaseState,
} from '../domain';
import { getNativeBridge } from './nativeBridge';

export type StorageKind = 'native' | 'indexeddb' | 'localstorage';

export interface StorageAdapter {
  kind: StorageKind;
  load(): Promise<DatabaseState>;
  save(state: DatabaseState): Promise<void>;
}

const IDB_NAME = 'habit-lan-db';
const IDB_VERSION = 1;
const IDB_STORE = 'state';
const IDB_KEY = 'db';
const LOCAL_STORAGE_KEY = 'habit-lan-db-v1';

export function getDefaultServerUrl(): string {
  if (typeof window === 'undefined') {
    return '';
  }
  const { protocol, origin } = window.location;
  if (protocol === 'http:' || protocol === 'https:') {
    return origin;
  }
  return '';
}

export function normalizeDatabaseState(raw: unknown): DatabaseState {
  const defaultUrl = getDefaultServerUrl();
  if (!raw || typeof raw !== 'object') {
    return createEmptyDatabaseState(defaultUrl);
  }

  const obj = raw as Partial<DatabaseState>;
  const habits = Array.isArray(obj.habits) ? obj.habits : [];
  const skipTags =
    Array.isArray(obj.skip_tags) && obj.skip_tags.length > 0
      ? obj.skip_tags
      : createDefaultSkipTags();
  const habitLogs = Array.isArray(obj.habit_logs) ? obj.habit_logs : [];

  const settingsObj =
    obj.settings && typeof obj.settings === 'object' ? obj.settings : undefined;
  const serverUrl =
    typeof settingsObj?.server_url === 'string' && settingsObj.server_url.trim().length > 0
      ? settingsObj.server_url
      : defaultUrl;
  const lastSyncAt =
    typeof settingsObj?.last_sync_at === 'string' ? settingsObj.last_sync_at : null;

  return {
    schema_version: 1,
    habits,
    skip_tags: skipTags,
    habit_logs: habitLogs,
    settings: {
      server_url: serverUrl,
      last_sync_at: lastSyncAt,
    },
  };
}

function parseStoredJson(json: string | null): DatabaseState {
  if (!json) {
    return createEmptyDatabaseState(getDefaultServerUrl());
  }
  try {
    return normalizeDatabaseState(JSON.parse(json));
  } catch {
    return createEmptyDatabaseState(getDefaultServerUrl());
  }
}

function createNativeAdapter(): StorageAdapter {
  const bridge = getNativeBridge()!;
  return {
    kind: 'native',
    async load(): Promise<DatabaseState> {
      const json = await bridge.loadDB();
      return parseStoredJson(json);
    },
    async save(state: DatabaseState): Promise<void> {
      await bridge.saveDB(JSON.stringify(state));
    },
  };
}

function openIndexedDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = window.indexedDB.open(IDB_NAME, IDB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(IDB_STORE)) {
        db.createObjectStore(IDB_STORE);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('IndexedDB open failed'));
  });
}

function readFromIndexedDB(): Promise<string | null> {
  return openIndexedDB().then(
    (db) =>
      new Promise<string | null>((resolve, reject) => {
        const tx = db.transaction(IDB_STORE, 'readonly');
        const store = tx.objectStore(IDB_STORE);
        const req = store.get(IDB_KEY);
        req.onsuccess = () => {
          const val = req.result;
          resolve(typeof val === 'string' ? val : val ? JSON.stringify(val) : null);
        };
        req.onerror = () => reject(req.error ?? new Error('IndexedDB read failed'));
        tx.oncomplete = () => db.close();
        tx.onerror = () => {
          db.close();
          reject(tx.error ?? new Error('IndexedDB tx error'));
        };
      })
  );
}

function writeToIndexedDB(json: string): Promise<void> {
  return openIndexedDB().then(
    (db) =>
      new Promise<void>((resolve, reject) => {
        const tx = db.transaction(IDB_STORE, 'readwrite');
        const store = tx.objectStore(IDB_STORE);
        const req = store.put(json, IDB_KEY);
        req.onerror = () => reject(req.error ?? new Error('IndexedDB write failed'));
        tx.oncomplete = () => {
          db.close();
          resolve();
        };
        tx.onerror = () => {
          db.close();
          reject(tx.error ?? new Error('IndexedDB tx error'));
        };
      })
  );
}

function createLocalStorageAdapter(): StorageAdapter {
  return {
    kind: 'localstorage',
    async load(): Promise<DatabaseState> {
      try {
        return parseStoredJson(window.localStorage.getItem(LOCAL_STORAGE_KEY));
      } catch {
        return createEmptyDatabaseState(getDefaultServerUrl());
      }
    },
    async save(state: DatabaseState): Promise<void> {
      window.localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(state));
    },
  };
}

function createBrowserAdapter(): StorageAdapter {
  const hasIDB = typeof window !== 'undefined' && typeof window.indexedDB !== 'undefined';
  if (!hasIDB) {
    return createLocalStorageAdapter();
  }

  let fallbackToLocal = false;

  return {
    kind: 'indexeddb',
    async load(): Promise<DatabaseState> {
      if (fallbackToLocal) {
        return createLocalStorageAdapter().load();
      }
      try {
        const json = await readFromIndexedDB();
        if (json !== null) {
          return parseStoredJson(json);
        }
        // Миграция с localStorage fallback, если там уже лежат данные
        try {
          const legacy = window.localStorage.getItem(LOCAL_STORAGE_KEY);
          if (legacy) {
            return parseStoredJson(legacy);
          }
        } catch {
          // ignore
        }
        return createEmptyDatabaseState(getDefaultServerUrl());
      } catch {
        fallbackToLocal = true;
        return createLocalStorageAdapter().load();
      }
    },
    async save(state: DatabaseState): Promise<void> {
      const json = JSON.stringify(state);
      if (fallbackToLocal) {
        window.localStorage.setItem(LOCAL_STORAGE_KEY, json);
        return;
      }
      try {
        await writeToIndexedDB(json);
      } catch {
        fallbackToLocal = true;
        window.localStorage.setItem(LOCAL_STORAGE_KEY, json);
      }
    },
  };
}

export function createStorageAdapter(): StorageAdapter {
  if (getNativeBridge()) {
    return createNativeAdapter();
  }
  return createBrowserAdapter();
}
