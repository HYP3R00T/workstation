// Updates as Core sees them: whether the live copy's source has newer finished work, and starting an update. The work
// itself is cli/update.ts, apart from Core.
import { spawn } from "node:child_process";
import { existsSync, openSync, readFileSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import type { UpdateCheck, UpdateOutcome } from "@workstation/protocol";
import { lastLine } from "../lifecycle/backup.ts";
import { alive } from "../lifecycle/swap.ts";
import { RequestError } from "../shared/errors.ts";
import type { Home } from "../storage/home.ts";
import {
  CODE,
  LIVE,
  type LiveAbout,
  readJson,
  versionIn,
} from "../storage/live.ts";
import { type Finished, finished } from "../worktrees/finished.ts";

const NOT_LIVE =
  "This Workstation runs from a folder of code, which does not update itself.";

/** How often Core looks on its own: the status bar shows when there is an update. */
const CHECK_EVERY_MS = 60 * 60 * 1000;

const updateRuns = (home: Home): boolean => {
  const lock = join(home.core, "update.lock");
  try {
    return existsSync(lock) && alive(Number(readFileSync(lock, "utf8")));
  } catch {
    return false;
  }
};

export const lastUpdate = async (
  home: Home,
): Promise<UpdateOutcome | undefined> => {
  const last = await lastLine<{ endedAt: string; ok: boolean; detail: string }>(
    join(home.core, "updates.jsonl"),
  );
  return last && { at: last.endedAt, ok: last.ok, detail: last.detail };
};

/** What the live copy could move to: `want`, or the newest. */
export async function nextVersion(want?: string): Promise<Finished> {
  const about = LIVE && readJson<LiveAbout>(LIVE.about);
  const now = versionIn(CODE)?.commit;
  if (about === undefined || now === undefined)
    throw new RequestError(409, NOT_LIVE);
  return finished(about.source, want ?? about.branch, now);
}

/** Starts the update apart from Core, which it restarts; its output goes to the logs. */
export async function startUpdate(home: Home, commit?: string): Promise<void> {
  if (LIVE === undefined) throw new RequestError(409, NOT_LIVE);
  if (updateRuns(home)) throw new RequestError(409, "An update is running.");
  await mkdir(home.logs, { recursive: true });
  const log = openSync(join(home.logs, "update.log"), "a", 0o600);
  spawn(
    process.execPath,
    [
      join(CODE, "apps", "core", "src", "cli", "update.ts"),
      ...(commit === undefined ? [] : [commit]),
      ...["--home", home.root],
    ],
    { cwd: CODE, detached: true, stdio: ["ignore", log, log] },
  ).unref();
}

export class Updates {
  readonly #home: Home;
  #last: UpdateCheck | undefined;
  #timer: NodeJS.Timeout | undefined;

  constructor(home: Home) {
    this.#home = home;
  }

  /** Looks now and then every hour, quietly. */
  start(): void {
    void this.check();
    this.#timer = setInterval(() => void this.check(), CHECK_EVERY_MS);
    this.#timer.unref();
  }

  close(): void {
    clearInterval(this.#timer);
  }

  async check(): Promise<UpdateCheck> {
    const at = Date.now();
    try {
      const { commit, branch, subjects } = await nextVersion();
      this.#last =
        subjects.length === 0
          ? { at, status: "current", upstream: branch }
          : {
              ...{ at, status: "behind", upstream: branch },
              latest: commit.slice(0, 7),
              ahead: subjects.length,
            };
    } catch (error) {
      this.#last = {
        ...{ at, status: "unknown" },
        message: error instanceof Error ? error.message : String(error),
      };
    }
    return this.state();
  }

  /** The last look with what is happening now. */
  async state(): Promise<UpdateCheck> {
    const last = await lastUpdate(this.#home);
    return {
      ...(this.#last ?? {
        ...{ at: 0, status: "unknown" as const },
        message: "Not checked yet.",
      }),
      running: updateRuns(this.#home),
      ...(last === undefined ? {} : { last }),
    };
  }

  /** Update now: the owner's click. */
  async run(): Promise<UpdateCheck> {
    await startUpdate(this.#home);
    return { ...(await this.state()), running: true };
  }
}
