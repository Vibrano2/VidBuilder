import type { Project } from "./types";

/** Minimal IndexedDB wrapper: projects + media blobs, all local to the browser. */
const DB_NAME = "vidbuilder";
const DB_VERSION = 2;

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains("projects")) db.createObjectStore("projects", { keyPath: "id" });
      if (!db.objectStoreNames.contains("media")) db.createObjectStore("media");
      if (!db.objectStoreNames.contains("scheduled_posts")) db.createObjectStore("scheduled_posts", { keyPath: "id" });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function tx<T>(store: string, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return openDb().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const t = db.transaction(store, mode);
        const req = fn(t.objectStore(store));
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
        t.oncomplete = () => db.close();
      }),
  );
}

export async function listProjects(): Promise<Project[]> {
  const all = await tx<Project[]>("projects", "readonly", (s) => s.getAll() as IDBRequest<Project[]>);
  return all.sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function saveProject(project: Project): Promise<void> {
  await tx("projects", "readwrite", (s) => s.put({ ...project, updatedAt: Date.now() }));
}

export async function deleteProject(id: string): Promise<void> {
  await tx("projects", "readwrite", (s) => s.delete(id));
}

export async function putMedia(id: string, blob: Blob): Promise<void> {
  await tx("media", "readwrite", (s) => s.put(blob, id));
}

export async function getMedia(id: string): Promise<Blob | undefined> {
  return tx<Blob | undefined>("media", "readonly", (s) => s.get(id) as IDBRequest<Blob | undefined>);
}

export async function deleteMedia(id: string): Promise<void> {
  await tx("media", "readwrite", (s) => s.delete(id));
}
