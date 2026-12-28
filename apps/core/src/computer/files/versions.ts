// The owner's folder in git: a commit of its own for what agents changed in a turn. The owner's repository, so nothing
// here touches what they staged, their branches or their hooks. Files git ignores, files over 10 MB, other repositories
// inside the folder and files that hold a saved secret are left out.
import { execFile } from "node:child_process";
import { lstat, readFile, realpath } from "node:fs/promises";
import { join } from "node:path";
import { fenced } from "../../safety/fence/fence.ts";

const MOST_FILE = 10 * 1024 * 1024;
/** Agents' commits are told from the owner's own by this name. */
const WHO = { name: "Workstation", email: "workstation@localhost" };

/** Files that differ from the last commit, and when each was last written (0 for one that is gone). */
export type Unsaved = ReadonlyMap<string, number>;

export class Versions {
  readonly #root: string;
  /** Whether a file's text may be kept: false for one with a secret in it. */
  readonly #clean: (text: string) => boolean;

  constructor(root: string, clean: (text: string) => boolean = () => true) {
    this.#root = root;
    this.#clean = clean;
  }

  #git(args: readonly string[], input = ""): Promise<string> {
    return new Promise((resolve, reject) => {
      const env = Object.fromEntries(
        Object.entries(process.env).filter(
          ([name]) => !name.startsWith("GIT_"),
        ),
      );
      const child = execFile(
        ...fenced("git", [
          "-C",
          this.#root,
          ...["-c", "core.hooksPath=/dev/null", "-c", "core.fsmonitor=false"],
          ...["-c", "core.quotePath=false", "-c", "commit.gpgSign=false"],
          ...["-c", `user.name=${WHO.name}`, "-c", `user.email=${WHO.email}`],
          ...args,
        ]),
        {
          timeout: 30_000,
          maxBuffer: 32 * 1024 * 1024,
          env: { ...env, LC_ALL: "C", GIT_LITERAL_PATHSPECS: "1" },
        },
        (error, stdout, stderr) =>
          error === null
            ? resolve(stdout)
            : reject(new Error(`git ${args[0]} failed: ${stderr.trim()}`)),
      );
      child.stdin?.on("error", () => undefined);
      child.stdin?.end(input);
    });
  }

  /** Whether the folder is a repository itself, not only inside one. */
  async there(): Promise<boolean> {
    const top = await this.#git(["rev-parse", "--show-toplevel"]).catch(
      () => "",
    );
    return top.trim() === (await realpath(this.#root));
  }

  /** Makes the folder a repository, with everything in it now as the first commit. */
  async begin(): Promise<void> {
    await this.#git(["init", "-q"]);
    await this.#commit([...(await this.unsaved()).keys()], "Start of versions");
  }

  async unsaved(): Promise<Unsaved> {
    const parts = (
      await this.#git(["status", "--porcelain", "-z", "-uall", "--no-renames"])
    ).split("\0");
    const files = new Map<string, number>();
    for (const part of parts) {
      const path = part.slice(3);
      // A name that ends in a slash is another repository inside this one.
      if (path === "" || path.endsWith("/")) continue;
      const found = await lstat(join(this.#root, path)).catch(() => undefined);
      if (found?.isDirectory() !== true)
        files.set(path, found === undefined ? 0 : found.mtimeMs);
    }
    return files;
  }

  /** Commits what changed since `before`; `about` says whose work it was. Returns how many files. */
  async save(before: Unsaved, about: string): Promise<number> {
    const changed = [...(await this.unsaved())]
      .filter(([path, at]) => before.get(path) !== at)
      .map(([path]) => path);
    return this.#commit(changed, `${subject(changed)}\n\n${about}\n`);
  }

  async #commit(paths: readonly string[], message: string): Promise<number> {
    const kept: string[] = [];
    for (const path of paths) if (await this.#fits(path)) kept.push(path);
    if (kept.length === 0) return 0;
    const list = `${kept.join("\0")}\0`;
    const from = ["--pathspec-from-file=-", "--pathspec-file-nul"];
    await this.#git(["add", "-A", ...from], list);
    // Only these: what the owner has staged stays staged.
    await this.#git(["commit", "-q", "--only", "-m", message, ...from], list);
    return kept.length;
  }

  async #fits(path: string): Promise<boolean> {
    const full = join(this.#root, path);
    const found = await lstat(full).catch(() => undefined);
    if (found === undefined || found.isSymbolicLink()) return true;
    if (!found.isFile() || found.size > MOST_FILE) return false;
    const text = await readFile(full, "utf8").catch(() => undefined);
    return text !== undefined && this.#clean(text);
  }
}

/** What a commit is about: the things changed, such as `studio/career` or `hooks/greet.md`. */
export function subject(paths: readonly string[]): string {
  const things = [
    ...new Set(paths.map((path) => path.split("/").slice(0, 2).join("/"))),
  ];
  const named = things.slice(0, 3).join(", ");
  return `Change ${named}${things.length > 3 ? ` and ${things.length - 3} more` : ""}`;
}
