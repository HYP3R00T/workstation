// Makes a new worktree ready to work in, as the owner set it for the project: files git leaves out, such as `.env`, are
// copied from the project's folder, and one command is run there, such as an install. All of it runs in the fence, as the
// project's own work does, so a link that an agent put in its way leads nowhere else. A worktree is made ready once, and
// again when the owner changes what is set; git's own folder for it remembers that, and goes with it.
import { existsSync, lstatSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { dirname, isAbsolute, join } from "node:path";
import { stripVTControlCharacters } from "node:util";
import type { NewWorktree } from "@workstation/protocol";
import { redactKeys } from "../../base/logging/redact.ts";
import { runProgram } from "../../safety/fence/bash.ts";
import { type Checkout, git } from "./checkouts.ts";

const PATIENCE_MS = 10 * 60_000;
/** More than this is no list of settings files. */
const MOST_FILES = 1000;
const NOTE = "workstation-ready.json";

type Ready = {
  /** What was set when it was made ready. */
  set: string;
  /** What was done, for the agents that work there. */
  said: string;
  /** What git leaves out of the worktree and was there from the start, each with what tells that it is unchanged. */
  files: Record<string, string>;
};

const names = (text: string) => text.split("\0").filter((name) => name !== "");

/** The size and the time of its last change: another one means that somebody worked on it. */
const stampOf = (path: string): string | undefined => {
  const found = lstatSync(path, { throwIfNoEntry: false });
  return found && `${found.size}:${found.mtimeMs}`;
};

/** Files that git was told to leave out, below `where` in the worktree or repository at `folder`. */
const leftOut = async (folder: string, where: string): Promise<string[]> =>
  names(
    await git(folder, [
      ...["ls-files", "--others", "--ignored", "--exclude-standard", "-z"],
      ...["--", where],
    ]),
  );

/** What installs and builds make again. */
const REMADE =
  /(^|\/)(node_modules|dist|build|out|target|coverage|\.build|\.cache|\.next|\.turbo|\.vite|\.venv|venv|__pycache__|[^/]+\.(tsbuildinfo|pyc|log))\/?$/;

/** What git was told to leave out of a worktree, but for what is made again. A folder is one name when all of it is. */
const ignored = async (tree: string): Promise<string[]> =>
  names(await git(tree, ["status", "--porcelain", "--ignored", "-z"]))
    .filter((line) => line.startsWith("!! "))
    .map((line) => line.slice(3))
    .filter((name) => !REMADE.test(name));

const noteOf = (tree: string) =>
  git(tree, ["rev-parse", "--path-format=absolute", "--git-path", NOTE]);

async function readNote(tree: string): Promise<Ready | undefined> {
  try {
    const found = JSON.parse(await readFile(await noteOf(tree), "utf8"));
    return typeof found?.set === "string" &&
      typeof found.said === "string" &&
      typeof found.files === "object" &&
      found.files !== null
      ? found
      : undefined;
  } catch {
    return undefined;
  }
}

/**
 * What somebody made in a worktree that git was told to leave out, and that would go with it: not what a command makes
 * again, nor what was there from the start and is unchanged.
 */
export async function madeThere(tree: string): Promise<string[]> {
  const files = (await readNote(tree))?.files ?? {};
  const known = Object.keys(files);
  const changed = (name: string) => files[name] !== stampOf(join(tree, name));
  const all = await Promise.all(
    (await ignored(tree)).map(async (name) =>
      name.endsWith("/") && known.some((file) => file.startsWith(name))
        ? (await leftOut(tree, name)).filter(changed)
        : [name].filter(changed),
    ),
  );
  return all.flat();
}

/** Each file that git leaves out of a worktree, but for what is made again, with its stamp. */
async function stamps(tree: string): Promise<Record<string, string>> {
  const found = await Promise.all(
    (await ignored(tree)).map((name) =>
      name.endsWith("/") ? leftOut(tree, name) : [name],
    ),
  );
  return Object.fromEntries(
    found.flat().flatMap((name) => {
      const stamp = stampOf(join(tree, name));
      return stamp === undefined ? [] : [[name, stamp]];
    }),
  );
}

type Place = {
  /** The project's folder, and the same folder in the worktree. */
  from: string;
  to: string;
  tree: string;
};

const inFence = (
  { from, tree }: Place,
  program: string,
  args: readonly string[],
  { cwd = from, input = "", patience = 60_000 } = {},
) =>
  runProgram(program, args, {
    ...{ cwd, input },
    // The sandbox is the project's: this worktree belongs to no conversation yet.
    ...{ folder: from, write: [tree] },
    signal: AbortSignal.timeout(patience),
  });

/** Copies what `patterns` name and git leaves out. Nothing that is there already is touched, and no link is followed. */
async function copy(
  place: Place,
  patterns: readonly string[],
): Promise<string[]> {
  const found: string[] = [];
  const missing: string[] = [];
  for (const pattern of patterns) {
    const files = (await leftOut(place.from, `:(glob)${pattern}`)).filter(
      (name) => !isAbsolute(name) && !name.split("/").includes(".."),
    );
    if (files.length === 0) missing.push(pattern);
    found.push(...files);
  }
  const all = [...new Set(found)].filter(
    (name) =>
      lstatSync(join(place.from, name), { throwIfNoEntry: false })?.isFile() ===
      true,
  );
  if (all.length > MOST_FILES)
    return [
      `Copied nothing from the project's folder: ${all.length} files are too many. The person's list of what to copy is in the project's settings.`,
    ];
  const fresh = all.filter((name) => !existsSync(join(place.to, name)));
  const said: string[] = [];
  if (fresh.length > 0) {
    const { code, err } = await inFence(place, "cp", [
      ...["--parents", "--no-dereference", "--no-clobber"],
      ...["--preserve=mode,timestamps", `--target-directory=${place.to}`],
      ...["--", ...fresh],
    ]);
    const there = fresh.filter((name) => existsSync(join(place.to, name)));
    if (there.length > 0)
      said.push(
        `Copied from the project's folder, and not in git: ${there.slice(0, 20).join(", ")}${there.length > 20 ? ` and ${there.length - 20} more` : ""}.`,
      );
    if (code !== 0) said.push(`Not all could be copied: ${tail(err)}`);
  }
  if (missing.length > 0)
    said.push(
      `Not copied, because the project's folder has no such file that git ignores: ${missing.join(", ")}.`,
    );
  return said;
}

const tail = (text: string) =>
  redactKeys(stripVTControlCharacters(text).trim()).slice(-600);

async function runFirst(place: Place, command: string): Promise<string> {
  const started = Date.now();
  const { code, out, err } = await inFence(place, "bash", ["-c", command], {
    cwd: existsSync(place.to) ? place.to : place.tree,
    patience: PATIENCE_MS,
  });
  if (code === 0) return `\`${command}\` was run there and ended well.`;
  const why =
    code === null && Date.now() - started >= PATIENCE_MS
      ? `was stopped after ${PATIENCE_MS / 60_000} minutes`
      : `failed with code ${code}`;
  return `\`${command}\` was run there and ${why}. Do what is missing yourself. The end of what it said:\n${tail(`${out}\n${err}`)}`;
}

/** Worktrees that are being made ready: a second message to a worker waits for the same. */
const underWay = new Map<string, Promise<string | undefined>>();

/**
 * Makes a worktree ready, unless that was done with the same settings. Gives what was done in it, now or before; nothing
 * where nothing is set. It never throws: a worker can start without, and is told.
 */
export function makeReady(
  folder: string,
  checkout: Checkout,
  want: NewWorktree | undefined,
): Promise<string | undefined> {
  const { path } = checkout;
  const made = (underWay.get(path) ?? Promise.resolve())
    .then(() => makeReadyNow(folder, checkout, want))
    .finally(() => {
      if (underWay.get(path) === made) underWay.delete(path);
    });
  underWay.set(path, made);
  return made;
}

async function makeReadyNow(
  folder: string,
  checkout: Checkout,
  want: NewWorktree | undefined,
): Promise<string | undefined> {
  const patterns = want?.copy ?? [];
  const command = want?.run ?? "";
  if (patterns.length === 0 && command === "") return undefined;
  const set = JSON.stringify([patterns, command]);
  const before = await readNote(checkout.path);
  if (before?.set === set) return before.said;
  const said: string[] = [];
  try {
    const below = await git(folder, ["rev-parse", "--show-prefix"]);
    const place = {
      from: folder,
      to: join(checkout.path, below),
      tree: checkout.path,
    };
    const step = async (what: string, does: () => Promise<string[]>) => {
      try {
        said.push(...(await does()));
      } catch (error) {
        said.push(
          `${what}: ${tail(error instanceof Error ? error.message : String(error))}`,
        );
      }
    };
    // What a worker made there meanwhile is its work, and keeps the worktree.
    const there = await stamps(checkout.path);
    if (patterns.length > 0)
      await step("Files could not be copied", () => copy(place, patterns));
    if (command !== "")
      await step(`\`${command}\` could not be run`, async () => [
        await runFirst(place, command),
      ]);
    // Files that were there from the start do not keep a worktree that is done.
    const files = Object.fromEntries(
      Object.entries(await stamps(checkout.path)).flatMap(([name, stamp]) => {
        const old = before?.files[name];
        if (there[name] === undefined || there[name] === old)
          return [[name, stamp]];
        // Somebody made it, or changed it since.
        return old === undefined ? [] : [[name, old]];
      }),
    );
    const note = await noteOf(checkout.path);
    await inFence(place, "tee", ["--", note], {
      cwd: dirname(note),
      input: JSON.stringify({
        set,
        said: said.join(" "),
        files,
      } satisfies Ready),
    });
  } catch (error) {
    said.push(tail(error instanceof Error ? error.message : String(error)));
  }
  return said.join(" ");
}
