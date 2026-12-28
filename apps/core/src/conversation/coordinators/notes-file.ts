// A project's notes, as a file. The coordinator keeps a few short facts between conversations; they live in
// `notes.md` in the project's folder under the Workstation folder, where the owner can read and edit them like any
// other file. The file is the truth: Core reads it before a conversation in the project answers, and keeps a copy in
// the workspace so the notes have IDs and reach the screens. The coordinator writes it only through `admin_self`
// (remember and forget), so it needs no file tools. See docs/designs/agents.md.
import { randomUUID } from "node:crypto";
import { mkdir, rename, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import type { MemoryNote } from "@workstation/protocol";
import { readOpen } from "../../safety/fence/guard.ts";
import { folderName } from "../workspace/workstation-folder.ts";

/** The most Athena's own notes may hold, in characters: they are in her prompt on every turn. */
export const ATHENA_NOTES_LIMIT = 4000;

/** Where Athena's own notes are kept: `notes.md` in her folder (`coordinator/` in the owner's folder). */
export function athenaNotesFile(root: string): string {
  return join(root, "coordinator", "notes.md");
}

/** Where a project's notes are kept. */
export function notesFile(root: string, projectName: string): string {
  return join(root, "projects", folderName(projectName, "project"), "notes.md");
}

/** The file's text: a heading, a line on what it is, then one bullet per note (later lines of a note indented). */
export function renderNotes(
  projectName: string,
  texts: readonly string[],
  about = "What this project's coordinator keeps between conversations.",
): string {
  return [
    `# Notes: ${projectName}`,
    "",
    `${about} One note per bullet; edit or delete them freely.`,
    "",
    ...texts.map(
      (text) =>
        `- ${text
          .split("\n")
          .map((line) => line.trimEnd())
          .join("\n  ")}`,
    ),
    "",
  ].join("\n");
}

/** The notes in a file's text: each top-level bullet, with its indented lines. Anything else is not a note. */
export function parseNotes(text: string): string[] {
  const notes: string[] = [];
  let open = false;
  for (const line of text.split(/\r?\n/)) {
    const bullet = /^[-*] +(.*)$/.exec(line);
    if (bullet !== null) {
      notes.push(bullet[1] ?? "");
      open = true;
    } else if (open && /^\s+\S/.test(line)) {
      notes[notes.length - 1] += `\n${line.trim()}`;
    } else if (line.trim() !== "") {
      open = false;
    }
  }
  return notes.map((note) => note.trim()).filter((note) => note !== "");
}

/** The notes in the file at `path`; undefined when there is no such file. */
export async function readNotes(path: string): Promise<string[] | undefined> {
  try {
    return parseNotes(await readOpen(path));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw error;
  }
}

/** Writes the file whole, through a temporary one so a reader never sees half of it. */
export async function writeNotes(
  path: string,
  projectName: string,
  texts: readonly string[],
  about?: string,
): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  const temporary = `${path}.${randomUUID()}.tmp`;
  await writeFile(temporary, renderNotes(projectName, texts, about), "utf8");
  await rename(temporary, path);
}

/**
 * Core's copy of a project's notes after the file was read: a note whose text is unchanged keeps its ID and time, a
 * new or reworded one gets new ones. Undefined when the copy already says what the file says.
 */
export function notesFrom(
  have: readonly MemoryNote[],
  texts: readonly string[],
  scope: string,
  newId: () => string,
  now: number,
): MemoryNote[] | undefined {
  if (
    have.length === texts.length &&
    have.every((note, index) => note.text === texts[index])
  )
    return undefined;
  const left = [...have];
  return texts.map((text) => {
    const at = left.findIndex((note) => note.text === text);
    if (at >= 0) return left.splice(at, 1)[0] as MemoryNote;
    return { id: newId(), scope, text, at: now, from: "file" };
  });
}
