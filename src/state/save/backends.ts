/**
 * Where saves live: IndexedDB first, with the host API and localStorage kept readable for
 * saves older builds left there.
 */
import { ACTIVE_SAVE_SLOT_KEY, SAVE_SLOTS, type SaveSlot, type StorageBackend } from './types';

interface WindowWithStorage extends Window {
  storage?: {
    get(key: string): Promise<{ value?: string | null } | null>;
    set(key: string, value: string): Promise<void>;
    delete?(key: string): Promise<unknown>;
  };
}

const INDEXED_DB_NAME = 'pennant-sim';
const INDEXED_DB_STORE = 'save-data';

const hostStorage: StorageBackend = {
  async get(key) {
    if (typeof window === 'undefined') throw new Error('Host storage is unavailable');
    const enhancedWindow = window as WindowWithStorage;
    if (!enhancedWindow.storage?.get) throw new Error('Host storage is unavailable');
    const result = await enhancedWindow.storage.get(key);
    return result?.value ?? null;
  },
  async set(key, value) {
    if (typeof window === 'undefined') throw new Error('Host storage is unavailable');
    const enhancedWindow = window as WindowWithStorage;
    if (!enhancedWindow.storage?.set) throw new Error('Host storage is unavailable');
    await enhancedWindow.storage.set(key, value);
  },
  async remove(key) {
    if (typeof window === 'undefined') throw new Error('Host storage is unavailable');
    const enhancedWindow = window as WindowWithStorage;
    if (!enhancedWindow.storage?.delete) throw new Error('Host storage cannot delete keys');
    await enhancedWindow.storage.delete(key);
  },
  // Where there is no host store nothing is kept in it; where there is one, it cannot list
  // its keys, so no listing that includes it is complete.
  async keys() {
    if (typeof window === 'undefined' || !(window as WindowWithStorage).storage?.get) return [];
    throw new Error('Host storage cannot list keys');
  },
};

const localStorageBackend: StorageBackend = {
  async get(key) {
    if (typeof window === 'undefined') throw new Error('Local storage is unavailable');
    return window.localStorage?.getItem(key) ?? null;
  },
  async set(key, value) {
    if (typeof window === 'undefined') throw new Error('Local storage is unavailable');
    window.localStorage.setItem(key, value);
  },
  async remove(key) {
    if (typeof window === 'undefined') throw new Error('Local storage is unavailable');
    window.localStorage.removeItem(key);
  },
  async keys(prefix) {
    let storage: Storage | undefined;
    try {
      storage = typeof window === 'undefined' ? undefined : window.localStorage;
    } catch {
      // Blocked by the browser (a SecurityError): it holds nothing this page can read.
    }
    if (!storage) return [];
    const keys: string[] = [];
    for (let index = 0; index < storage.length; index += 1) {
      const key = storage.key(index);
      if (key?.startsWith(prefix)) keys.push(key);
    }
    return keys;
  },
};

function openSaveDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB is unavailable'));
      return;
    }
    const request = indexedDB.open(INDEXED_DB_NAME, 1);
    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(INDEXED_DB_STORE)) {
        database.createObjectStore(INDEXED_DB_STORE);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('IndexedDB could not be opened'));
  });
}

/**
 * One connection for the page's lifetime: opening one per read made a load of a long save
 * (hundreds of chunks) open and close the database hundreds of times. It is dropped when
 * the browser closes it or another page upgrades the database, and reopened on next use.
 */
let saveDatabase: Promise<IDBDatabase> | null = null;
function connectSaveDatabase(): Promise<IDBDatabase> {
  if (!saveDatabase) {
    const opening = openSaveDatabase().then(
      (database) => {
        const forget = () => {
          if (saveDatabase === opening) saveDatabase = null;
        };
        database.onversionchange = () => {
          database.close();
          forget();
        };
        database.onclose = forget;
        return database;
      },
      (error: unknown) => {
        saveDatabase = null;
        throw error;
      },
    );
    saveDatabase = opening;
  }
  return saveDatabase;
}

/** A transaction on the shared connection; a connection closed under it is reopened once. */
async function withSaveStore<T>(
  mode: IDBTransactionMode,
  run: (store: IDBObjectStore, transaction: IDBTransaction) => Promise<T>,
): Promise<T> {
  for (let attempt = 0; ; attempt += 1) {
    const database = await connectSaveDatabase();
    let transaction: IDBTransaction;
    try {
      transaction = database.transaction(INDEXED_DB_STORE, mode);
    } catch (error) {
      // InvalidStateError: the connection is closing. Open a fresh one and try again.
      saveDatabase = null;
      if (attempt > 0) throw error;
      continue;
    }
    return run(transaction.objectStore(INDEXED_DB_STORE), transaction);
  }
}

const settle = (transaction: IDBTransaction, action: string) =>
  new Promise<void>((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = () =>
      reject(transaction.error ?? new Error(`IndexedDB ${action} could not be completed`));
    transaction.onabort = () =>
      reject(transaction.error ?? new Error(`IndexedDB ${action} was aborted`));
  });

