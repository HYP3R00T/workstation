// The pictures and files attached to messages not sent yet, in this browser's IndexedDB: localStorage holds about 5 MB.
// The draft (message-drafts.ts) names them by id, and only what a box shows is read back into memory.

const DB = "workstation.drafts";
const STORE = "files";
/** A file no draft names is cleared away once it is this old: another window may be about to name it. */
const LEFT_MS = 24 * 60 * 60 * 1000;

/** What the page holds, in base64. */
const held = new Map<string, string>();
/** Those that are only on the page: still being written, or the browser had no room. */
const unkept = new Set<string>();

let opened: Promise<IDBDatabase> | undefined;

function open(): Promise<IDBDatabase> {
  opened ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DB, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  }).catch((error) => {
    opened = undefined;
    throw error;
  });
  return opened;
}

/** Runs one step and answers once it is on the disk. */
async function run<T>(
  mode: IDBTransactionMode,
  act: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const step = (await open()).transaction(STORE, mode);
  const request = act(step.objectStore(STORE));
  return new Promise((resolve, reject) => {
    step.oncomplete = () => resolve(request.result);
    step.onabort = () => reject(step.error);
    step.onerror = () => reject(step.error);
  });
}

/** Keeps a file and answers its id, once another window could read it too. Without room it stays on the page alone. */
export async function keepFile(data: string): Promise<string> {
  const id = `${Date.now()}-${crypto.randomUUID()}`;
  held.set(id, data);
  unkept.add(id);
  await run("readwrite", (store) => store.put(data, id)).then(
    () => unkept.delete(id),
    () => undefined,
  );
  return id;
}

export const heldFile = (id: string): string | undefined => held.get(id);

/** Reads files into the page; answers the ids of those that are gone. */
export async function readFiles(ids: readonly string[]): Promise<string[]> {
  const found = await Promise.all(
    ids.map(async (id) => {
      if (held.has(id)) return true;
      const data = await run<unknown>("readonly", (store) =>
        store.get(id),
      ).catch(() => undefined);
      if (typeof data === "string") held.set(id, data);
      return typeof data === "string";
    }),
  );
  return ids.filter((_, at) => !found[at]);
}

export function dropFiles(ids: readonly string[]): void {
  for (const id of ids) {
    held.delete(id);
    unkept.delete(id);
    void run("readwrite", (store) => store.delete(id)).catch(() => undefined);
  }
}

/** Whether every attached file outlives the page. */
export const filesKept = (): boolean => unkept.size === 0;

/** Clears away files that no draft names any more. */
export async function clearLeftFiles(
  named: () => ReadonlySet<string>,
): Promise<void> {
  const ids = await run("readonly", (store) => store.getAllKeys()).catch(
    () => [],
  );
  const inUse = named();
  dropFiles(
    ids
      .map(String)
      .filter(
        (id) =>
          !inUse.has(id) && Number(id.split("-")[0]) < Date.now() - LEFT_MS,
      ),
  );
}
