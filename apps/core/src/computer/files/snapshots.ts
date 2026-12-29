// Copies of a folder's files as they were before and after an agent's tool ran, so what it changed can be undone. Each
// folder has a git store of its own in Workstation's folder: git compares and packs the files, but the project's own
// repository, index and branches are never touched, or needed. Files the project ignores, files over 10 MB, other
// repositories inside the folder and very large folders are left out.
import { spawn } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import {
  access,
  chmod,
  constants,
  lstat,
  mkdir,
  readdir,
  readFile,
  readlink,
  realpath,
  rename,
  rm,
  rmdir,
  stat,
  symlink,
  unlink,
  writeFile,
} from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fenced } from "../../safety/fence/fence.ts";

const MOST_FILE = 10 * 1024 * 1024;
const MOST_FILES = 50_000;
const TIMEOUT_MS = 20_000;
export const KEEP_DAYS = 14;

/** Folders that tools fill and nobody edits, for projects that do not ignore them. */
const NEVER = ["node_modules/", ".venv/", "__pycache__/", ".cache/", ".next/"];

const CLEAN = [
  ...["-c", "gc.autoDetach=false", "-c", "gc.pruneExpire=1.day.ago"],
  ...["gc", "--auto", "--quiet"],
];

/** A version of a file: its content's id in the store, and its git mode (100644, 100755, or 120000 for a link). */
export type Version = { blob: string; mode: string };

export type FileChange = {
  /** From the folder. */
  path: string;
  before?: Version;
  after?: Version;
  /** Lines added and removed; absent for a binary file. */
  added?: number;
  removed?: number;
};

export type Snapshot = {
  tree: string;
  large: { path: string; at: number }[];
};

/** Why a folder's files are not kept, in words for the owner. */
export class FolderLeftOut extends Error {}

type Ran = { code: number; out: Buffer; err: string };

function run(
  command: string,
  args: readonly string[],
  options: {
    cwd: string;
    input?: string;
    env?: Record<string, string>;
    write?: string[];
  },
): Promise<Ran> {
  return new Promise((done, fail) => {
    // Core may itself have been started from a git hook: its GIT_ variables must not decide which repository this is.
    const env = Object.fromEntries(
      Object.entries(process.env).filter(([name]) => !name.startsWith("GIT_")),
    );
    const child = spawn(
      ...fenced(command, args, { write: options.write ?? [] }),
      {
        cwd: options.cwd,
        env: { ...env, LC_ALL: "C", ...options.env },
        timeout: TIMEOUT_MS,
        killSignal: "SIGKILL",
      },
    );
    const out: Buffer[] = [];
    let err = "";
    child.stdout.on("data", (data: Buffer) => out.push(data));
    child.stderr.on("data", (data: Buffer) => {
      err = `${err}${data}`.slice(-2000);
    });
    child.on("error", fail);
    child.on("close", (code) =>
      done({ code: code ?? 1, out: Buffer.concat(out), err }),
    );
    child.stdin.on("error", () => undefined);
    child.stdin.end(options.input ?? "");
  });
}

/** Nothing the repository names is run. */
const QUIET = ["-c", "core.fsmonitor=false"];

/** The folder whose files are watched for work in `cwd`: its repository's top, or itself. */
export async function rootOf(cwd: string): Promise<string> {
  const found = await run("git", [...QUIET, "rev-parse", "--show-toplevel"], {
    cwd,
  }).catch(() => undefined);
  const top = found?.code === 0 ? found.out.toString().trim() : "";
  // Where the repository ignores the folder, such as a conversation's in the owner's folder, it has no say over it.
  if (top !== "" && top !== (await realpath(cwd))) {
    const ignored = await run("git", [...QUIET, "check-ignore", "-q", "."], {
      cwd,
    });
    if (ignored.code === 0) return realpath(cwd);
  }
  return realpath(top === "" ? cwd : top);
}

const idOf = (bytes: Uint8Array): string =>
  createHash("sha1")
    .update(`blob ${bytes.byteLength}\0`)
    .update(bytes)
    .digest("hex");

export class Snapshots {
  readonly #home: string;
  readonly #name: string | undefined;
  readonly #queues = new Map<string, Promise<unknown>>();
  /** Folders that cannot be kept, and why; tried again after Core restarts. */
  readonly #leftOut = new Map<string, string>();

