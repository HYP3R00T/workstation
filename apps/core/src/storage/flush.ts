// Making sure that what was written is on the disk itself. Until then a power cut can leave a file that is there and
// empty, or undo a rename. What must hold after one is flushed before the step that relies on it.
import { lstat, open, readdir } from "node:fs/promises";
import { join } from "node:path";

/** How many files at once: a disk writes several in the time of one. */
const AT_ONCE = 32;

/** Flushes one file, or a folder's own list of names: which files are in it, and under which names. */
export async function flush(path: string): Promise<void> {
  const handle = await open(path, "r");
  try {
    await handle.sync();
  } finally {
    await handle.close();
  }
}

/** Flushes a file or folder with everything in it. */
export async function flushAll(root: string): Promise<void> {
  if (!(await lstat(root)).isDirectory()) return flush(root);
  const files: string[] = [];
  const folders = [root];
  for (const folder of folders)
    for (const entry of await readdir(folder, { withFileTypes: true })) {
      const path = join(folder, entry.name);
      if (entry.isDirectory()) folders.push(path);
      else if (entry.isFile()) files.push(path);
    }
  // The files first, then the folders that name them.
  for (const paths of [files, folders.reverse()]) {
    const left = paths.values();
    await Promise.all(
      Array.from({ length: AT_ONCE }, async () => {
        for (const path of left) await flush(path);
      }),
    );
  }
}
