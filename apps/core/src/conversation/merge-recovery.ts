// Reports what became of the merges `admin_merge` started. A merge outlives the Core that started it (it restarts
// Core), so its script writes a journal, and Core reads it every few seconds: each outcome, or a script that died
// without one, is told to the conversation that asked, once, and settles its row in the work ledger.
import { readFile } from "node:fs/promises";
import type { WorkItem } from "@workstation/protocol";
import type { Logger } from "../logging/logger.ts";
import { finished } from "./work.ts";

const SCAN_MS = 5000;

export type MergeLedger = {
  work: () => readonly WorkItem[];
  /** Core is stopping: the next one reports what is left. */
  stopping: () => boolean;
  /** Whether the conversation that asked for a merge is still there. */
  exists: (conversationId: number) => boolean;
  /** Tells a conversation; a repeat of `requestId` is not told again. */
  tell: (id: number, requestId: string, text: string) => Promise<void>;
  /** Changes one row with what `update` returns for it. */
  update: (
    id: string,
    update: (row: WorkItem) => WorkItem | undefined,
  ) => Promise<void>;
};

type Outcome = { work: string; ok: boolean; step: string; detail: string };
type Journal = {
  started: Map<string, number[]>;
  outcomes: Map<string, Outcome>;
};

/** The journal's whole lines: one still being written, or a broken one, proves nothing. */
export function parseJournal(contents: string): Journal {
  const journal: Journal = { started: new Map(), outcomes: new Map() };
  for (const line of contents.split("\n").slice(0, -1)) {
    let item: Record<string, unknown> | null;
    try {
      item = JSON.parse(line);
    } catch {
      continue;
    }
    const work = item?.work;
    if (item === null || typeof work !== "string") continue;
    const { event, pid, ok, step, detail } = item;
    if (event === "started" && Number.isSafeInteger(pid) && Number(pid) > 0)
      journal.started.set(work, [
        ...(journal.started.get(work) ?? []),
        Number(pid),
      ]);
    else if (
      typeof ok === "boolean" &&
      typeof step === "string" &&
      typeof detail === "string" &&
      !journal.outcomes.has(work)
    )
      journal.outcomes.set(work, { work, ok, step, detail });
  }
  return journal;
}

/** A process this user may not signal counts as alive: it might still write its outcome. */
function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code !== "ESRCH";
  }
}

export class MergeRecovery {
  readonly #path: string;
  readonly #ledger: MergeLedger;
  readonly #log: Logger;
  /** Merges already reported, as `<how>:<work>`. */
  readonly #told = new Set<string>();
  #timer: ReturnType<typeof setInterval> | undefined;
  #scan: Promise<void> | undefined;

  constructor(path: string, ledger: MergeLedger, log: Logger) {
    this.#path = path;
    this.#ledger = ledger;
    this.#log = log;
  }

  start(): void {
    const scan = () => {
      if (this.#ledger.stopping()) return;
      this.#scan ??= this.#run()
        .catch((error: unknown) =>
          this.#log.warn("merge recovery failed", { error }),
        )
        .finally(() => {
          this.#scan = undefined;
        });
    };
    scan();
    this.#timer = setInterval(scan, SCAN_MS).unref();
  }

  /** Stops looking, once a report being made is done. */
  async stop(): Promise<void> {
    clearInterval(this.#timer);
    await this.#scan;
  }

  async #read(): Promise<Journal> {
    try {
      return parseJournal(await readFile(this.#path, "utf8"));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT")
        return parseJournal("");
      throw error;
    }
  }

  async #run(): Promise<void> {
    const { started, outcomes } = await this.#read();
    for (const { work, ok, step, detail } of outcomes.values()) {
      const result = `${step}: ${detail}`.slice(0, 2000);
      await this.#report(
        work,
        "outcome",
        `Managed merge ${ok ? "succeeded" : "failed"} [work:${work}]: ${result}`,
        {
          state: ok ? "done" : "failed",
          outcome: ok ? "good" : "failed",
          result,
        },
      );
    }
    for (const [work, pids] of started) {
      if (outcomes.has(work) || this.#told.has(`interrupted:${work}`)) continue;
      // The script may have written its outcome after the first read, and only then ended.
      if (pids.some(alive) || (await this.#read()).outcomes.has(work)) continue;
      const text = `Managed merge outcome unknown [work:${work}]: the merge process exited without recording an outcome. Do not assume success or failure; inspect the checkout, Core health, and merge log before taking further action.`;
      await this.#report(work, "interrupted", text, {
        state: "blocked",
        result: text.slice(0, 2000),
      });
    }
  }

  /** Tells the conversation, then settles the row: after a crash between the two, the next scan does the second. */
  async #report(
    work: string,
    how: NonNullable<WorkItem["mergeRecovery"]>,
    text: string,
    settled: Partial<WorkItem>,
  ): Promise<void> {
    const key = `${how}:${work}`;
    if (this.#told.has(key)) return;
    // An outcome that turns up after all is still told; a merge is called interrupted once.
    const known = (row: WorkItem) =>
      how === "outcome"
        ? row.mergeRecovery === how
        : row.mergeRecovery !== undefined;
    try {
      const row = this.#ledger.work().find((item) => item.id === work);
      const asked = row?.requestedBy;
      if (row?.owner !== "athena" || asked === undefined) return;
      if (!this.#ledger.exists(asked)) return;
      if (!known(row)) {
        await this.#ledger.tell(asked, `merge-${how}:${work}`, text);
        await this.#ledger.update(work, (current) =>
          known(current)
            ? undefined
            : {
                ...current,
                mergeRecovery: how,
                ...(finished(current.state)
                  ? {}
                  : { ...settled, updatedAt: Date.now() }),
              },
        );
      }
      this.#told.add(key);
    } catch (error) {
      this.#log.warn(`merge ${work} could not be reported; will retry`, {
        error,
      });
    }
  }
}
