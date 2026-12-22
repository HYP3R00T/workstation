// A studio's studio.json.

import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { StudioManifest } from "@workstation/studio-api";
import { z } from "zod";

const Manifest = z.object({
  id: z
    .string()
    .regex(/^[a-z][a-z0-9-]{0,39}$/, "lower-case letters, digits and dashes"),
  name: z.string().min(1).max(80),
  description: z.string().max(400).optional(),
  version: z.string().max(40).optional(),
  workstation: z.string().optional(),
  core: z.string().optional(),
  web: z.string().optional(),
});

export async function readManifest(
  folder: string,
): Promise<StudioManifest | undefined> {
  let text: string;
  try {
    text = await readFile(join(folder, "studio.json"), "utf8");
  } catch {
    return undefined;
  }
  try {
    const parsed = Manifest.parse(JSON.parse(text));
    const strip = <T extends object>(value: T) =>
      Object.fromEntries(
        Object.entries(value).filter(([, item]) => item !== undefined),
      ) as T;
    return strip(parsed) as StudioManifest;
  } catch {
    return undefined;
  }
}
