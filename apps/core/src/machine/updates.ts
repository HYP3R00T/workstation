// Updates as Core sees them: whether there is a newer release, or, before there are any, newer finished work in the app's
// source, and starting an update. The work itself is cli/update.ts, apart from Core.
import { spawn } from "node:child_process";
import { openSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type {
  TrialWayBack,
  UpdateCheck,
  UpdateOutcome,
} from "@workstation/protocol";
import { lastLine } from "../lifecycle/backup.ts";
import { trialOf } from "../lifecycle/left.ts";
import { lockHeld, oneAtATime } from "../lifecycle/lock.ts";
import {
  CHANNEL,
  type Channel,
  channelOf,
  isFromSource,
  noNewer,
  offered,
} from "../lifecycle/releases.ts";
import { sourceNotes, sourceVersion } from "../lifecycle/source-version.ts";
import type { Outcome } from "../lifecycle/swap.ts";
import {
  asideText,
  heldByTrial,
  keepTrial,
  wayBack,
} from "../lifecycle/trial.ts";
import type { PreferencesStore } from "../preferences/store.ts";
import { RequestError } from "../shared/errors.ts";
import {
  APP,
  type AppAbout,
  CODE,
  packageIn,
  readJson,
} from "../storage/app.ts";
import type { Home } from "../storage/home.ts";
import { type Finished, finished, noUpdate } from "../worktrees/finished.ts";

const NO_APP =
  "This Workstation runs from a folder of code, which does not update itself.";

/** How often Core looks on its own: the status bar shows when there is an update. */
const CHECK_EVERY_MS = 60 * 60 * 1000;

const lockOf = (home: Home) => join(home.core, "update.lock");
const updateRuns = (home: Home): boolean => lockHeld(lockOf(home));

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

/** What the app could move to: `want`, or the newest. */
export async function nextVersion(want?: string): Promise<Finished> {
  const about = APP && readJson<AppAbout>(APP.about);
  const now = packageIn(CODE)?.commit;
  if (about === undefined || now === undefined)
    throw new RequestError(409, NO_APP);
  const held = APP && heldByTrial(APP);
  if (held !== undefined) throw new RequestError(409, held);
  return finished(about.source, want ?? about.branch, now);
}

/** Runs a program that moves the app, apart from Core, which it restarts; its output goes to the logs. */
async function apart(home: Home, program: string, args: string[]) {
  if (updateRuns(home)) throw new RequestError(409, "An update is running.");
  await mkdir(home.logs, { recursive: true });
  const log = openSync(join(home.logs, "update.log"), "a", 0o600);
  spawn(program, args, {
    ...{ cwd: CODE, detached: true, stdio: ["ignore", log, log] },
    env: { ...process.env, WORKSTATION_HOME: home.root },
  }).unref();
}

/** `work` is the ledger's row of the agent that asked, which is told how it went. */
export async function startUpdate(
  home: Home,
  commit?: string,
  work?: string,
  /** A published version, in place of a commit. */
  release?: string,
): Promise<void> {
  if (APP === undefined) throw new RequestError(409, NO_APP);
  const held = heldByTrial(APP);
  if (held !== undefined) throw new RequestError(409, held);
  await apart(home, process.execPath, [
    fileURLToPath(new URL("../cli/update.ts", import.meta.url)),
    ...(commit === undefined ? [] : [commit]),
    ...["--home", home.root],
    ...(release === undefined ? [] : ["--release", release]),
    ...(work === undefined ? [] : ["--work", work]),
  ]);
}

/** As the command does: the version from before runs it. */
async function leaveTrial(home: Home): Promise<void> {
  if (APP === undefined || trialOf(APP) === undefined)
    throw new RequestError(409, "No trial is running.");
  await apart(home, join(APP.previous, "bin/workstation"), [
    ...["back", "--yes", "--json"],
  ]);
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
      void this.check();
    });
  }

  async check(): Promise<UpdateCheck> {
    const at = Date.now();
    try {
      const released = await this.#released(at);
      if (released !== undefined) {
        this.#last = released;
        return this.state();
      }
      const next = await nextVersion();
      const about = await this.#built(next);
      const { commit, branch, subjects, lacks } = next;
      const now = packageIn(CODE);
      // From a release back to the source: the same commit, built here (lifecycle/update.ts).
      const newer =
        next.newer || (now?.release === true && now.commit === commit);
      this.#last = !newer
        ? {
            ...{ at, status: "current", upstream: branch },
            ...(lacks > 0 && { message: noUpdate(next) }),
          }
        : {
            ...{ at, status: "behind", upstream: branch },
            latest: commit.slice(0, 7),
            ahead: subjects.length,
            ...about,
          };
    } catch (error) {
      this.#last = {
        ...{ at, status: "unknown" },
        message: error instanceof Error ? error.message : String(error),
      };
    }
    return this.state();
  }

  /** What a newer version from the source is called, and what is new in it. */
  async #built({
    commit,
    newer,
  }: Finished): Promise<Pick<UpdateCheck, "version" | "notes">> {
    const source = APP && readJson<AppAbout>(APP.about)?.source;
    const now = packageIn(CODE)?.commit;
    if (!newer || source === undefined || now === undefined) return {};
    const [version, notes] = await Promise.all([
      sourceVersion(source, commit),
      sourceNotes(source, now, commit),
    ]);
    return {
      ...(version !== undefined && { version }),
      ...(notes !== undefined && { notes }),
    };
  }

  /** What the releases say; undefined while the owner's channel has none, and the app's source is asked. */
  async #released(at: number): Promise<UpdateCheck | undefined> {
    const now = packageIn(CODE);
    if (APP === undefined || now === undefined) return undefined;
    const held = heldByTrial(APP);
    if (held !== undefined) throw new RequestError(409, held);
    const offer = await offered(channelOf(this.#home), now);
    if (offer === undefined)
      return readJson<AppAbout>(APP.about) === undefined
        ? { at, status: "current", message: "There is no release yet." }
        : undefined;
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
    const trial = APP && trialOf(APP);
    const { subject = "" } = packageIn(CODE) ?? {};
    return {
      ...(this.#last ?? {
        ...{ at: 0, status: "unknown" as const },
        message: "Not checked yet.",
      }),
      running: updateRuns(this.#home),
      ...(isFromSource(this.#home) && { fromSource: true }),
      ...(last === undefined ? {} : { last }),
      ...(trial && {
        trial: {
          ...{ commit: trial.commit.slice(0, 7), subject },
          startedAt: trial.startedAt,
        },
      }),
    };
  }

  /** Update now: the owner's click. */
  async run(): Promise<UpdateCheck> {
    const { release, latest } = this.#last ?? {};
    // The one they were shown, also when another came since.
    await startUpdate(
      this.#home,
      undefined,
      undefined,
      release === undefined ? undefined : latest,
    );
    return { ...(await this.state()), running: true };
  }

  /** What going back from the trial would do. */
  async wayBack(): Promise<TrialWayBack> {
    const way = APP && (await wayBack(this.#home));
    if (way === undefined) throw new RequestError(409, "No trial is running.");
    return { to: way.to.slice(0, 7), text: asideText(way) };
  }

  /** Keep, on the trial's notice. */
  async keep(): Promise<UpdateCheck> {
    // One that runs from a folder of code, as a whole copy does, has no trial of its own to end.
    if (APP === undefined) throw new RequestError(409, "No trial is running.");
    const outcome = await oneAtATime<Outcome>(
      lockOf(this.#home),
      { ok: false, step: "start", detail: "An update is running." },
      () => keepTrial(this.#home),
    );
    if (!outcome.ok) throw new RequestError(409, outcome.detail);
    return this.check();
  }

  /** Go back, there. */
  async back(): Promise<UpdateCheck> {
    await leaveTrial(this.#home);
    return { ...(await this.state()), running: true };
  }
}
