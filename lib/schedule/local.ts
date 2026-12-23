import type { ScheduledPost } from "./logic";

/** Local scheduling queue in IndexedDB — identical shape to cloud rows,
 * fully functional signed-out. Same database as editor projects (v2). */
const DB_NAME = "vidbuilder";
const DB_VERSION = 2;
const STORE = "scheduled_posts";

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains("projects")) db.createObjectStore("projects", { keyPath: "id" });
      if (!db.objectStoreNames.contains("media")) db.createObjectStore("media");
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: "id" });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return openDb().then((db) => new Promise<T>((resolve, reject) => {
    const t = db.transaction(STORE, mode);
    const req = fn(t.objectStore(STORE));
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
    t.oncomplete = () => db.close();
  }));
}

export async function listLocalPosts(): Promise<ScheduledPost[]> {
  const all = await tx<ScheduledPost[]>("readonly", (s) => s.getAll() as IDBRequest<ScheduledPost[]>);
  return all.sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt));
}
export async function saveLocalPost(post: ScheduledPost): Promise<void> {
  await tx("readwrite", (s) => s.put(post));
}
export async function deleteLocalPost(id: string): Promise<void> {
  await tx("readwrite", (s) => s.delete(id));
}
