// Preferences › About: which Workstation this is (its version and the commit of its checkout), whether the checkout's
// branch has newer commits on its remote, and the open-source packages it is built from with their licences. Checking
// changes nothing; Update now runs cli/update.ts apart from Core, which moves the checkout forward safely.
import { execFile, spawn } from "node:child_process";
import { existsSync, openSync, readFileSync } from "node:fs";
import { mkdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type {
  AboutInfo,
  Licence,
  UpdateCheck,
  UpdateOutcome,
} from "@workstation/protocol";
import { durableVersion } from "../engine/durable-info.ts";
import { fenced } from "../fence/fence.ts";

/** The repository's root folder: Core runs from its checkout. */
const ROOT = fileURLToPath(new URL("../../../../", import.meta.url));

function run(
  program: string,
  args: readonly string[],
  timeout: number,
  maxBuffer = 1024 * 1024,
): Promise<string | undefined> {
  return new Promise((resolve) => {
    execFile(
      ...fenced(program, args),
      { cwd: ROOT, timeout, encoding: "utf8", maxBuffer, windowsHide: true },
      (error, stdout) => resolve(error === null ? stdout.trim() : undefined),
    );
  });
}

function version(): string {
  try {
    const json = JSON.parse(
      readFileSync(new URL("../../package.json", import.meta.url), "utf8"),
    ) as { version?: string };
    return json.version ?? "0.0.0";
  } catch {
    return "0.0.0";
  }
}

export async function aboutInfo(): Promise<AboutInfo> {
  const [commit, branch] = await Promise.all([
    run("git", ["rev-parse", "--short", "HEAD"], 3000),
    run("git", ["rev-parse", "--abbrev-ref", "HEAD"], 3000),
  ]);
  return {
    version: version(),
    ...(commit === undefined ? {} : { commit }),
    ...(branch === undefined || branch === "HEAD" ? {} : { branch }),
    node: process.versions.node,
    pi: durableVersion,
  };
}

/**
 * Compares the checkout's commit with its branch's upstream on the remote, asking the remote with `git ls-remote`: no
 * fetch, so nothing in the checkout changes.
 */
async function checkForUpdates(): Promise<UpdateCheck> {
  const at = Date.now();
  const upstream = await run(
    "git",
    ["rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{u}"],
    3000,
  );
  if (upstream === undefined)
    return {
      at,
      status: "unknown",
      message: "This branch follows no remote branch.",
    };
  const slash = upstream.indexOf("/");
  const remote = upstream.slice(0, slash);
  const branch = upstream.slice(slash + 1);
  const [local, listed] = await Promise.all([
    run("git", ["rev-parse", "HEAD"], 3000),
    run("git", ["ls-remote", remote, `refs/heads/${branch}`], 15_000),
  ]);
  const latest = listed?.split(/\s+/)[0];
  if (local === undefined || latest === undefined || latest === "")
    return { at, status: "unknown", message: `Could not reach ${remote}.` };
  if (latest === local) return { at, status: "current", upstream };
  // A remote commit this checkout already has is behind it, not ahead: nothing to pull.
  const known = await run(
    "git",
    ["merge-base", "--is-ancestor", latest, "HEAD"],
    3000,
  );
  if (known !== undefined) return { at, status: "current", upstream };
  return { at, status: "behind", upstream, latest: latest.slice(0, 7) };
}

/** How often Core asks the remote on its own: the status bar shows when there is an update. */
const CHECK_EVERY_MS = 6 * 60 * 60 * 1000;

/** The last check, an update running, and the last update's outcome; for the status bar and About. */
export class Updates {
  readonly #core: string;
  #last: UpdateCheck | undefined;
  #timer: NodeJS.Timeout | undefined;

  /** `core` is the machine folder's `core/`, where the update script keeps its lock and outcomes. */
  constructor(core: string) {
    this.#core = core;
  }

  /** Checks now and then every few hours, quietly. */
  start(): void {
    void this.check();
    this.#timer = setInterval(() => void this.check(), CHECK_EVERY_MS);
    this.#timer.unref();
  }

  close(): void {
    if (this.#timer !== undefined) clearInterval(this.#timer);
  }

  async check(): Promise<UpdateCheck> {
    this.#last = await checkForUpdates();
    return this.state();
  }

  /** The last check with what is happening now. */
  async state(): Promise<UpdateCheck> {
    const base = this.#last ?? {
      at: 0,
      status: "unknown" as const,
      message: "Not checked yet.",
    };
    const last = await lastOutcome(join(this.#core, "updates.jsonl"));
    return {
      ...base,
      running: running(join(this.#core, "update.lock")),
      ...(last === undefined ? {} : { last }),
    };
  }

  /** Starts cli/update.ts apart from Core, which it restarts; its output goes to the logs. */
  async run(home: string, logs: string): Promise<UpdateCheck> {
    if (!running(join(this.#core, "update.lock"))) {
      await mkdir(logs, { recursive: true });
      const log = openSync(join(logs, "update.log"), "a", 0o600);
      spawn(
        process.execPath,
        [join(ROOT, "apps", "core", "src", "cli", "update.ts"), "--home", home],
        { cwd: ROOT, detached: true, stdio: ["ignore", log, log] },
      ).unref();
    }
    return { ...(await this.state()), running: true };
  }
}

function running(lock: string): boolean {
  if (!existsSync(lock)) return false;
  try {
    process.kill(Number(readFileSync(lock, "utf8")), 0);
    return true;
  } catch {
    return false;
  }
}

async function lastOutcome(path: string): Promise<UpdateOutcome | undefined> {
  const line = (await readFile(path, "utf8").catch(() => ""))
    .trim()
    .split("\n")
    .at(-1);
  if (line === undefined || line === "") return undefined;
  try {
    const item = JSON.parse(line) as {
      endedAt: string;
      ok: boolean;
      detail: string;
    };
    return { at: item.endedAt, ok: item.ok, detail: item.detail };
  } catch {
    return undefined;
  }
}

let licences: Promise<Licence[]> | undefined;

/** Every package installed for production, with its licence, from pnpm; read once. */
export function listLicences(): Promise<Licence[]> {
  licences ??= (async () => {
    const out = await run(
      "pnpm",
      ["-r", "licenses", "list", "--prod", "--json"],
      60_000,
      64 * 1024 * 1024,
    );
    if (out === undefined) {
      licences = undefined;
      return [];
    }
    const parsed = JSON.parse(out) as Record<
      string,
      {
        name: string;
        versions: string[];
        license?: string;
        author?: string;
        homepage?: string;
      }[]
    >;
    const list: Licence[] = [];
    for (const [licence, packages] of Object.entries(parsed))
      for (const item of packages)
        if (!item.name.startsWith("@workstation/"))
          list.push({
            name: item.name,
            versions: item.versions,
            licence: item.license ?? licence,
            ...(item.author === undefined ? {} : { author: item.author }),
            ...(item.homepage === undefined ? {} : { homepage: item.homepage }),
          });
    return list.sort((a, b) => a.name.localeCompare(b.name));
  })();
  return licences;
}
