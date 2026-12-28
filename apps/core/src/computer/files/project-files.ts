// Reading one file of a project for the viewer, read-only: text, an image, or why it is not shown. A path may be
// relative to a project folder, or absolute when it lies inside one. Nothing outside the project's folders is ever
// read, also through links: the real path must stay inside the folder (`fileInSkill` does the check).
import { isAbsolute, relative, resolve } from "node:path";
import type { SkillFileContent } from "@workstation/protocol";
import { fileInSkill, viewFile } from "../../agent/skills/scan.ts";

/** `path` as a path relative to `folder`, or undefined when it points outside it. */
export function relativeTo(folder: string, path: string): string | undefined {
  const target = isAbsolute(path) ? path : resolve(folder, path);
  const rel = relative(folder, target);
  if (rel === "" || rel.startsWith("..") || isAbsolute(rel)) return undefined;
  return rel.split("\\").join("/");
}

/** The first folder that holds the file, with the file's path inside it. */
async function locate(
  folders: readonly string[],
  path: string,
): Promise<{ folder: string; rel: string; real: string } | undefined> {
  for (const folder of folders) {
    const rel = relativeTo(folder, path);
    if (rel === undefined) continue;
    const real = await fileInSkill(folder, rel);
    if (real !== undefined) return { folder, rel, real };
  }
  return undefined;
}

/** One file of a project, for display; undefined when no folder of the project holds it. */
export async function readProjectFile(
  folders: readonly string[],
  path: string,
): Promise<SkillFileContent | undefined> {
  const found = await locate(folders, path);
  return found === undefined ? undefined : viewFile(found.folder, found.rel);
}

/** The real path of a file of a project, for sending as it is; undefined when no folder of the project holds it. */
export async function projectFilePath(
  folders: readonly string[],
  path: string,
): Promise<string | undefined> {
  return (await locate(folders, path))?.real;
}
