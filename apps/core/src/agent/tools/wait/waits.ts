// Who waits for what, while Core runs. A waiting call is parked in Durable and holds nothing; this wakes it when a
// command ends, a path changes or a message arrives. Nothing here is stored: when Core starts, every waiting call is
// woken once to look for itself, and arms its wait again (conversation/runs/commands.ts).
import { createHash } from "node:crypto";
import type { Dirent } from "node:fs";
import { readdir, stat } from "node:fs/promises";
import { dirname, join, relative } from "node:path";
import { type Logger, silentLogger } from "../../../base/logging/logger.ts";
import { inBackground } from "../../../base/shared/in-background.ts";
import { BACKGROUND_CONTEXT } from "../../../models/engine/chord-context.ts";
import { NodeExecutionEnv } from "../../../models/engine/durable-env.ts";

export type WaitFor = {
  conversationId: number;
  /** The signal key it sleeps on. */
  key: string;
  command?: number | undefined;
  path?: string | undefined;
};

type Armed = WaitFor & { stop: () => void };

/** Folders that change all the time and are nobody's work. */
const NOISE = ["node_modules", "__pycache__"];
const MOST_FILES = 20_000;

export class Waits {
  readonly #armed = new Map<number, Armed>();
  log: Logger = silentLogger;
  /** Wakes a parked call. */
  wake: (taskId: number, key: string) => void = () => {};
  /** Whether a message to the conversation has not been read yet, and comes next or only once the turn ends. */
  message: (conversationId: number) => Promise<"next" | "after" | undefined> =
    async () => undefined;

  /** Told of every message to a conversation. */
  onMessage: (conversationId: number) => void = () => {};

  /** Waits for a call; `changed` is asked again once the watcher is on, so nothing falls in between. */
  async arm(
    taskId: number,
    wait: WaitFor,
    changed: () => Promise<boolean>,
  ): Promise<void> {
    this.disarm(taskId);
    const armed: Armed = { ...wait, stop: () => {} };
    this.#armed.set(taskId, armed);
    const { path } = wait;
    if (path !== undefined) {
      const watched = await new NodeExecutionEnv({ cwd: dirname(path) }).watch(
        [{ path, recursive: true, exclude: { hidden: true, names: NOISE } }],
        (change) => {
          if (change.kind === "failed") return;
          inBackground(
            changed().then((yes) => {
              if (yes) this.#wake(taskId, armed);
            }),
            this.log,
            `see what changed in ${path}`,
          );
        },
        BACKGROUND_CONTEXT,
      );
      if (!watched.ok) {
        this.disarm(taskId);
        throw new Error(`${path} cannot be watched: ${watched.error.message}`);
      }
      armed.stop = () =>
        inBackground(
          watched.value.stop(BACKGROUND_CONTEXT),
          this.log,
          `stop watching ${path}`,
        );
      if (this.#armed.get(taskId) !== armed) armed.stop();
    }
    if (await changed()) this.#wake(taskId, armed);
  }

  disarm(taskId: number): void {
    this.#armed.get(taskId)?.stop();
    this.#armed.delete(taskId);
  }

  isAwaited = (command: number): boolean =>
    [...this.#armed.values()].some((wait) => wait.command === command);

  commandEnded(command: number): void {
    this.#wakeAll((wait) => wait.command === command);
  }

  messageCame(conversationId: number): void {
    this.onMessage(conversationId);
    this.#wakeAll((wait) => wait.conversationId === conversationId);
  }

  close(): void {
    this.wake = () => {};
    this.onMessage = () => {};
    for (const taskId of [...this.#armed.keys()]) this.disarm(taskId);
  }

  #wakeAll(is: (wait: Armed) => boolean): void {
    for (const [taskId, wait] of [...this.#armed])
      if (is(wait)) this.#wake(taskId, wait);
  }

  #wake(taskId: number, armed: Armed): void {
    if (this.#armed.get(taskId) !== armed) return;
    this.disarm(taskId);
    this.wake(taskId, armed.key);
  }
}

/** What a file or folder looks like now, as one short text that changes when anything in it does. */
export async function lookOf(path: string): Promise<string> {
  const hash = createHash("sha256");
  await each(path, (file, info) =>
    hash.update(`${file}\n${info.mtimeMs}:${info.size}\n`),
  );
  return hash.digest("base64url").slice(0, 22);
}

/** The files of `path` written since `since`, newest first, relative to it. */
export async function changedSince(
  path: string,
  since: number,
): Promise<string[]> {
  const found: { file: string; at: number }[] = [];
  await each(path, (file, info) => {
    if (info.file && Math.max(info.mtimeMs, info.ctimeMs) >= since)
      found.push({ file, at: info.mtimeMs });
  });
  return found
    .sort((a, b) => b.at - a.at)
    .map(({ file }) => relative(path, file) || path);
}

type Info = { mtimeMs: number; ctimeMs: number; size: number; file: boolean };

async function each(
  path: string,
  visit: (path: string, info: Info) => void,
): Promise<void> {
  let left = MOST_FILES;
  const walk = async (at: string): Promise<void> => {
    if (left-- <= 0) return;
    const info = await stat(at).catch(() => undefined);
    if (info === undefined) return;
    visit(at, {
      mtimeMs: info.mtimeMs,
      ctimeMs: info.ctimeMs,
      size: info.isFile() ? info.size : 0,
      file: info.isFile(),
    });
    if (!info.isDirectory()) return;
    const entries: Dirent[] = await readdir(at, { withFileTypes: true }).catch(
      () => [],
    );
    for (const entry of entries.sort((a, b) => (a.name < b.name ? -1 : 1)))
      if (
        !entry.name.startsWith(".") &&
        !NOISE.includes(entry.name) &&
        !entry.isSymbolicLink()
      )
        await walk(join(at, entry.name));
  };
  await walk(path);
}
