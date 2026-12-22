// The global coordinator's own folder, `coordinator/` in the owner's folder (named for the role, so renaming her changes nothing on disk): the hand-written parts of who she is,
// kept as files the owner can open, edit and version, and that Workstation's upgrades never overwrite.
//
//   persona.md     her name (frontmatter) and her voice, personality and focus, one `## ` section each
//   operating.md   how she works: a copy of the built-in profile (profiles/athena.md), frontmatter and all
//   notes.md       the facts she keeps, one bullet each, in her prompt on every turn (src/conversation/notes-file.ts)
//   topics/*.md    details she reads when a task needs them
//
// The folder is part of the owner's folder, which they may track with git as one repository; Core makes no commits of
// its own. The files are the truth; Core keeps a copy in the workspace and reads them before she answers.
// A project's Lead has one such file, `lead.md` beside the project's notes. See docs/designs/athena-and-projects.md.
import { execFile } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { mkdir, mkdtemp, rename, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve, sep } from "node:path";
import { promisify } from "node:util";
import type {
  CoordinatorProfile,
  InstructionSection,
} from "@workstation/protocol";
import { fenced } from "../fence/fence.ts";
import { readOpen } from "../fence/guard.ts";
import { profileFile } from "../profiles/profiles.ts";
import { parseFrontmatter } from "../skills/frontmatter.ts";
import { folderName } from "./folders.ts";

/** Her folder in the owner's folder. */
export function coordinatorFolder(root: string): string {
  return join(root, "coordinator");
}

type CoordinatorFileName = "persona" | "operating" | "notes";

export function coordinatorFile(
  root: string,
  name: CoordinatorFileName,
): string {
  return join(coordinatorFolder(root), `${name}.md`);
}

/** A project Lead's own operating file, beside the project's notes. */
export function leadFile(root: string, projectName: string): string {
  return join(root, "projects", folderName(projectName, "project"), "lead.md");
}

/** Where Core records what it seeded the folder from: the built-in operating file's hash, and its text. */
const SEED_FILE = ".workstation.json";

/** The built-in operating instructions, as shipped. */
export function builtinOperating(): string {
  return readFileSync(profileFile("athena"), "utf8");
}

export function hashOf(text: string): string {
  return createHash("sha256").update(text).digest("hex").slice(0, 16);
}

// ---- persona.md

const PERSONA_HINT =
  '<!-- Who she is: her voice, personality and focus. Each "## " heading is a section on her page. -->';

/** persona.md's text: her name in the frontmatter, then her instructions as sections. */
export function renderPersona(
  profile: Pick<CoordinatorProfile, "name" | "instructions" | "sections">,
): string {
  const parts = [
    { title: "Instructions", text: profile.instructions ?? "" },
    ...(profile.sections ?? []),
  ].map((part) => `## ${part.title}\n\n${part.text.trim()}`.trimEnd());
  return [
    "---",
    `name: ${profile.name}`,
    "---",
    "",
    PERSONA_HINT,
    "",
    parts.join("\n\n"),
    "",
  ].join("\n");
}

/**
 * What persona.md says: her name, and her instructions split at `## ` headings. The first section called
 * "Instructions", and any text before the first heading, are her general instructions; each other heading is a
 * section, which keeps the ID it had when its title is unchanged. HTML comments are left out.
 */
export function parsePersona(
  text: string,
  have: readonly InstructionSection[] = [],
): { name?: string; instructions: string; sections: InstructionSection[] } {
  const parsed = parseFrontmatter(text);
  const body = (parsed?.body ?? text).replace(/<!--[\s\S]*?-->/g, "");
  const name = parsed?.fields.name?.trim();
  const chunks: { title: string | undefined; lines: string[] }[] = [
    { title: undefined, lines: [] },
  ];
  for (const line of body.split(/\r?\n/)) {
    const heading = /^## +(.+?)\s*$/.exec(line);
    if (heading !== null) chunks.push({ title: heading[1], lines: [] });
    else chunks[chunks.length - 1]?.lines.push(line);
  }
  const general: string[] = [];
  const sections: InstructionSection[] = [];
  const used = new Set<string>();
  let sawInstructions = false;
  for (const chunk of chunks) {
    const content = chunk.lines.join("\n").trim();
    if (chunk.title === undefined) {
      if (content !== "") general.push(content);
      continue;
    }
    if (!sawInstructions && chunk.title.toLowerCase() === "instructions") {
      sawInstructions = true;
      if (content !== "") general.push(content);
      continue;
    }
    const title = chunk.title.slice(0, 80);
    const known = have.find(
      (item) => item.title === title && !used.has(item.id),
    );
    let id =
      known?.id ?? (folderName(title, "section").slice(0, 40) || "section");
    for (let n = 2; used.has(id); n++) id = `${id.slice(0, 36)}-${n}`;
    used.add(id);
    sections.push({ id, title, text: content.slice(0, 20_000) });
  }
  return {
    ...(name === undefined || name === "" ? {} : { name: name.slice(0, 40) }),
    instructions: general.join("\n\n"),
    sections,
  };
}

