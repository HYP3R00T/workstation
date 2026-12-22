// Finding studios: a folder with a studio.json, in each folder Core looks in or one level down.

import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { AbilityCard } from "@workstation/protocol";
import { STUDIO_API, type StudioManifest } from "@workstation/studio-api";
import { z } from "zod";
import { findOnPath } from "../machine/commands.ts";
import { messageOf } from "../shared/errors.ts";

const Manifest = z.object({
  id: z
    .string()
    .regex(/^[a-z][a-z0-9-]{0,39}$/, "lower-case letters, digits and dashes"),
  name: z.string().min(1).max(80),
  description: z.string().max(400).optional(),
  card: AbilityCard.optional(),
  version: z.string().max(40).optional(),
  api: z
    .number({
      error: `give the studio API it is written for, now ${STUDIO_API}`,
    })
    .int()
    .positive(),
  core: z.string().optional(),
  web: z.string().optional(),
  programs: z
    .array(z.string().regex(/^[\w.+-]+$/, "a program's name, without a path"))
    .max(30)
    .optional(),
});

/** A studio folder: its studio.json and which of its programs are not installed, or why that cannot be read. */
export type FoundStudio = { folder: string } & (
  | { manifest: StudioManifest; missing: string[]; error?: never }
  | { error: string; manifest?: never; missing?: never }
);

/** The studio in `folder`, or undefined when it has no studio.json. */
export async function readStudio(
  folder: string,
): Promise<FoundStudio | undefined> {
  let text: string;
  try {
    text = await readFile(join(folder, "studio.json"), "utf8");
  } catch {
    return undefined;
  }
  try {
    const parsed = Manifest.parse(JSON.parse(text));
    const manifest = Object.fromEntries(
      Object.entries(parsed).filter(([, item]) => item !== undefined),
    ) as StudioManifest;
    return { folder, manifest, missing: await missingOf(manifest) };
  } catch (error) {
    const why =
      error instanceof z.ZodError
        ? error.issues
            .map((issue) => `${issue.path.join(".")}: ${issue.message}`)
            .join("; ")
        : messageOf(error);
    return { folder, error: `Its studio.json cannot be read: ${why}` };
  }
}

async function missingOf({ programs = [] }: StudioManifest): Promise<string[]> {
  const found = await Promise.all(programs.map((name) => findOnPath(name)));
  return programs.filter((_name, index) => found[index] === undefined);
}

/** Why this Workstation cannot run the studio, when it is written for another version of the studio API. */
export function apiMisfit({ api }: StudioManifest): string | undefined {
  if (api === STUDIO_API) return undefined;
  return api > STUDIO_API
    ? `It needs studio API ${api}, and this Workstation has ${STUDIO_API}. Update Workstation.`
    : `It is written for studio API ${api}, and this Workstation has ${STUDIO_API}. Update the studio.`;
}

/** Every studio in `parents`: each may be a studio itself, or hold studio folders. The first of an ID wins. */
export async function findStudios(
  parents: readonly string[],
): Promise<FoundStudio[]> {
  const found = new Map<string, FoundStudio>();
  for (const parent of parents) {
    const names = await readdir(parent).catch(() => []);
    for (const folder of [
      parent,
      ...names.sort().map((name) => join(parent, name)),
    ]) {
      const studio = await readStudio(folder);
      if (studio === undefined) continue;
      const key = studio.manifest?.id ?? studio.folder;
      if (!found.has(key)) found.set(key, studio);
    }
  }
  return [...found.values()];
}
