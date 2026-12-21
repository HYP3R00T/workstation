// The global coordinator's own folder, `coordinator/` in the Workstation folder: the hand-written parts of who she is,
// kept as files the owner can open, edit and version, and that Workstation's upgrades never overwrite.
//
//   persona.md     her name (frontmatter) and her voice, personality and focus, one `## ` section each
//   operating.md   how she works: a copy of the built-in profile (profiles/athena.md), frontmatter and all
//   notes.md       the facts she keeps, one bullet each, in her prompt on every turn (src/conversation/notes-file.ts)
//   topics/*.md    details she reads when a task needs them
//
// The folder is a git repository: Core commits every change, its own and anyone else's, so each edit has history and
// can be reverted. The files are the truth; Core keeps a copy in the workspace and reads them before she answers.
// A project's Lead has one such file, `lead.md` beside the project's notes. See docs/discovery/coordinator-files.md.
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { mkdir, readFile, rename, stat, writeFile } from "node:fs/promises";
import { dirname, join, relative, resolve, sep } from "node:path";
import { promisify } from "node:util";
import type {
  CoordinatorProfile,
  InstructionSection,
} from "@workstation/protocol";
import { profileFile } from "../profiles/profiles.ts";
import { parseFrontmatter } from "../skills/frontmatter.ts";
import { folderName } from "./folders.ts";

const run = promisify(execFile);

/** Her folder in the Workstation folder. */
export function coordinatorFolder(root: string): string {
  return join(root, "coordinator");
}

export type CoordinatorFileName = "persona" | "operating" | "notes";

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

/** Where Core records what it seeded the folder from: the built-in operating file's hash. */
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
    return await readFile(path, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw error;
  }
}

/** Writes a file whole, through a temporary one so a reader never sees half of it. */
export async function writeText(path: string, text: string): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  const temporary = `${path}.${process.pid}.tmp`;
  await writeFile(temporary, text, "utf8");
  await rename(temporary, path);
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

// ---- Git

/** One git command at a time per folder, so two commits never race for the index. */
const queues = new Map<string, Promise<unknown>>();

function serial<T>(folder: string, work: () => Promise<T>): Promise<T> {
  const before = queues.get(folder) ?? Promise.resolve();
  const next = before.then(work, work);
  queues.set(
    folder,
    next.catch(() => {}),
  );
  return next;
}

const git = (folder: string, args: readonly string[]) =>
  run(
    "git",
    [
      "-C",
      folder,
      "-c",
      "user.name=Workstation",
      "-c",
      "user.email=workstation@localhost",
      "-c",
      "commit.gpgsign=false",
      ...args,
    ],
    { timeout: 15_000 },
  );

/**
 * Commits whatever changed in the folder with a one-line message; returns whether it made a commit. Makes the folder a
 * repository first when it is not one. Never throws: a machine without git keeps the files without history.
 */
export function commitFolder(
  folder: string,
  message: string,
): Promise<boolean> {
  return serial(folder, async () => {
    try {
      if (!(await exists(join(folder, ".git"))))
        await git(folder, ["init", "-q"]);
      const { stdout } = await git(folder, ["status", "--porcelain"]);
      if (stdout.trim() === "") return false;
      await git(folder, ["add", "-A"]);
      await git(folder, ["commit", "-q", "--no-verify", "-m", message]);
      return true;
    } catch {
      return false;
    }
  });
}

// ---- Setting the folder up

export type Seed = {
  profile: CoordinatorProfile;
};

/**
 * Makes her folder when it is missing, once, from what Core kept before (2026-12-21): persona.md from her name and
 * the owner's instructions for her, operating.md from the built-in profile, notes.md moved from the top of the
 * Workstation folder, and topics/. A file that is already there is left alone, so this can run on every start; the
 * one exception is an operating.md nobody has changed since it was made, which follows the built-in file when that
 * changes. Returns what it did, as a commit message, or undefined when it did nothing.
 */
export async function ensureCoordinatorFolder(
  root: string,
  seed: Seed,
): Promise<string | undefined> {
  const folder = coordinatorFolder(root);
  const fresh = !(await exists(folder));
  await mkdir(join(folder, "topics"), { recursive: true });
  const persona = coordinatorFile(root, "persona");
  if (!(await exists(persona)))
    await writeText(persona, renderPersona(seed.profile));
  const operating = coordinatorFile(root, "operating");
  let followed = false;
  const current = await readText(operating);
  if (current === undefined) {
    const shipped = builtinOperating();
    await writeText(operating, shipped);
    await writeSeed(root, hashOf(shipped));
  } else {
    const seeded = await seedOf(root);
    if (
      seeded !== undefined &&
      hashOf(current) === seeded &&
      seeded !== hashOf(builtinOperating())
    ) {
      await resetOperating(root);
      followed = true;
    }
  }
  const notes = coordinatorFile(root, "notes");
  const oldNotes = join(root, "notes.md");
  if (!(await exists(notes)) && (await exists(oldNotes)))
    await rename(oldNotes, notes);
  const topics = join(folder, "topics", "README.md");
  if (!(await exists(topics)))
    await writeText(
      topics,
      "# Topics\n\nOne file per subject, read when a task needs it: details too long for notes.md.\n",
    );
  if (fresh) return "Set up from what Workstation kept";
  if (followed) return "operating.md follows Workstation's new version";
  return undefined;
}

/** The hash of the built-in operating file operating.md was made from, when Core recorded one. */
async function seedOf(root: string): Promise<string | undefined> {
  const text = await readText(join(coordinatorFolder(root), SEED_FILE));
  if (text === undefined) return undefined;
  try {
    return (JSON.parse(text) as { operating?: string }).operating;
  } catch {
    return undefined;
  }
}

async function writeSeed(root: string, operating: string): Promise<void> {
  await writeText(
    join(coordinatorFolder(root), SEED_FILE),
    `${JSON.stringify({ operating }, null, 2)}\n`,
  );
}

/** Whether the built-in operating file changed since operating.md was made from it. */
export async function operatingOutdated(root: string): Promise<boolean> {
  const seeded = await seedOf(root);
  return seeded !== undefined && seeded !== hashOf(builtinOperating());
}

/** Replaces operating.md with the built-in file as it ships now; the old one stays in the folder's history. */
export async function resetOperating(root: string): Promise<void> {
  const shipped = builtinOperating();
  await writeText(coordinatorFile(root, "operating"), shipped);
  await writeSeed(root, hashOf(shipped));
}
