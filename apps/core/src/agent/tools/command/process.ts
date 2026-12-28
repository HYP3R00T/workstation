// Commands that run in the background: a process group each, its output in a file, and what became of it. They live in
// this process: they end with Core, also when Core is killed, because a small watcher in each group holds a pipe from
// Core and ends the group when that closes.
import { spawn } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { appendFile, open } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type Logger, silentLogger } from "../../../base/logging/logger.ts";
import { inBackground } from "../../../base/shared/in-background.ts";
import { fenced } from "../../../safety/fence/fence.ts";
import { held } from "../../../safety/fence/hold.ts";
import { RAN_OUT, room } from "../../../safety/fence/room.ts";

export type CommandRecord = {
  id: number;
  conversationId: number;
  command: string;
  cwd: string;
  startedAt: number;
  endedAt?: number;
  code?: number;
  /** Why it ended: by itself, its time limit, someone's Stop, or Core's own end. */
  how?: "exited" | "timeout" | "stopped" | "core";
  /** Someone was waiting for its end, so it needs no message of its own. */
  awaited?: boolean;
};

type Running = {
  record: CommandRecord;
  end: (how: NonNullable<CommandRecord["how"]>) => void;
  ended: Promise<void>;
};

/** Ends the whole group once Core's end of pipe 3 closes; the command itself does not get the pipe. */
const WITH_CORE =
  '{ cat <&3; kill -KILL 0; } >/dev/null 2>&1 & exec 3<&-; exec bash -c "$0"';
/** How long a command gets to end by itself after Stop. */
const GRACE_MS = 3000;
/** Output kept per command: twice this, the older half dropped whole. */
const HALF = 5_000_000;
const KEEP_MS = 7 * 24 * 60 * 60 * 1000;
/** The most one read gives; the tool cuts it further. */
const MOST_READ = 200_000;

export class Commands {
  readonly #folder: string;
  readonly #records = new Map<number, CommandRecord>();
  readonly #running = new Map<number, Running>();
  /** Bytes dropped from the front of a command's output, and where its reader is. */
  readonly #dropped = new Map<number, number>();
  readonly #read = new Map<number, number>();
  log: Logger = silentLogger;
  /** Told when a command ended. */
  onEnd: (record: CommandRecord) => void = () => {};
  /** Whether something waits for this command's end. */
  isAwaited: (id: number) => boolean = () => false;

