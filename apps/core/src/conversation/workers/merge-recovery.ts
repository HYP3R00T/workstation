// Reports what became of the merges `admin_dev` started, and of the updates agents asked for. Both outlive the Core that
// started them (an update restarts it), so their programs write journals, and Core reads those every few seconds: each
// outcome, or a program that died without one, is told to the conversation that asked, once, and settles its row in the
// work ledger. A merge that an update follows is one piece of work, told when the update has ended.
import { readFile } from "node:fs/promises";
import type { WorkItem } from "@workstation/protocol";
import type { Logger } from "../../base/logging/logger.ts";
import { finished } from "./work.ts";

/** How often it looks; tests look more often. */
const scanMs = () => Number(process.env.WORKSTATION_LOOK_MS ?? 5000);

type MergeLedger = {
  work: () => readonly WorkItem[];
  /** Core is stopping: the next one reports what is left. */
  stopping: () => boolean;
  /** Whether the conversation that asked for a merge is still there. */
  exists: (conversationId: number) => boolean;
  /** Tells a conversation; a repeat of `requestId` is not told again. */
  tell: (
    id: number,
    requestId: string,
    text: string,
    /** What the owner runs is another version now. */
    updated: boolean,
  ) => Promise<void>;
  /** Changes one row with what `update` returns for it. */
  update: (
    id: string,
    update: (row: WorkItem) => WorkItem | undefined,
  ) => Promise<void>;
};

type What = "merge" | "update";
type Outcome = { work: string; ok: boolean; step: string; detail: string };
type Journal = {
  started: Map<string, number[]>;
  outcomes: Map<string, Outcome>;
  /** Merges that went well and that an update follows, with what they said. */
  merged: Map<string, string>;
};

/** A journal's whole lines: one still being written, or a broken one, proves nothing. */
function parseJournal(contents: string): Journal {
  const journal: Journal = {
    started: new Map(),
    outcomes: new Map(),
    merged: new Map(),
  };
  for (const line of contents.split("\n").slice(0, -1)) {
    let item: Record<string, unknown> | null;
    try {
      item = JSON.parse(line);
    } catch {
      continue;
    }
    const work = item?.work;
    if (item === null || typeof work !== "string") continue;
    const { event, pid, ok, step, detail, next } = item;
    if (event === "started" && Number.isSafeInteger(pid) && Number(pid) > 0)
      journal.started.set(work, [
        ...(journal.started.get(work) ?? []),
        Number(pid),
      ]);
    else if (next === "update" && typeof detail === "string")
      journal.merged.set(work, detail);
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
  readonly #paths: Record<What, string>;
  readonly #ledger: MergeLedger;
  readonly #log: Logger;
  /** Merges already reported, as `<how>:<work>`. */
  readonly #told = new Set<string>();
  #timer: ReturnType<typeof setInterval> | undefined;
  #scan: Promise<void> | undefined;

  constructor(paths: Record<What, string>, ledger: MergeLedger, log: Logger) {
    this.#paths = paths;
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
    this.#timer = setInterval(scan, scanMs()).unref();
  }

  /** Stops looking, once a report being made is done. */
  async stop(): Promise<void> {
    clearInterval(this.#timer);
    await this.#scan;
  }

  async #read(what: What): Promise<Journal> {
    try {
      return parseJournal(await readFile(this.#paths[what], "utf8"));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT")
        return parseJournal("");
      throw error;
    }
  }

  async #run(): Promise<void> {
    const merges = await this.#read("merge");
    const updates = await this.#read("update");
    for (const [what, { outcomes }] of [
      ["merge", merges],
      ["update", updates],
    ] as const)
      for (const { work, ok, step, detail } of outcomes.values()) {
        const before = what === "update" ? merges.merged.get(work) : undefined;
        const result = [before, `${step}: ${detail}`]
          .filter(Boolean)
          .join("\n")
          .slice(0, 2000);
        await this.#report(
          work,
          "outcome",
          `Managed ${what} ${ok ? "succeeded" : "failed"} [work:${work}]: ${result}`,
          {
            state: ok ? "done" : "failed",
            outcome: ok ? "good" : "failed",
            result,
          },
          ok && what === "update",
        );
      }
    const told = (work: string) =>
      merges.outcomes.has(work) || updates.outcomes.has(work);
    for (const work of new Set([
      ...merges.started.keys(),
      ...updates.started.keys(),
    ])) {
      if (told(work) || this.#told.has(`interrupted:${work}`)) continue;
      const pids = [merges, updates].flatMap(
        ({ started }) => started.get(work) ?? [],
      );
      if (pids.some(alive)) continue;
      // The program may have written its outcome after the first read, and only then ended.
      const now = [await this.#read("merge"), await this.#read("update")];
      if (now.some(({ outcomes }) => outcomes.has(work))) continue;
      const before = now[0]?.merged.get(work);
      const what: What =
        before !== undefined || updates.started.has(work) ? "update" : "merge";
      const text = `Managed ${what} outcome unknown [work:${work}]: the ${what} process exited without recording an outcome. Do not assume success or failure; inspect the checkout, Core health, and ${what} log before taking further action.${before === undefined ? "" : ` Before it: ${before}`}`;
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
    updated = false,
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
        await this.#ledger.tell(asked, `merge-${how}:${work}`, text, updated);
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
