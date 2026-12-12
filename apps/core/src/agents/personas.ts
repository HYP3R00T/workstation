// Personas as files: `personas/<name>.md` with `name`, `description`, `avatar`, `color` and `tone` in the frontmatter
// and the voice instructions as the body. Looked for in a project's `.workstation/personas` (and its parents up to the
// repository's root), then the owner's `~/.workstation/personas`. The design note is
// docs/discovery/agents-personas-and-project-coordinator.md, section 4.1.
import { readdir, readFile, stat } from "node:fs/promises";
import { basename, join } from "node:path";
import type { PersonaDef } from "@workstation/protocol";
import { parseFrontmatter } from "../skills/frontmatter.ts";
import { projectDirs } from "../skills/scan.ts";

const NAME = /^[a-z0-9][a-z0-9._-]{0,63}$/i;
export const TONES: Record<string, string> = {
  concise: "Keep your answers short and to the point. Skip preamble.",
  friendly: "Talk in a warm, relaxed and encouraging way.",
  formal: "Talk in a precise, professional and measured way.",
};

export async function personaRoots(options: {
  folder?: string | undefined;
  userHome: string;
  workstationHome: string;
}): Promise<{ path: string; scope: "project" | "user"; editable: boolean }[]> {
  const roots: {
    path: string;
    scope: "project" | "user";
    editable: boolean;
  }[] = [];
  if (options.folder !== undefined)
    for (const dir of await projectDirs(options.folder, options.userHome))
      roots.push({
        path: join(dir, ".workstation", "personas"),
        scope: "project",
        editable: true,
      });
  roots.push({
    path: join(options.workstationHome, "personas"),
    scope: "user",
    editable: true,
  });
  return roots;
}

export async function scanPersonas(
  roots: Awaited<ReturnType<typeof personaRoots>>,
): Promise<PersonaDef[]> {
  const found: PersonaDef[] = [];
  const byName = new Map<string, PersonaDef>();
  for (const root of roots) {
    const files = (await readdir(root.path).catch(() => [] as string[]))
      .filter((file) => file.endsWith(".md") && !file.startsWith("."))
      .sort();
    for (const file of files) {
      const path = join(root.path, file);
      if (!(await stat(path).catch(() => undefined))?.isFile()) continue;
      const text = await readFile(path, "utf8").catch(() => undefined);
      const parsed = text === undefined ? undefined : parseFrontmatter(text);
      const name = parsed?.fields.name?.trim();
      if (parsed === undefined || name === undefined || name === "") continue;
      const persona: PersonaDef = {
        name,
        description: parsed.fields.description?.trim() ?? "",
        ...(parsed.fields.avatar?.trim()
          ? { avatar: parsed.fields.avatar.trim() }
          : {}),
        ...(parsed.fields.color?.trim()
          ? { color: parsed.fields.color.trim() }
          : {}),
        ...(parsed.fields.tone?.trim()
          ? { tone: parsed.fields.tone.trim() }
          : {}),
        instructions: parsed.body.trim(),
        path,
        scope: root.scope,
        editable: root.editable,
        status: "ok",
      };
      if (!NAME.test(name) || basename(file, ".md") === "")
        persona.status = "problem";
      if (!NAME.test(name)) persona.problem = `"${name}" is not a valid name.`;
      else if (persona.description === "") {
        persona.status = "problem";
        persona.problem = "No description.";
      } else {
        const winner = byName.get(name);
        if (winner !== undefined) {
          persona.status = "shadowed";
          persona.shadowedBy = winner.path;
        } else byName.set(name, persona);
      }
      found.push(persona);
    }
  }
  return found;
}

/** How a persona reads in an agent's task: who it speaks as, its tone, then its own words. */
export function personaText(persona: PersonaDef): string {
  return [
    `You speak as ${persona.name}. Always call yourself ${persona.name}.`,
    ...(persona.tone !== undefined && TONES[persona.tone] !== undefined
      ? [TONES[persona.tone] as string]
      : []),
    ...(persona.instructions === "" ? [] : [persona.instructions]),
  ].join("\n");
}
