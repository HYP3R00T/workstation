// The switch of an update, or of going back: Core stops, its data is backed up, `current` points at the other version, and
// Core starts from it. When that version is not healthy, all goes back to how it was (the steps 4 to 7 in update.ts).
import { existsSync, readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import {
  type App,
  nameOf,
  packageIn,
  versionAt,
} from "../../base/storage/app.ts";
import {
  type DataFolder,
  dataUserHome,
  type Home,
} from "../../base/storage/home.ts";
import { isApp, point, startApp } from "./app.ts";
import { makeBackup } from "./backup.ts";
import {
  installedDesktop,
  matchDesktop,
  prepareDesktop,
  pruneDesktop,
  type Report,
} from "./desktop.ts";
import { allLeft, keepLeft, type Left, leftOf } from "./left.ts";
import { finishRestore, prepareRestore, type Restored } from "./restore.ts";
import {
  dataFolderOf,
  isInUse,
  type Outcome,
  type Running,
  runningCore,
  stopCore,
  tail,
} from "./swap.ts";

/** How many backups made for updates stay. */
const BACKUPS = 3;

/**
 * Removes every version but the one that runs and the one `workstation back` returns to, with what tries that failed or
 * were cut off left, and the desktop apps in the same way. One that a program still runs from goes at a later update.
 */
function prune(home: Home, app: App): void {
  const keep = [versionAt(app, "current"), versionAt(app, "previous")];
  // What the notes of the last switch name is one of the two. Were it not, it still is a way back.
  const left = allLeft(leftOf(app))
    .map(({ commit }) => commit)
    .filter((commit) => !keep.some((version) => version?.commit === commit));
  for (const name of readdirSync(app.versions)) {
    const folder = join(app.versions, name);
    const commit = packageIn(folder)?.commit;
    if (keep.some((version) => version?.folder === folder)) continue;
    if (commit !== undefined && left.includes(commit)) continue;
    if (!isInUse(folder)) rmSync(folder, { recursive: true, force: true });
  }
  pruneDesktop(home);
}

type Move = {
  home: Home;
  app: App;
  /** The Core that runs, when it is the app's. */
  core: Running | undefined;
  from: string | undefined;
  to: string;
  /** Going back starts Core also when none ran, and does not wait for a backup that cannot be made. */
  back: boolean;
  /** Going back with the data from before too: that backup. */
  data?: string | undefined;
};

type Moved = { problem?: string; said: string };
type Prepared = Awaited<ReturnType<typeof prepareRestore>>;

/** Points the app at another version, with a backup to go back to, and has Core run from it. */
class Switch {
  readonly #work: Move;
  /** The folder of the version before the one that is left. */
  readonly #before: string | undefined;
  /** What was noted at the last switch. */
  readonly #former: Left | undefined;
  readonly #data: DataFolder;
  readonly #env: NodeJS.ProcessEnv;
  /** The data to go back to, checked and unpacked. */
  #then: Prepared | undefined;
  #backup: string | undefined;
  /** What is noted of the version that is left, so that its data can come back with it. */
  #left: Left | undefined;
  #restored: Restored | undefined;

  constructor(work: Move, data: DataFolder) {
    this.#work = work;
    this.#data = data;
    this.#before = versionAt(work.app, "previous")?.folder;
    this.#former = leftOf(work.app);
    this.#env = work.core?.env ?? process.env;
  }

  async run(): Promise<Moved> {
    const { home, core, back } = this.#work;
    // Checked and unpacked before anything stops.
    if (this.#work.data !== undefined)
      try {
        this.#then = await prepareRestore(this.#work.data, home, this.#data);
      } catch (error) {
        return {
          problem: `The backup from then cannot be used: ${tail(error)}`,
          said: "Nothing changed.",
        };
      }
    if (core !== undefined) await stopCore(core);
    const problem = (await this.#backUp()) ?? (await this.#point());
    if (problem !== undefined) return this.#stay(problem);
    if (core === undefined && !back) {
      await this.#settled();
      return { said: "" };
    }
    const unhealthy = await startApp(home, this.#env, core);
    if (unhealthy !== undefined) return this.#undo(unhealthy);
    await this.#settled();
    return {
      said: [
        this.#restored &&
          `What was written since is in ${this.#restored.before}.`,
        this.#backup && `Backup: ${this.#backup}.`,
      ]
        .filter(Boolean)
        .join(" "),
    };
  }

  /** Makes the backup to go back to. Says what stands in the way of the switch. */
  async #backUp(): Promise<string | undefined> {
    const { home, from, back } = this.#work;
    try {
      await finishRestore(home);
    } catch (error) {
      return `A restore that was cut off could not be finished: ${tail(error)}`;
    }
    try {
      // The first time there may be nothing yet.
      if (existsSync(this.#data.root))
        this.#backup = await makeBackup({
          ...{ home, data: this.#data, into: join(home.root, "backups") },
          ...{ kind: "update", keep: BACKUPS },
          spare: allLeft(this.#former).map((one) => one.backup),
        });
    } catch (error) {
      if (!back) return `The backup failed: ${tail(error)}`;
    }
    const commit = from === undefined ? undefined : packageIn(from)?.commit;
    if (!back && this.#backup !== undefined && commit !== undefined)
      this.#left = {
        commit,
        backup: this.#backup,
        desktop: installedDesktop(home)?.version,
      };
    return undefined;
  }

  /** Points at the new version. Says why it could not, with all as it was. */
  async #point(): Promise<string | undefined> {
    const { app, from, to, back } = this.#work;
    const former = this.#former;
    const left = this.#left;
    try {
      // The data before the version: cut off in between, going back with the data is still what comes next.
      this.#restored = await this.#then?.swap();
      if (left !== undefined)
        await keepLeft(app, {
          ...left,
          former: former && { ...former, former: undefined },
        });
      await point(app, to, from, back);
      return undefined;
    } catch (error) {
      if (from !== undefined)
        await point(app, from, this.#before, true).catch(() => {});
      if (left !== undefined) await keepLeft(app, former).catch(() => {});
      await this.#restored?.revert();
      return `The switch failed: ${tail(error)}`;
    }
  }

  /** Before the new version was started: what ran goes on. */
  async #stay(problem: string): Promise<Moved> {
    const { home, core } = this.#work;
    await this.#then?.drop();
    const again = core && (await startApp(home, this.#env, core));
    return {
      problem,
      said: again === undefined ? "Nothing changed." : `Core: ${again}`,
    };
  }

  /** The new version runs, so nothing goes back to the one before that any more. */
  async #settled(): Promise<void> {
    const former = this.#former;
    // Without it there is one more to choose from, which does no harm.
    const now =
      this.#left ?? (former?.former && { ...former, former: undefined });
    if (now !== undefined) await keepLeft(this.#work.app, now).catch(() => {});
  }

  /** The new version is not healthy: back to the one from before, with the data it had. */
  async #undo(problem: string): Promise<Moved> {
    const { home, app, core, from } = this.#work;
    const bad = runningCore(home);
    if (bad !== undefined) await stopCore(bad);
    if (from === undefined) return { problem, said: "" };
    const written = await this.#putBack();
    await point(app, from, this.#before, true);
    if (this.#left !== undefined) await keepLeft(app, this.#former);
    await this.#restored?.revert();
    if (core === undefined)
      return { problem, said: `Nothing changed.${written}` };
    const again = await startApp(home, this.#env, bad ?? core);
    return {
      problem,
      said: `${again === undefined ? "The version from before runs again." : `The version from before is not healthy either: ${again}`}${written}`,
    };
  }

  /**
   * Puts the backup in place and says where what was written since is. The older data first, the newer last: cut off in
   * between, the newer version has the older data, never the other way.
   */
  async #putBack(): Promise<string> {
    if (this.#restored !== undefined || this.#backup === undefined) return "";
    try {
      const ready = await prepareRestore(
        this.#backup,
        this.#work.home,
        this.#data,
      );
      return ` What it had written is in ${(await ready.swap()).before}.`;
    } catch (error) {
      return ` The backup ${this.#backup} could not be put back: ${tail(error)}`;
    }
  }
}

async function move(work: Move): Promise<Moved> {
  const { home, core } = work;
  if (core === undefined) await finishRestore(home);
  const data = await dataFolderOf(home, core, dataUserHome(home));
  return new Switch(work, data).run();
}

type Settling = Partial<Pick<Move, "back" | "data">> & {
  report?: Report;
};

/** Moves the app to a version that is there, and says how it went. */
export async function settle(
  home: Home,
  app: App,
  to: string,
  { back = false, data, report = () => {} }: Settling = {},
): Promise<Outcome> {
  const from = versionAt(app, "current");
  const about = packageIn(to);
  const next = about?.commit ?? "";
  const name = about === undefined ? "" : nameOf(about);
  const steps = { ...(from && { from: from.commit }), to: next };
  const core = runningCore(home);
  const what = `${back ? "Back to" : "Updated to"} ${name}`;
  const known = allLeft(leftOf(app));
  if (core !== undefined && !isApp(core, home)) {
    // It would go on with the data, so that has to stay as it is.
    if (data !== undefined)
      return {
        ...{ ok: false, step: "start", ...steps },
        detail: `Workstation runs from ${core.cwd}. Stop it there first.`,
      };
    await point(app, to, from?.folder, back);
    return {
      ...{ ok: true, step: "done", ...steps },
      detail: `${what}. Workstation still runs from ${core.cwd}: stop it there, then: workstation start`,
    };
  }
  const missing = back
    ? undefined
    : await prepareDesktop(home, about?.desktop, report);
  const { problem, said } = await move({
    ...{ home, app, core, from: from?.folder, to, back, data },
  });
  if (problem !== undefined) {
    // One that was built here stays until an update works: trying it again needs no new build.
    if (about?.release === true) prune(home, app);
    return {
      ...{ ok: false, step: "health", reverted: true, ...steps },
      detail: `${name} does not run here. ${problem} ${said}${
        back && data === undefined
          ? " If your data is too new for it, take the data from then too: workstation back --data"
          : ""
      }`,
    };
  }
  const desktop =
    missing ??
    (await matchDesktop(
      home,
      report,
      known.find(({ commit }) => commit === next)?.desktop,
    ));
  prune(home, app);
  const start =
    core === undefined && !back ? " Start it: workstation start" : "";
  return {
    ...{ ok: true, step: "done", ...steps },
    detail: [`${what}.${start}`, said, desktop].filter(Boolean).join(" "),
  };
}
