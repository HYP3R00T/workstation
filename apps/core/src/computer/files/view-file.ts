// One file of a folder, such as a project's or a skill's, for the read-only viewer. Links are followed, and nothing
// outside the folder is read.
import { realpath, stat } from "node:fs/promises";
import { extname, isAbsolute, join, sep } from "node:path";
import type { SkillFileContent } from "@workstation/protocol";
import { readBytes } from "../../safety/fence/guard.ts";

/** A text file larger than this is not shown. */
const MAX_VIEW_BYTES = 512 * 1024;
/** An image larger than this is not shown. */
const MAX_IMAGE_BYTES = 2 * 1024 * 1024;
const IMAGES: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
};

/**
 * The real path of `file` inside a folder, or undefined when it is not a plain relative path to a file that
 * stays inside the folder once links are followed.
 */
export async function fileInside(
  dir: string,
  file: string,
): Promise<string | undefined> {
  if (file === "" || isAbsolute(file) || file.split(/[\\/]/).includes(".."))
    return undefined;
  const base = await realpath(dir).catch(() => undefined);
  const real = await realpath(join(dir, file)).catch(() => undefined);
  if (base === undefined || real === undefined) return undefined;
  if (real !== base && !real.startsWith(base + sep)) return undefined;
  const info = await stat(real).catch(() => undefined);
  return info?.isFile() === true ? real : undefined;
}

/** One file of a folder, for the read-only viewer: text, an image, or why it is not shown. */
export async function viewFile(
  dir: string,
  file: string,
): Promise<SkillFileContent | undefined> {
  const real = await fileInside(dir, file);
  if (real === undefined) return undefined;
  const { size } = await stat(real);
  const type = IMAGES[extname(real).toLowerCase()];
  if (type !== undefined) {
    if (size > MAX_IMAGE_BYTES) return { file, bytes: size, kind: "large" };
    const data = await readBytes(real);
    return {
      file,
      bytes: size,
      kind: "image",
      dataUrl: `data:${type};base64,${data.toString("base64")}`,
    };
  }
  if (size > MAX_VIEW_BYTES) return { file, bytes: size, kind: "large" };
  const data = await readBytes(real);
  if (data.includes(0)) return { file, bytes: size, kind: "binary" };
  return { file, bytes: size, kind: "text", text: data.toString("utf8") };
}
