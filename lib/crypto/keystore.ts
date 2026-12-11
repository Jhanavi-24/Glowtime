// Keeps the unlocked photo key on this device.
//
// The key is stored as a NON-extractable CryptoKey: page scripts can use it to
// encrypt/decrypt, but nothing can read the key bytes back out.
//   remember = true  → IndexedDB, survives reloads until sign-out
//   remember = false → memory only, gone on reload / tab close (shared computers)

const DB_NAME = "glowtime-keys";
const STORE = "photo-keys";

type StoredKey = { userId: string; keyVersion: number; key: CryptoKey };

const memory = new Map<string, StoredKey>();

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: "userId" });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function withStore<T>(
  mode: IDBTransactionMode,
  run: (store: IDBObjectStore) => IDBRequest,
): Promise<T> {
  const db = await openDb();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const req = run(tx.objectStore(STORE));
      tx.oncomplete = () => resolve(req.result as T);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

export async function saveKey(
  userId: string,
  keyVersion: number,
  key: CryptoKey,
  remember: boolean,
): Promise<void> {
  if (key.extractable) throw new Error("Refusing to store an extractable photo key");
  const entry: StoredKey = { userId, keyVersion, key };
  memory.set(userId, entry);
  if (remember) {
    await withStore("readwrite", (s) => s.put(entry));
  } else {
    await withStore("readwrite", (s) => s.delete(userId));
  }
}

export async function loadKey(userId: string): Promise<StoredKey | null> {
  const cached = memory.get(userId);
  if (cached) return cached;
  const stored = await withStore<StoredKey | undefined>("readonly", (s) => s.get(userId));
  if (stored) memory.set(userId, stored);
  return stored ?? null;
}

/** True if the key is saved in IndexedDB (not just held in memory). */
export async function isRemembered(userId: string): Promise<boolean> {
  return (await withStore<StoredKey | undefined>("readonly", (s) => s.get(userId))) !== undefined;
}

/** Called on sign-out: forget every key on this device. */
export async function clearKeys(): Promise<void> {
  memory.clear();
  await withStore("readwrite", (s) => s.clear());
}
