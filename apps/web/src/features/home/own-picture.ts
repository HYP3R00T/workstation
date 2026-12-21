// The picture the owner uploads for Home's scene, kept in this browser's IndexedDB with the rest of Home's choices
// (localStorage is too small for a picture). One picture, the same at every hour; a new upload replaces it.
import { useSyncExternalStore } from "react";

/** What the upload asks for: the size Home shows best, and the most it takes. */
export const OWN_PICTURE = {
  width: 2560,
  height: 1440,
  maxBytes: 5 * 1024 * 1024,
  types: ["image/png", "image/jpeg", "image/webp"],
} as const;

const DB = "workstation.home";
const STORE = "pictures";
const KEY = "scene";

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function run<T>(
  mode: IDBTransactionMode,
  act: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const db = await open();
  return new Promise((resolve, reject) => {
    const request = act(db.transaction(STORE, mode).objectStore(STORE));
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

let url: string | undefined;
let loaded = false;
const listeners = new Set<() => void>();

function publish(blob: Blob | undefined): void {
  if (url !== undefined) URL.revokeObjectURL(url);
  url = blob === undefined ? undefined : URL.createObjectURL(blob);
  for (const listener of listeners) listener();
}

function load(): void {
  if (loaded) return;
  loaded = true;
  void run<Blob | undefined>("readonly", (store) => store.get(KEY))
    .then((blob) => publish(blob))
    .catch(() => undefined);
}

/** Why `file` cannot be the picture, or undefined when it can. */
export function pictureProblem(file: File): string | undefined {
  if (!(OWN_PICTURE.types as readonly string[]).includes(file.type))
    return "Use a PNG, JPG or WebP picture.";
  if (file.size > OWN_PICTURE.maxBytes)
    return "The picture is over 5 MB. Save it smaller and try again.";
  return undefined;
}

/** Keeps `file` as the scene's picture, replacing any before it. */
export async function setOwnPicture(file: File): Promise<void> {
  await run("readwrite", (store) => store.put(file, KEY));
  publish(file);
}

export async function clearOwnPicture(): Promise<void> {
  await run("readwrite", (store) => store.delete(KEY));
  publish(undefined);
}

/** An address for the picture, or undefined when there is none. */
export function useOwnPicture(): string | undefined {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      load();
      return () => listeners.delete(listener);
    },
    () => url,
  );
}