  /** With `name`, it is for one folder, whose store has that name wherever the folder is. */
  constructor(home: string, name?: string) {
    this.#home = home;
    this.#name = name;
  }

  #store(root: string): string {
    const name =
      this.#name ??
      createHash("sha256").update(root).digest("hex").slice(0, 20);
    return join(this.#home, `${name}.git`);
  }

  /** One thing at a time in a folder's store: they share its index. */
  #queue<T>(root: string, work: () => Promise<T>): Promise<T> {
    const next = (this.#queues.get(root) ?? Promise.resolve()).then(work, work);
    this.#queues.set(
      root,
      next.catch(() => undefined),
    );
    return next;
  }

  async #git(
    root: string,
    args: readonly string[],
    input?: string,
  ): Promise<Buffer> {
    const store = this.#store(root);
    const { code, out, err } = await run(
      "git",
      [
        `--git-dir=${store}`,
        `--work-tree=${root}`,
        "-c",
        "core.bare=false",
        "-c",
        "core.quotePath=false",
        "-c",
        `core.excludesFile=${join(root, ".git/info/exclude")}`,
        ...args,
      ],
      {
        cwd: root,
        write: [store],
        ...(input === undefined ? {} : { input }),
        env: { GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" },
      },
    );
    if (code !== 0) throw new Error(`git ${args[0]} failed: ${err.trim()}`);
    return out;
  }

  async #open(root: string): Promise<void> {
    const store = this.#store(root);
    if ((await stat(join(store, "ready")).catch(() => undefined)) !== undefined)
      return;
    await rm(store, { recursive: true, force: true });
    await mkdir(store, { recursive: true, mode: 0o700 });
    const made = await run(
      "git",
      ["init", "-q", "--bare", "--template=", store],
      {
        cwd: this.#home,
        write: [store],
        env: { GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" },
      },
    );
    if (made.code !== 0) throw new Error(made.err);
    await mkdir(join(store, "info"), { recursive: true });
    // Every file as its bytes are, whatever the project's own attributes ask git to do with it.
    await writeFile(
      join(store, "info/attributes"),
      "* -text -filter -ident -working-tree-encoding\n",
    );
    await writeFile(join(store, "info/exclude"), `${NEVER.join("\n")}\n`);
    await writeFile(join(store, "ready"), `${root}\n`);
  }

  /**
   * The folder as it is now, or with `only` as last seen but for that one file: the id of its tree, and the files too
   * large to keep with when each was last written. Throws `FolderLeftOut` for a folder that is not kept.
   */
  take(root: string, only?: string): Promise<Snapshot> {
    return this.#queue(root, async () => {
      const why = this.#leftOut.get(root);
      if (only === undefined && why !== undefined) throw new FolderLeftOut(why);
      const leave = (reason: string): never => {
        this.#leftOut.set(root, reason);
        throw new FolderLeftOut(reason);
      };
      if (
        only === undefined &&
        `${homedir()}/`.startsWith(`${root}/`.replace("//", "/"))
      )
        leave("The folder holds your whole home folder.");
      await this.#open(root);
      let paths: string[];
      if (only !== undefined) paths = [only];
      else {
        const started = Date.now();
        const listed = await this.#git(root, [
          "ls-files",
          "-z",
          "--others",
          "--modified",
          "--deleted",
          "--exclude-standard",
        ]).catch((error: unknown) => {
          if (Date.now() - started >= TIMEOUT_MS)
            leave("The folder is too large to look through.");
          throw error;
        });
        paths = [...new Set(listed.toString().split("\0"))].filter(
          // A name that ends in a slash is another repository inside this folder.
          (path) => path !== "" && !path.endsWith("/"),
        );
        if (paths.length > MOST_FILES)
          leave(
            `The folder has more than ${MOST_FILES.toLocaleString("en")} files.`,
          );
      }
      const kept: string[] = [];
      const large: Snapshot["large"] = [];
      for (const path of paths) {
        const full = join(root, path);
        const found = await lstat(full).catch(() => undefined);
        if (found === undefined || found.isSymbolicLink()) kept.push(path);
        else if (!found.isFile()) continue;
        else if (found.size > MOST_FILE)
          large.push({ path, at: found.mtimeMs });
        else if (
          await access(full, constants.R_OK).then(
            () => true,
            () => false,
          )
        )
          kept.push(path);
      }
      if (kept.length > 0)
        await this.#git(
          root,
          ["update-index", "-z", "--add", "--remove", "--replace", "--stdin"],
          `${kept.join("\0")}\0`,
        );
      const tree = (await this.#git(root, ["write-tree"])).toString().trim();
      return { tree, large };
    });
  }

  /** What differs between two trees; keeps both from being cleaned up while it is wanted. */
  async between(
    root: string,
    before: string,
    after: string,
  ): Promise<FileChange[]> {
    if (before === after) return [];
    return this.#queue(root, async () => {
      const parts = (
        await this.#git(root, [
          "diff-tree",
          "-r",
          "-z",
          "--raw",
          "--numstat",
          "--no-renames",
          "--no-abbrev",
          "--no-ext-diff",
          "--no-textconv",
          before,
          after,
        ])
      )
        .toString()
        .split("\0");
      const changes = new Map<string, FileChange>();
      for (let n = 0; n < parts.length; n += 1) {
        const part = parts[n] ?? "";
        const raw = /^:(\d+) (\d+) (\w+) (\w+) \w/.exec(part);
        if (raw !== null) {
          const [, modeBefore = "", modeAfter = "", from = "", to = ""] = raw;
          n += 1;
          const path = parts[n] ?? "";
          changes.set(path, {
            path,
            ...(/^0+$/.test(from)
              ? {}
              : { before: { blob: from, mode: modeBefore } }),
            ...(/^0+$/.test(to)
              ? {}
              : { after: { blob: to, mode: modeAfter } }),
          });
          continue;
        }
        const counts = /^(\d+)\t(\d+)\t([\s\S]+)$/.exec(part);
        const change = changes.get(counts?.[3] ?? "");
        if (counts !== null && change !== undefined) {
          change.added = Number(counts[1]);
          change.removed = Number(counts[2]);
        }
      }
      if (changes.size > 0)
        await this.#git(
          root,
          ["update-ref", "--stdin"],
          [before, after]
            .map(
              (tree) =>
                `create refs/keep/${Date.now()}-${randomUUID()} ${tree}\n`,
            )
            .join(""),
        );
      return [...changes.values()];
    });
  }

  /** Keeps these trees, and lets git clean up what no other needs. */
  async hold(root: string, trees: readonly string[]): Promise<void> {
    await this.#queue(root, async () => {
      const held = (
        await this.#git(root, ["for-each-ref", "--format=%(refname)"])
      )
        .toString()
        .split("\n")
        .filter((ref) => ref !== "");
      const wanted = new Set(trees.map((tree) => `refs/held/${tree}`));
      const lines = [
        ...held
          .filter((ref) => !wanted.has(ref))
          .map((ref) => `delete ${ref}\n`),
        ...[...wanted]
          .filter((ref) => !held.includes(ref))
          .map((ref) => `create ${ref} ${ref.slice("refs/held/".length)}\n`),
      ];
      if (lines.length > 0)
        await this.#git(root, ["update-ref", "--stdin"], lines.join(""));
      await this.#git(root, CLEAN);
    });
  }

  /** The file as it is now; undefined when there is none, "other" for what is not a file or cannot be read. */
  async now(
    root: string,
    path: string,
  ): Promise<Version | undefined | "other"> {
    const full = join(root, path);
    const found = await lstat(full).catch(() => undefined);
    if (found === undefined) return undefined;
    try {
      if (found.isSymbolicLink())
        return {
          blob: idOf(Buffer.from(await readlink(full))),
          mode: "120000",
        };
      if (!found.isFile() || found.size > MOST_FILE) return "other";
      return {
        blob: idOf(await readFile(full)),
        mode: (found.mode & 0o100) === 0 ? "100644" : "100755",
      };
    } catch {
      return "other";
    }
  }

  /**
   * Puts a file back as `to`, only when it is still exactly `from`. False when it is not, and then nothing is changed.
   */
  put(
    root: string,
    path: string,
    from: Version | undefined,
    to: Version | undefined,
  ): Promise<boolean> {
    return this.#queue(root, async () => {
      const full = resolve(root, path);
      const bytes =
        to === undefined
          ? undefined
          : await this.#git(root, ["cat-file", "blob", to.blob]);
      // The nearest folder there is, followed through links, must still be inside this one.
      let near = dirname(full);
      for (;;) {
        const real = await realpath(near).catch(() => undefined);
        if (real !== undefined) {
          const inside = relative(root, real);
          if (inside === ".." || inside.startsWith(`..${sep}`)) return false;
          break;
        }
        near = dirname(near);
      }
      if (to !== undefined)
        try {
          await mkdir(dirname(full), { recursive: true });
        } catch {
          return false;
        }
      const temporary = join(dirname(full), `.${randomUUID()}.tmp`);
      try {
        if (to !== undefined && bytes !== undefined) {
          if (to.mode === "120000") await symlink(bytes.toString(), temporary);
          else {
            // A file that is there keeps its own permissions but for the one git knows about.
            const was = await stat(full).catch(() => undefined);
            const mode = (was?.mode ?? 0o644) & 0o777;
            await writeFile(temporary, bytes, { flag: "wx", mode: 0o600 });
            await chmod(
              temporary,
              to.mode === "100755" ? mode | 0o111 : mode & ~0o111,
            );
          }
        }
        if (!same(await this.now(root, path), from)) return false;
        if (to === undefined) {
          await unlink(full);
          // Folders this leaves empty go too, as git would do.
          for (let up = dirname(full); up !== root; up = dirname(up))
            if (
              !(await rmdir(up).then(
                () => true,
                () => false,
              ))
            )
              break;
        } else await rename(temporary, full);
        return true;
      } finally {
        await rm(temporary, { force: true });
      }
    });
  }

  /** The lines that differ between two versions, as a unified diff; undefined for a binary file. */
  async diff(
    root: string,
    before: Version | undefined,
    after: Version | undefined,
  ): Promise<string | undefined> {
    // A file that is not there compares as an empty one.
    const empty = async () =>
      (await this.#git(root, ["hash-object", "-w", "--stdin"]))
        .toString()
        .trim();
    return this.#queue(root, async () => {
      const from = before?.blob ?? (await empty());
      const to = after?.blob ?? (await empty());
      const text = (
        await this.#git(root, [
          "diff",
          "--no-ext-diff",
          "--no-textconv",
          "--no-color",
          from,
          to,
        ])
      ).toString();
      if (/^Binary files /m.test(text)) return undefined;
      const start = text.indexOf("\n@@");
      return start === -1 ? "" : text.slice(start + 1);
    });
  }

  /** Drops what is older than `KEEP_DAYS`, and the stores nothing is left in. */
  async tidy(now = Date.now()): Promise<void> {
    const oldest = now - KEEP_DAYS * 86_400_000;
    for (const name of await readdir(this.#home).catch(() => [] as string[])) {
      const store = join(this.#home, name);
      const root = (
        await readFile(join(store, "ready"), "utf8").catch(() => "")
      ).trim();
      if (root === "" || this.#store(root) !== store) continue;
      const used = await stat(join(store, "index")).catch(() => undefined);
      const gone = (await stat(root).catch(() => undefined)) === undefined;
      if (gone || (used?.mtimeMs ?? 0) < oldest) {
        await this.#queue(root, () =>
          rm(store, { recursive: true, force: true }),
        );
        continue;
      }
      await this.#queue(root, async () => {
        const refs = (
          await this.#git(root, ["for-each-ref", "--format=%(refname)"])
        )
          .toString()
          .split("\n")
          .filter(
            (ref) =>
              Number(/^refs\/keep\/(\d+)-/.exec(ref)?.[1] ?? now) < oldest,
          );
        if (refs.length > 0)
          await this.#git(
            root,
            ["update-ref", "--stdin"],
            refs.map((ref) => `delete ${ref}\n`).join(""),
          );
        await this.#git(root, CLEAN);
      });
    }
  }
}

export function same(
  one: Version | undefined | "other",
  two: Version | undefined | "other",
): boolean {
  if (one === undefined || two === undefined) return one === two;
  if (one === "other" || two === "other") return false;
  return one.blob === two.blob && one.mode === two.mode;
}