  constructor(folder?: string) {
    this.#folder =
      folder ?? mkdtempSync(join(tmpdir(), "workstation-commands-"));
    mkdirSync(this.#folder, { recursive: true, mode: 0o700 });
    for (const name of readdirSync(this.#folder)) {
      if (!name.endsWith(".json")) continue;
      try {
        const path = join(this.#folder, name);
        const record = JSON.parse(readFileSync(path, "utf8")) as CommandRecord;
        // It ended with the Core that ran it.
        if (record.endedAt === undefined) {
          record.endedAt = statSync(path).mtimeMs;
          record.how = "core";
        }
        if (Date.now() - record.endedAt > KEEP_MS) this.#forget(record.id);
        else this.#records.set(record.id, record);
      } catch {
        // Not one of ours, or half written.
      }
    }
  }

  get(id: number): CommandRecord | undefined {
    return this.#records.get(id);
  }

  /** A conversation's commands, newest first. */
  of(conversationId: number): CommandRecord[] {
    return [...this.#records.values()]
      .filter((record) => record.conversationId === conversationId)
      .sort((a, b) => b.id - a.id);
  }

  /** Starts a command. The same id again is the same command, which never starts twice. */
  start(
    id: number,
    {
      env,
      run,
      timeoutMs,
      ...about
    }: Pick<CommandRecord, "conversationId" | "command" | "cwd"> & {
      env: Readonly<Record<string, string>>;
      /** What bash runs, where that is not the command as it is shown. */
      run?: string | undefined;
      timeoutMs?: number | undefined;
    },
  ): CommandRecord {
    const known = this.#records.get(id);
    if (known !== undefined) return known;
    const record: CommandRecord = { id, ...about, startedAt: Date.now() };
    this.#records.set(id, record);
    rmSync(this.#log(id), { force: true });
    rmSync(this.#older(id), { force: true });
    writeFileSync(this.#log(id), "", { mode: 0o600 });
    this.#save(record);

    const child = spawn(
      ...held(
        fenced("bash", ["-c", WITH_CORE, run ?? about.command], {
          folder: about.cwd,
          conversation: about.conversationId,
        }),
        { folder: about.cwd, conversation: about.conversationId },
      ),
      {
        cwd: about.cwd,
        detached: true,
        env: { ...process.env, ...env },
        stdio: ["ignore", "pipe", "pipe", "pipe"],
      },
    );
    const kill = (signal: "SIGTERM" | "SIGKILL") => {
      if (child.pid === undefined) return;
      try {
        process.kill(-child.pid, signal);
      } catch {
        // It is gone.
      }
    };
    let how: CommandRecord["how"];
    let hard: ReturnType<typeof setTimeout> | undefined;
    const end = (why: NonNullable<CommandRecord["how"]>) => {
      if (how !== undefined || record.endedAt !== undefined) return;
      how = why;
      kill("SIGTERM");
      hard = setTimeout(() => kill("SIGKILL"), GRACE_MS);
    };
    const limit =
      timeoutMs === undefined
        ? undefined
        : setTimeout(() => end("timeout"), timeoutMs);

    let writes = Promise.resolve();
    let size = 0;
    // One chunk at a time, so a command that floods is held back instead of filling the memory.
    const keep = (stream: NodeJS.ReadableStream) => (chunk: Buffer) => {
      stream.pause();
      writes = writes
        .then(async () => {
          if (size > HALF) {
            const before = this.#dropped.get(id) ?? 0;
            const gone = existsSync(this.#older(id))
              ? statSync(this.#older(id)).size
              : 0;
            renameSync(this.#log(id), this.#older(id));
            this.#dropped.set(id, before + gone);
            size = 0;
          }
          size += chunk.length;
          await appendFile(this.#log(id), chunk, { mode: 0o600 });
        })
        .catch(() => {})
        .finally(() => stream.resume());
    };
    for (const stream of [child.stdout, child.stderr])
      stream?.on("data", keep(stream));

    const ended = new Promise<void>((resolve) => {
      let failed: Error | undefined;
      const finish = async (code: number | null, signal?: string | null) => {
        if (record.endedAt !== undefined) return;
        clearTimeout(limit);
        clearTimeout(hard);
        await writes;
        if (failed !== undefined)
          await appendFile(this.#log(id), `${failed.message}\n`).catch(
            () => {},
          );
        else if (how === undefined && record.code !== 0 && room.ranOut())
          await appendFile(this.#log(id), `${RAN_OUT}\n`).catch(() => {});
        record.endedAt = Date.now();
        record.how = how ?? "exited";
        record.code = code ?? (signal === "SIGKILL" ? 137 : 143);
        if (failed !== undefined) record.code = 127;
        if (this.isAwaited(id)) record.awaited = true;
        this.#running.delete(id);
        try {
          this.#save(record);
        } catch (error) {
          // Whoever waits for its end hears of it all the same.
          this.log.warn(`could not write down how command ${id} ended`, {
            error,
          });
        }
        resolve();
        this.onEnd(record);
      };
      const finished = (code: number | null, signal?: string | null) =>
        inBackground(
          finish(code, signal),
          this.log,
          `see to the end of command ${id}`,
        );
      child.on("error", (error) => {
        failed = error;
        finished(127);
      });
      // What it left behind ends with it, the watcher too; then its output closes.
      child.on("exit", () => kill("SIGKILL"));
      child.on("close", (code, signal) => finished(code, signal));
    });
    this.#running.set(id, { record, end, ended });
    return record;
  }

  isRunning(id: number): boolean {
    return this.#running.has(id);
  }

  async stop(
    id: number,
    how: NonNullable<CommandRecord["how"]> = "stopped",
  ): Promise<void> {
    const running = this.#running.get(id);
    running?.end(how);
    await running?.ended;
  }

  /**
   * The output since the last read, or its last `lines` lines. `skipped` says that some in between is not shown.
   */
  async read(
    id: number,
    lines?: number,
  ): Promise<{ text: string; skipped: boolean }> {
    const from = this.#dropped.get(id) ?? 0;
    const files = [this.#older(id), this.#log(id)].filter(existsSync);
    const sizes = files.map((path) => statSync(path).size);
    const to = from + sizes.reduce((sum, size) => sum + size, 0);
    const last = lines === undefined ? (this.#read.get(id) ?? 0) : 0;
    const start = Math.max(last, from, to - MOST_READ);
    let text = "";
    let at = from;
    for (const [index, path] of files.entries()) {
      const size = sizes[index] ?? 0;
      const begin = Math.max(0, start - at);
      if (begin < size) {
        const file = await open(path, "r");
        try {
          const { buffer, bytesRead } = await file.read(
            Buffer.alloc(size - begin),
            0,
            size - begin,
            begin,
          );
          text += buffer.toString("utf8", 0, bytesRead);
        } finally {
          await file.close();
        }
      }
      at += size;
    }
    this.#read.set(id, to);
    let skipped = start > last;
    if (lines !== undefined) {
      const all = text.replace(/\n$/, "").split("\n");
      skipped = skipped || all.length > lines;
      text = all.slice(-lines).join("\n");
    }
    return { text, skipped };
  }

  /** Ends them all: Core is stopping. */
  async close(): Promise<void> {
    this.onEnd = () => {};
    await Promise.all(
      [...this.#running.keys()].map((id) => this.stop(id, "core")),
    );
  }

  #log(id: number): string {
    return join(this.#folder, `${id}.log`);
  }

  #older(id: number): string {
    return join(this.#folder, `${id}.older.log`);
  }

  #save(record: CommandRecord): void {
    writeFileSync(
      join(this.#folder, `${record.id}.json`),
      JSON.stringify(record),
      { mode: 0o600 },
    );
  }

  #forget(id: number): void {
    for (const path of [
      this.#log(id),
      this.#older(id),
      join(this.#folder, `${id}.json`),
    ])
      rmSync(path, { force: true });
  }
}