// ---- Reading and writing

async function exists(path: string): Promise<boolean> {
  return (await stat(path).catch(() => undefined)) !== undefined;
}

export async function readText(path: string): Promise<string | undefined> {
  try {
    return await readOpen(path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw error;
  }
}

/** Writes a file whole, through a temporary one of its own so a reader never sees half of it. */
export async function writeText(path: string, text: string): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  const temporary = `${path}.${randomUUID()}.tmp`;
  await writeFile(temporary, text, "utf8");
  await rename(temporary, path);
}

const editing = new Map<string, Promise<unknown>>();

/**
 * Changes a file with `change` and writes the result, one change to a file at a time, so parallel edits each read
 * what the one before wrote. Returns the new text; a throw from `change` leaves the file as it was.
 */
export function editText(
  path: string,
  change: (text: string) => string,
): Promise<string> {
  const run = (editing.get(path) ?? Promise.resolve()).then(async () => {
    const next = change((await readText(path)) ?? "");
    await writeText(path, next);
    return next;
  });
  const settled = run.catch(() => {});
  editing.set(path, settled);
  void settled.then(() => {
    if (editing.get(path) === settled) editing.delete(path);
  });
  return run;
}

/**
 * The path a file name she gives stands for, inside her folder: `persona`, `operating`, or `topics/<name>.md`.
 * Undefined for anything else, so nothing outside the folder (or its notes, which have their own tools) is written.
 */
