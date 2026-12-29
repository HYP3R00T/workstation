// A new studio: a copy of the template under the name the person gave it.

import { cp, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { StudioManifest } from "@workstation/studio-api";
import { readStudio } from "../manifest.ts";

const TEMPLATE = fileURLToPath(new URL("../template", import.meta.url));

/** A folder-safe id from a name: "Video editor" is `video-editor`. */
export function studioId(name: string): string {
  const id = name
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  return (/^[a-z]/.test(id) ? id : `studio-${id}`)
    .slice(0, 40)
    .replace(/-$/, "");
}

/** Copies the template to `folder`, which must not exist. Its studio.json comes last: no look finds half a studio. */
export async function copyTemplate(
  folder: string,
  named: Pick<StudioManifest, "id" | "name" | "description">,
): Promise<void> {
  const manifest = (await readStudio(TEMPLATE))?.manifest;
  const file = join(TEMPLATE, "studio.json");
  await cp(TEMPLATE, folder, {
    recursive: true,
    errorOnExist: true,
    force: false,
    filter: (path) => path !== file,
  });
  await writeFile(
    join(folder, "studio.json"),
    `${JSON.stringify(
      {
        ...manifest,
        ...named,
        // Its widget is called what the studio is.
        widgets: manifest?.widgets?.map((widget) => ({
          ...widget,
          title: named.name,
        })),
      },
      null,
      2,
    )}\n`,
  );
}