const indexedDbStorage: StorageBackend = {
  get(key) {
    return withSaveStore(
      'readonly',
      (store) =>
        new Promise<string | null>((resolve, reject) => {
          const request = store.get(key);
          request.onsuccess = () =>
            resolve(typeof request.result === 'string' ? request.result : null);
          request.onerror = () =>
            reject(request.error ?? new Error('IndexedDB read could not be completed'));
        }),
    );
  },
  set(key, value) {
    return withSaveStore('readwrite', (store, transaction) => {
      const done = settle(transaction, 'write');
      store.put(value, key);
      return done;
    });
  },
  remove(key) {
    return withSaveStore('readwrite', (store, transaction) => {
      const done = settle(transaction, 'delete');
      store.delete(key);
      return done;
    });
  },
  keys(prefix) {
    if (typeof indexedDB === 'undefined') return Promise.resolve([]);
    return withSaveStore(
      'readonly',
      (store) =>
        new Promise<string[]>((resolve, reject) => {
          // Every key that starts with the prefix sorts between it and the prefix followed by
          // the highest code unit, so the store hands back just those.
          const request = store.getAllKeys(IDBKeyRange.bound(prefix, `${prefix}\uffff`));
          request.onsuccess = () =>
            resolve(request.result.filter((key): key is string => typeof key === 'string'));
          request.onerror = () =>
            reject(request.error ?? new Error('IndexedDB keys could not be listed'));
        }),
    );
  },
};

/**
 * Try durable browser stores in order. IndexedDB is the primary store for large
 * multi-season saves. The host API and localStorage remain readable fallbacks for
 * existing saves and restricted browser environments.
 */
export function createResilientStorageBackend(backends: StorageBackend[]): StorageBackend {
  return {
    async get(key) {
      for (const backend of backends) {
        try {
          const value = await backend.get(key);
          if (value !== null) return value;
        } catch {
          // A blocked/unavailable backend must not hide a valid save in the next store.
        }
      }
      return null;
    },
    async set(key, value) {
      // The first store's failure is the one worth reporting (a full disk, say); the later
      // stores' are usually only "not available here".
      let firstError: unknown = null;
      for (const [index, backend] of backends.entries()) {
        try {
          await backend.set(key, value);
        } catch (error) {
          firstError ??= error;
          continue;
        }
        // `get` prefers earlier stores, so an older value left there would shadow this write
        // (e.g. a save root pointing at chunks that are about to be cleaned up). Clear it, or
        // fail the write so the caller keeps its previous, still-consistent state.
        await removeFrom(backends.slice(0, index), key);
        return;
      }
      throw firstError ?? new Error('No storage backend available');
    },
    async remove(key) {
      await removeFrom(backends, key);
    },
    async keys(prefix) {
      // Housekeeping trusts a listing to be complete, so a store that may hold keys it
      // cannot list fails the listing rather than leave them out. A store with nothing
      // readable in it lists nothing.
      const found = new Set<string>();
      for (const backend of backends) {
        if (!backend.keys) throw new Error('A storage backend cannot list its keys.');
        for (const key of await backend.keys(prefix)) found.add(key);
      }
      return [...found];
    },
  };
}

/** Delete `key` from every store that still holds it. Unreachable stores hold nothing readable. */
async function removeFrom(backends: StorageBackend[], key: string): Promise<void> {
  for (const backend of backends) {
    let existing: string | null;
    try {
      existing = await backend.get(key);
    } catch {
      continue;
    }
    if (existing === null) continue;
    if (!backend.remove) throw new Error(`Storage backend cannot delete ${key}.`);
    await backend.remove(key);
  }
}

/**
 * localStorage holds about 5MB, less than a new world's first save, so it is no place to
 * fall back to: a save that did not fit IndexedDB failed there as well, later and more
 * confusingly. It stays readable (and clearable) for saves an older build left in it.
 */
const legacyLocalStorage: StorageBackend = {
  get: localStorageBackend.get,
  remove: localStorageBackend.remove,
  keys: localStorageBackend.keys,
  async set() {
    throw new Error('localStorage is read-only: saves are written to IndexedDB');
  },
};

/** The store every save goes to unless a caller (a test, say) passes its own. */
export const browserStorage = createResilientStorageBackend([
  indexedDbStorage,
  hostStorage,
  legacyLocalStorage,
]);

let persistenceRequestStarted = false;

/** Best-effort protection against browser eviction. Capacity is still browser/device limited. */
export async function requestPersistentBrowserStorage(): Promise<boolean | null> {
  if (typeof navigator === 'undefined' || !navigator.storage?.persist) return null;
  try {
    return await navigator.storage.persist();
  } catch {
    return false;
  }
}

export function requestPersistenceOnce(): void {
  if (persistenceRequestStarted) return;
  persistenceRequestStarted = true;
  void requestPersistentBrowserStorage();
}

const isSaveSlot = (value: number): value is SaveSlot => SAVE_SLOTS.includes(value as SaveSlot);

export async function getActiveSaveSlot(
  backend: StorageBackend = browserStorage,
): Promise<SaveSlot> {
  const raw = await backend.get(ACTIVE_SAVE_SLOT_KEY);
  const parsed = Number.parseInt(raw ?? '', 10);
  return isSaveSlot(parsed) ? parsed : 1;
}

export async function setActiveSaveSlot(
  slot: SaveSlot,
  backend: StorageBackend = browserStorage,
): Promise<void> {
  await backend.set(ACTIVE_SAVE_SLOT_KEY, String(slot));
}
