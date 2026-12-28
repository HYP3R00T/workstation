// Core's own history of texts that shape its agents: plain files in a git repository in Core's own folder, out of agents'
// reach. A commit is made only when something changed. See docs/designs/answers-and-history.md.
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import {
  mkdir,
  readdir,
  readFile,
  rename,
  rm,
  writeFile,
} from "node:fs/promises";
import { dirname, join } from "node:path";
import { needSystemProgram } from "../shared/system-programs.ts";

/** How big its past may grow. Then a new one begins, and one old one is kept. */
const MOST_KB = 200 * 1024;

/** git's own name for a text, so that `git cat-file -p` finds it. Short, as every answer keeps several. */
export function textHash(text: string): string {
  const bytes = Buffer.from(text);
  return createHash("sha1")
    .update(`blob ${bytes.length}\0`)
    .update(bytes)
    .digest("hex")
    .slice(0, 16);
}

/** Runs the system's git with none of the owner's settings: only Core writes these repositories. */
function git(args: readonly string[]): Promise<string> {
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([name]) => !name.startsWith("GIT_")),
  );
  return new Promise((resolve, reject) => {
    execFile(
      needSystemProgram("git"),
      [
        ...["-c", "core.hooksPath=/dev/null", "-c", "commit.gpgSign=false"],
        ...["-c", "gc.autoDetach=false", "-c", "maintenance.autoDetach=false"],
        ...["-c", "user.name=Workstation"],
        ...["-c", "user.email=workstation@localhost"],
        ...args,
      ],
      {
        timeout: 60_000,
        maxBuffer: 8 * 1024 * 1024,
        env: {
          ...env,
          LC_ALL: "C",
          GIT_CONFIG_GLOBAL: "/dev/null",
          GIT_CONFIG_NOSYSTEM: "1",
        },
      },
      (error, stdout, stderr) =>
        error === null
          ? resolve(stdout)
          : reject(new Error(`git failed: ${stderr.trim() || error.message}`)),
    );
  });
}

/** A whole copy of a history, also while a commit is being made to it. */
export async function copyHistory(from: string, to: string): Promise<void> {
  await git(["clone", "-q", "--no-hardlinks", from, to]);
}

export class TextHistory {
  readonly #root: string;
  readonly #most: number;
  /** What the files hold, by path; read once. */
  #now: Map<string, string> | undefined;

  constructor(root: string, most = MOST_KB) {
    this.#root = root;
    this.#most = most;
  }

  async #open(): Promise<Map<string, string>> {
    if (this.#now !== undefined) return this.#now;
    const root = this.#root;
    if (existsSync(join(root, ".git"))) {
      const about = await git(["-C", root, "count-objects", "-v"]);
      const size = [...about.matchAll(/^size(?:-pack)?: (\d+)$/gm)];
      if (size.reduce((sum, [, kb]) => sum + Number(kb), 0) > this.#most) {
        await rm(`${root}-before`, { recursive: true, force: true });
        await rename(root, `${root}-before`);
      }
    }
    if (!existsSync(join(root, ".git"))) {
      await mkdir(root, { recursive: true, mode: 0o700 });
      await git(["init", "-q", root]);
    }
    const now = new Map<string, string>();
    for (const entry of await readdir(root, {
      recursive: true,
      withFileTypes: true,
    })) {
      const full = join(entry.parentPath, entry.name);
      const path = full.slice(root.length + 1);
      if (entry.isFile() && !path.startsWith(".git/"))
        now.set(path, await readFile(full, "utf8"));
    }
    this.#now = now;
    return now;
  }

  /**
   * Keeps these files as they are now. A file that is not among them goes, unless `stays` says it is only not known at
   * the moment. Returns the paths that changed.
   */
  async keep(
    files: ReadonlyMap<string, string>,
    stays: (path: string) => boolean = () => false,
  ): Promise<string[]> {
    const now = await this.#open();
    const changed = [...files].filter(([path, text]) => now.get(path) !== text);
    const gone = [...now.keys()].filter(
      (path) => !files.has(path) && !stays(path),
    );
    const paths = [...changed.map(([path]) => path), ...gone].sort();
    if (paths.length === 0) return [];
    // Until it is committed, what the files hold is not known: a failure here is made good the next time.
    this.#now = undefined;
    for (const path of gone) await rm(join(this.#root, path), { force: true });
    for (const [path, text] of changed) {
      const full = join(this.#root, path);
      await mkdir(dirname(full), { recursive: true });
      await writeFile(full, text, { mode: 0o600 });
    }
    await git(["-C", this.#root, "add", "-A"]);
    const [first = ""] = paths;
    await git([
      ...["-C", this.#root, "commit", "-q", "--allow-empty", "-m"],
      `${first}${paths.length === 1 ? "" : ` and ${paths.length - 1} more`}`,
    ]);
    for (const path of gone) now.delete(path);
    for (const [path, text] of changed) now.set(path, text);
    this.#now = now;
    return paths;
  }
}
