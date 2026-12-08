import { AIProfile, CheckpointRecord, GameRecord } from './types';

/**
 * Small IndexedDB layer. Everything the AI learns lives on this device:
 * profiles, checkpoints, finished games and (if the user loads it) an
 * optional Stockfish teacher build.
 */

const DB_NAME = 'noughtmate';
const DB_VERSION = 1;

export type StoreName = 'profiles' | 'checkpoints' | 'games' | 'sessions' | 'assets';

let dbPromise: Promise<IDBDatabase> | null = null;

function openDatabase(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB is not available in this browser'));
      return;
    }
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains('profiles')) db.createObjectStore('profiles', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('checkpoints')) {
        const store = db.createObjectStore('checkpoints', { keyPath: 'id' });
        store.createIndex('profileId', 'profileId', { unique: false });
      }
      if (!db.objectStoreNames.contains('games')) {
        const store = db.createObjectStore('games', { keyPath: 'id' });
        store.createIndex('profileId', 'profileId', { unique: false });
        store.createIndex('createdAt', 'createdAt', { unique: false });
      }
      if (!db.objectStoreNames.contains('sessions')) {
        const store = db.createObjectStore('sessions', { keyPath: 'id' });
        store.createIndex('profileId', 'profileId', { unique: false });
      }
      if (!db.objectStoreNames.contains('assets')) db.createObjectStore('assets', { keyPath: 'key' });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Could not open IndexedDB'));
  });
  return dbPromise;
}

function requestToPromise<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('IndexedDB request failed'));
  });
}

async function withStore<T>(
  store: StoreName,
  mode: IDBTransactionMode,
  run: (objectStore: IDBObjectStore) => Promise<T> | T,
): Promise<T> {
  const database = await openDatabase();
  return new Promise<T>((resolve, reject) => {
    const transaction = database.transaction(store, mode);
    const objectStore = transaction.objectStore(store);
    let result: T;
    try {
      const value = run(objectStore);
      if (value instanceof Promise) {
        value.then((resolved) => {
          result = resolved;
        }).catch(reject);
      } else {
        result = value;
      }
    } catch (error) {
      reject(error);
      return;
    }
    transaction.oncomplete = () => resolve(result);
    transaction.onerror = () => reject(transaction.error ?? new Error('IndexedDB transaction failed'));
    transaction.onabort = () => reject(transaction.error ?? new Error('IndexedDB transaction aborted'));
  });
}

export const db = {
  async allProfiles(): Promise<AIProfile[]> {
    const rows = await withStore('profiles', 'readonly', (store) => requestToPromise(store.getAll() as IDBRequest<AIProfile[]>));
    return rows.sort((a, b) => a.createdAt - b.createdAt);
  },

  async getProfile(id: string): Promise<AIProfile | undefined> {
    return withStore('profiles', 'readonly', (store) => requestToPromise(store.get(id) as IDBRequest<AIProfile | undefined>));
  },

  async saveProfile(profile: AIProfile): Promise<void> {
    await withStore('profiles', 'readwrite', (store) => requestToPromise(store.put(profile)));
  },

  async deleteProfile(id: string): Promise<void> {
    await withStore('profiles', 'readwrite', (store) => requestToPromise(store.delete(id)));
    await db.deleteCheckpoints(id);
    await db.clearGames(id);
  },

  async listCheckpoints(profileId: string): Promise<CheckpointRecord[]> {
    const rows = await withStore('checkpoints', 'readonly', (store) =>
      requestToPromise(store.index('profileId').getAll(profileId) as IDBRequest<CheckpointRecord[]>),
    );
    return rows.sort((a, b) => b.generation - a.generation);
  },

  async addCheckpoint(checkpoint: CheckpointRecord): Promise<void> {
    await withStore('checkpoints', 'readwrite', (store) => requestToPromise(store.put(checkpoint)));
  },

  async deleteCheckpoints(profileId: string): Promise<void> {
    await withStore('checkpoints', 'readwrite', (store) => {
      const index = store.index('profileId');
      const request = index.openCursor(profileId);
      return new Promise<void>((resolve, reject) => {
        request.onsuccess = () => {
          const cursor = request.result;
          if (cursor) {
            cursor.delete();
            cursor.continue();
          } else {
            resolve();
          }
        };
        request.onerror = () => reject(request.error);
      });
    });
  },

  async listGames(profileId: string, limit = 50): Promise<GameRecord[]> {
    const rows = await withStore('games', 'readonly', (store) =>
      requestToPromise(store.index('profileId').getAll(profileId) as IDBRequest<GameRecord[]>),
    );
    return rows.sort((a, b) => b.createdAt - a.createdAt).slice(0, limit);
  },

  async addGame(game: GameRecord): Promise<void> {
    await withStore('games', 'readwrite', (store) => requestToPromise(store.put(game)));
    // Keep the library bounded without touching training checkpoints.
    const all = await withStore('games', 'readonly', (store) => requestToPromise(store.getAll() as IDBRequest<GameRecord[]>));
    if (all.length > 240) {
      const stale = all.sort((a, b) => a.createdAt - b.createdAt).slice(0, all.length - 240);
      await withStore('games', 'readwrite', (store) => {
        for (const game of stale) store.delete(game.id);
        return undefined;
      });
    }
  },

  async clearGames(profileId: string): Promise<void> {
    await withStore('games', 'readwrite', (store) => {
      const index = store.index('profileId');
      const request = index.openCursor(profileId);
      return new Promise<void>((resolve, reject) => {
        request.onsuccess = () => {
          const cursor = request.result;
          if (cursor) {
            cursor.delete();
            cursor.continue();
          } else {
            resolve();
          }
        };
        request.onerror = () => reject(request.error);
      });
    });
  },

  async getAsset<T>(key: string): Promise<T | undefined> {
    const row = await withStore('assets', 'readonly', (store) =>
      requestToPromise(store.get(key) as IDBRequest<{ key: string; value: T } | undefined>),
    );
    return row?.value;
  },

  async setAsset(key: string, value: unknown): Promise<void> {
    await withStore('assets', 'readwrite', (store) => requestToPromise(store.put({ key, value })));
  },

  async deleteAsset(key: string): Promise<void> {
    await withStore('assets', 'readwrite', (store) => requestToPromise(store.delete(key)));
  },

  async clearAll(): Promise<void> {
    const database = await openDatabase();
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction(
        ['profiles', 'checkpoints', 'games', 'sessions', 'assets'],
        'readwrite',
      );
      for (const name of ['profiles', 'checkpoints', 'games', 'sessions', 'assets']) {
        transaction.objectStore(name).clear();
      }
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error);
    });
  },
};
