// Turns for a folder: workers of one project take turns in its dev worktree, or in its folder when it has no git to make
// one. A worker waits before it starts until the one ahead of it ends. The turns are
// kept in memory: after Core restarts, the workers that resume start at once.

/** How long a worker waits for its turn before it starts anyway, in case the one ahead never says it ended. */
const LONGEST_WAIT = 60 * 60 * 1000;

type Turn = { key: string; start: () => void };
const folders = new Map<string, { holder: string; waiting: Turn[] }>();
const heldBy = new Map<string, string>();

/** Waits for `folder` to be free, then holds it for `key`. Asking again with the key that holds it returns at once. */
export function takeTurn(folder: string, key: string): Promise<void> {
  const current = folders.get(folder);
  if (current === undefined) {
    folders.set(folder, { holder: key, waiting: [] });
    heldBy.set(key, folder);
    return Promise.resolve();
  }
  if (current.holder === key) return Promise.resolve();
  return new Promise((resolve) => {
    const turn: Turn = {
      key,
      start: () => {
        clearTimeout(timer);
        resolve();
      },
    };
    const timer = setTimeout(() => {
      current.waiting = current.waiting.filter((item) => item !== turn);
      resolve();
    }, LONGEST_WAIT);
    timer.unref?.();
    current.waiting.push(turn);
  });
}

/** Takes the folder's turn for `key` only if it is free or already `key`'s, without waiting. */
export function takeFreeTurn(folder: string, key: string): boolean {
  const current = folders.get(folder);
  if (current === undefined) void takeTurn(folder, key);
  return current === undefined || current.holder === key;
}

/** Ends `key`'s turn, if it has one, and starts the next waiting worker's. Unknown keys are ignored. */
export function endTurn(key: string): void {
  const folder = heldBy.get(key);
  if (folder === undefined) return;
  heldBy.delete(key);
  const current = folders.get(folder);
  const next = current?.waiting.shift();
  if (current === undefined || next === undefined) {
    folders.delete(folder);
    return;
  }
  current.holder = next.key;
  heldBy.set(next.key, folder);
  next.start();
}

/** Who holds each folder now, and how many wait: for tests. */
export function turns(): Record<string, { holder: string; waiting: number }> {
  return Object.fromEntries(
    [...folders].map(([folder, item]) => [
      folder,
      { holder: item.holder, waiting: item.waiting.length },
    ]),
  );
}
