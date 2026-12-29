// Updates as Core sees them: whether there is a newer release, and starting an update, to that or, where the app was
// installed from its source, to a finished commit. The work itself is cli/update.ts, apart from Core.
import { type ChildProcess, spawn } from "node:child_process";
import { openSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { UpdateCheck, UpdateOutcome } from "@workstation/protocol";
import type { Logger } from "../../base/logging/logger.ts";
import type { PreferencesStore } from "../../base/preferences/store.ts";
import { RequestError } from "../../base/shared/errors.ts";
import { inBackground } from "../../base/shared/in-background.ts";
import {
  APP,
  type AppAbout,
  CODE,
  packageIn,
  readJson,
} from "../../base/storage/app.ts";
import type { Home } from "../../base/storage/home.ts";
import { type Finished, finished } from "../../computer/worktrees/finished.ts";
import { lastLine } from "../../install/lifecycle/backup.ts";
import { lockHeld } from "../../install/lifecycle/lock.ts";
import {
  CHANNEL,
  type Channel,
  channelOf,
  noNewer,
  noneYet,
  offered,
} from "../../install/lifecycle/releases.ts";

const NO_APP =
  "This Workstation runs from a folder of code, which does not update itself.";

const FROM_GITHUB =
  "The Workstation that runs came from GitHub, and gets new versions from there. Merge without `update`: GitHub makes a dev version of the merge, in some minutes, and Workstation offers it to the owner by itself.";

/** How often Core looks on its own: the status bar shows when there is an update. */
const CHECK_EVERY_MS = 60 * 60 * 1000;

const lockOf = (home: Home) => join(home.core, "update.lock");

/** The update this Core started last. It takes the lock only a moment after it starts, and it runs from the first. */
let started: ChildProcess | undefined;

const updateRuns = (home: Home): boolean =>
  lockHeld(lockOf(home)) ||
  (started?.pid !== undefined &&
    started.exitCode === null &&
    started.signalCode === null);

export const lastUpdate = async (
  home: Home,
): Promise<UpdateOutcome | undefined> => {
  const last = await lastLine<{ endedAt: string; ok: boolean; detail: string }>(
    join(home.core, "updates.jsonl"),
    // Not the note that one began.
    (line) => line.includes('"endedAt":'),
  );
  return last && { at: last.endedAt, ok: last.ok, detail: last.detail };
};

/**
 * What an agent may ask the owner to move the app to: `want`, or the newest finished work. Not once it runs a release:
 * from then on new versions come from GitHub alone.
 */
export async function nextVersion(want?: string): Promise<Finished> {
  const about = APP && readJson<AppAbout>(APP.about);
  const now = packageIn(CODE);
  if (about === undefined || now === undefined)
    throw new RequestError(409, NO_APP);
  if (now.release === true) throw new RequestError(409, FROM_GITHUB);
  return finished(about.source, want ?? about.branch, now.commit);
}

/** Starts the update apart from Core, which it restarts. `work` is the ledger's row of the agent that asked, which is told how it went. */
export async function startUpdate(
  home: Home,
  commit?: string,
  work?: string,
  /** A published version, in place of a commit. */
  release?: string,
): Promise<void> {
  if (APP === undefined) throw new RequestError(409, NO_APP);
  if (updateRuns(home)) throw new RequestError(409, "An update is running.");
  await mkdir(home.logs, { recursive: true });
  const log = openSync(join(home.logs, "update.log"), "a", 0o600);
  const args = [
    fileURLToPath(new URL("../../cli/update.ts", import.meta.url)),
    ...(commit === undefined ? [] : [commit]),
    ...["--home", home.root],
    ...(release === undefined ? [] : ["--release", release]),
    ...(work === undefined ? [] : ["--work", work]),
  ];
  started = spawn(process.execPath, args, {
    ...{ cwd: CODE, detached: true, stdio: ["ignore", log, log] },
    env: { ...process.env, WORKSTATION_HOME: home.root },
  });
  started.unref();
}

export class Updates {
  readonly #home: Home;
  #last: UpdateCheck | undefined;
  #timer: NodeJS.Timeout | undefined;

  readonly #log: Logger;

  constructor(home: Home, log: Logger) {
    this.#home = home;
    this.#log = log;
  }

  /** Looks now and then every hour, quietly. */
  start(): void {
    this.#checkSoon();
    this.#timer = setInterval(() => this.#checkSoon(), CHECK_EVERY_MS);
    this.#timer.unref();
  }

  close(): void {
    clearInterval(this.#timer);
  }

  /** Looks again when the owner chooses other versions. Until they do, the setting shows what they get. */
  follow(preferences: PreferencesStore): void {
    let channel = channelOf(this.#home);
    if (preferences.value(CHANNEL) !== channel)
      void preferences
        .patch({
          revision: preferences.get().revision,
          set: { [CHANNEL]: channel },
        })
        .catch(() => {});
    preferences.subscribe(() => {
      const next = preferences.value(CHANNEL) as Channel;
      if (next === channel) return;
      channel = next;
      this.#checkSoon();
    });
  }

  #checkSoon(): void {
    inBackground(this.check(), this.#log, "look for a new version");
  }

  async check(): Promise<UpdateCheck> {
    const at = Date.now();
    try {
      this.#last = await this.#look(at);
    } catch (error) {
      this.#last = {
        ...{ at, status: "unknown" },
        message: error instanceof Error ? error.message : String(error),
      };
    }
    return this.state();
  }

  async #look(at: number): Promise<UpdateCheck> {
    const now = packageIn(CODE);
    if (APP === undefined || now === undefined)
      throw new RequestError(409, NO_APP);
    const channel = channelOf(this.#home);
    const offer = await offered(channel, now);
    if (offer === undefined)
      return { at, status: "current", message: noneYet(channel) };
    const { version, url, at: published } = offer.release;
    return offer.newer
      ? {
          ...{ at, status: "behind", latest: version },
          notes: offer.notes,
          release: { url, at: published },
        }
      : { at, status: "current", message: noNewer(offer, now) };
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
    // The one they were shown, also when another came since.
    await startUpdate(this.#home, undefined, undefined, this.#last?.latest);
    return { ...(await this.state()), running: true };
  }
}