export function editablePath(root: string, file: string): string | undefined {
  const name = file.trim().replace(/^\.?\//, "");
  if (name === "persona" || name === "persona.md")
    return coordinatorFile(root, "persona");
  if (name === "operating" || name === "operating.md")
    return coordinatorFile(root, "operating");
  const topic = /^topics\/([a-z0-9][a-z0-9._-]{0,63})$/i.exec(name);
  if (topic === null) return undefined;
  const base = topic[1]?.endsWith(".md") ? topic[1] : `${topic[1]}.md`;
  const folder = join(coordinatorFolder(root), "topics");
  const path = resolve(folder, base);
  return relative(folder, path).includes(sep) ? undefined : path;
}

/** A change to a file's text: the whole new text, or one passage that must be there exactly once replaced. */
export type FileEdit = { write: string } | { replace: string; with: string };

/** The text after an edit; throws a message for the agent when the passage is missing or ambiguous. */
export function applyEdit(text: string, edit: FileEdit): string {
  if ("write" in edit)
    return edit.write.endsWith("\n") ? edit.write : `${edit.write}\n`;
  if (edit.replace === "") throw new Error("Give the passage to replace.");
  const first = text.indexOf(edit.replace);
  if (first < 0) throw new Error("That passage is not in the file.");
  if (text.indexOf(edit.replace, first + 1) >= 0)
    throw new Error(
      "That passage is in the file more than once: give more of it.",
    );
  return (
    text.slice(0, first) + edit.with + text.slice(first + edit.replace.length)
  );
}

// ---- Setting the folder up

type Seed = {
  profile: CoordinatorProfile;
};

/**
 * Makes her folder and its files when missing: persona.md from her name and the owner's instructions for her,
 * operating.md from the built-in profile, and topics/. A file that is already there is left alone, so this can run on
 * every start. When the built-in operating file changes, an operating.md nobody changed follows it, and an edited one
 * takes its changes with a three-way merge; only a conflicting one waits, for her to merge it (`clashNote`) or the owner to replace it.
 */
export async function ensureCoordinatorFolder(
  root: string,
  seed: Seed,
): Promise<void> {
  const folder = coordinatorFolder(root);
  await mkdir(join(folder, "topics"), { recursive: true });
  const persona = coordinatorFile(root, "persona");
  if (!(await exists(persona)))
    await writeText(persona, renderPersona(seed.profile));
  const operating = coordinatorFile(root, "operating");
  const current = await readText(operating);
  if (current === undefined) {
    const shipped = builtinOperating();
    await writeText(operating, shipped);
    await writeSeed(root, shipped);
  } else {
    const seeded = await seedOf(root);
    const shipped = builtinOperating();
    if (seeded !== undefined && seeded !== hashOf(shipped)) {
      if (hashOf(current) === seeded) await resetOperating(root);
      else await mergeOperating(root, current, seeded, shipped);
    }
  }
  const topics = join(folder, "topics", "README.md");
  if (!(await exists(topics)))
    await writeText(
      topics,
      "# Topics\n\nOne file per subject, read when a task needs it: details too long for notes.md.\n",
    );
}

type SeedRecord = { operating?: string; base?: string };

async function readSeed(root: string): Promise<SeedRecord | undefined> {
  const text = await readText(join(coordinatorFolder(root), SEED_FILE));
  if (text === undefined) return undefined;
  try {
    return JSON.parse(text) as SeedRecord;
  } catch {
    return undefined;
  }
}

/** The hash of the built-in operating file operating.md was made from, when Core recorded one. */
async function seedOf(root: string): Promise<string | undefined> {
  return (await readSeed(root))?.operating;
}

/** Records the built-in file operating.md now stands on: its hash, and its text for the next three-way merge. */
async function writeSeed(root: string, shipped: string): Promise<void> {
  await writeText(
    join(coordinatorFolder(root), SEED_FILE),
    `${JSON.stringify({ operating: hashOf(shipped), base: shipped }, null, 2)}\n`,
  );
}

const run = promisify(execFile);

/**
 * The built-in text operating.md was made from: kept beside it since Core began recording it, or found by its hash in
 * the history of the repository Workstation runs from.
 */
async function baseOf(
  root: string,
  seeded: string,
): Promise<string | undefined> {
  const kept = (await readSeed(root))?.base;
  if (kept !== undefined && hashOf(kept) === seeded) return kept;
  const file = profileFile("athena");
  const folder = dirname(file);
  try {
    const { stdout } = await run(
      ...fenced("git", [
        "-C",
        folder,
        "log",
        "--format=%H",
        "-n",
        "200",
        "--",
        file,
      ]),
      { maxBuffer: 1 << 20 },
    );
    const { stdout: top } = await run(
      ...fenced("git", ["-C", folder, "rev-parse", "--show-toplevel"]),
    );
    const path = relative(top.trim(), file).split(sep).join("/");
    for (const commit of stdout.split("\n").filter(Boolean)) {
      const { stdout: text } = await run(
        ...fenced("git", ["-C", folder, "show", `${commit}:${path}`]),
        { maxBuffer: 1 << 22 },
      );
      if (hashOf(text) === seeded) return text;
    }
  } catch {
    // Not a git checkout, or git is missing: there is no base to merge from.
  }
  return undefined;
}

/**
 * Brings the built-in file's changes into an operating.md someone edited, with a three-way merge from the built-in
 * text it was made from. Clean, the edits and the new built-in text both stay. On a conflict, or without that base,
 * nothing changes and the page offers the replacement as before.
 */
async function mergeOperating(
  root: string,
  current: string,
  seeded: string,
  shipped: string,
): Promise<void> {
  const base = await baseOf(root, seeded);
  if (base === undefined) return;
  const folder = await mkdtemp(join(tmpdir(), "ws-operating-"));
  try {
    const paths = {
      current: join(folder, "current.md"),
      base: join(folder, "base.md"),
      shipped: join(folder, "shipped.md"),
    };
    await writeFile(paths.current, current);
    await writeFile(paths.base, base);
    await writeFile(paths.shipped, shipped);
    let merged: string;
    try {
      ({ stdout: merged } = await run(
        ...fenced("git", [
          "merge-file",
          "-p",
          paths.current,
          paths.base,
          paths.shipped,
        ]),
        { maxBuffer: 1 << 22 },
      ));
    } catch {
      // A conflict (a positive exit) or a failure: leave the file to the owner.
      return;
    }
    await writeText(coordinatorFile(root, "operating"), merged);
    await writeSeed(root, shipped);
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}

/** Whether the built-in operating file changed since operating.md was made from it. */
export async function operatingOutdated(root: string): Promise<boolean> {
  const seeded = await seedOf(root);
  return seeded !== undefined && seeded !== hashOf(builtinOperating());
}

/** Records that operating.md, just rewritten whole, takes the built-in file as it ships now into account. */
export async function settleOperating(root: string): Promise<void> {
  await writeSeed(root, builtinOperating());
}

/** What she is told while a built-in change clashes with her own edits: only she can say what both should become. */
export function clashNote(root: string): string {
  return `Your built-in instructions changed in lines you had edited, so the new version is not in use yet, its tools included. Before other work, read ${profileFile("athena")} (new) and ${coordinatorFile(root, "operating")} (yours), then write the merged file whole with admin_update_coordinator (file operating, write): the new text and tools, plus your edits that still add something. Tell the owner in a line.`;
}

/** Replaces operating.md with the built-in file as it ships now; the old one stays in the owner's git history, if any. */
export async function resetOperating(root: string): Promise<void> {
  const shipped = builtinOperating();
  await writeText(coordinatorFile(root, "operating"), shipped);
  await writeSeed(root, shipped);
}
