// Instruction files kept in a project's folders: `AGENTS.md`, or else `CLAUDE.md`, in the conversation's folder and
// each parent up to the repository's root, as Pi, Codex and Claude Code read them. They are read fresh for every
// request and given to the model in their own prompt section, broadest first.
import { stat } from "node:fs/promises";
import { join } from "node:path";
import type { FolderFile } from "@workstation/protocol";
import { projectDirs } from "../../base/shared/places.ts";
import { readOpen } from "../../safety/fence/guard.ts";

const NAMES = ["AGENTS.md", "CLAUDE.md"] as const;
/** A larger file is cut at this many characters. */
const MAX_CHARS = 64 * 1024;

const tokens = (chars: number) => Math.ceil(chars / 4);

/** The instruction files for a folder, the repository root's first. */
export async function folderFiles(
  folder: string,
  userHome: string,
): Promise<FolderFile[]> {
  const files: FolderFile[] = [];
  for (const dir of (await projectDirs(folder, userHome)).reverse())
    files.push(...given(await folderFile(dir)));
  return files;
}

const given = (file: FolderFile | undefined) =>
  file === undefined ? [] : [file];

/** The instruction file of one folder, if it has any. */
export async function folderFile(dir: string): Promise<FolderFile | undefined> {
  for (const name of NAMES) {
    const path = join(dir, name);
    const info = await stat(path).catch(() => undefined);
    if (info?.isFile() !== true) continue;
    const whole = await readOpen(path).catch(() => undefined);
    if (whole === undefined) continue;
    const text =
      whole.length > MAX_CHARS
        ? `${whole.slice(0, MAX_CHARS)}\n\n[cut at ${MAX_CHARS} characters]`
        : whole;
    return { path, text, tokens: tokens(text.length) };
  }
  return undefined;
}

/** The prompt section for them, or undefined when there are none. */
export function folderFilesSection(
  files: readonly FolderFile[],
): string | undefined {
  const parts = files
    .filter((file) => file.text.trim() !== "")
    .map((file) => `Instructions from ${file.path}:\n\n${file.text.trim()}`);
  return parts.length === 0 ? undefined : parts.join("\n\n");
}
