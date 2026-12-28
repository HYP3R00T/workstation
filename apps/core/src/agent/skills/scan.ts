// Finds skills on the machine: folders with a `SKILL.md`, in the Agent Skills format Claude Code, Codex and Pi share.
// Roots are read in precedence order, nearest first (base/shared/places.ts), with the `.claude/skills` folders beside, then
// what studios bring, the owner's added folders, Workstation's own and vendor folders that are switched on. The same folder
// reached twice (by links) counts once; a later skill with a name already taken is listed as shadowed. Only
// `SKILL.md` files are read. The design note is docs/designs/agents.md
import { readdir, realpath, stat } from "node:fs/promises";
import { basename, dirname, extname, isAbsolute, join, sep } from "node:path";
import type {
  AbilityCard,
  SkillFileContent,
  SkillGroup,
  SkillInfo,
  SkillRoot,
  SkillScope,
} from "@workstation/protocol";
import { given } from "../../base/shared/given.ts";
import { ownerPlaces, projectPlaces } from "../../base/shared/places.ts";
import { type Plugin, partName, partsOf } from "../../base/shared/plugins.ts";
import { readBytes, readOpen } from "../../safety/fence/guard.ts";
import { parseFrontmatter, truthy } from "./frontmatter.ts";

/** A root to look in. */
type RootSpec = {
  path: string;
  scope: SkillScope;
  label: string;
  /** Scanned for skills; an inactive root is only counted. */
  active: boolean;
  /** Folder names directly inside it to leave out, such as another root nested in it. */
  skip?: readonly string[];
};

/** Which group a root's skills are listed under. */
export function groupOf(root: Pick<RootSpec, "label" | "scope">): SkillGroup {
  if (root.scope === "project") return "project";
  if (
    root.scope === "custom" ||
    root.scope === "studio" ||
    root.scope === "plugin"
  )
    return root.scope;
  if (root.label.startsWith("Claude")) return "claude";
  const byLabel: Record<string, SkillGroup> = {
    Workstation: "agnostic",
    "Built in": "agnostic",
    Agents: "agnostic",
    Codex: "codex",
    Gemini: "gemini",
    Pi: "pi",
    Hermes: "hermes",
  };
  return byLabel[root.label] ?? "custom";
}

/** A found skill, with the folder it lives in. */
export type FoundSkill = SkillInfo & {
  dir: string;
  /** Its text has commands Claude Code would run by itself, outside the fence (models/claude-code/own-skills.ts). */
  startsPrograms?: boolean;
};

export type SkillScan = { skills: FoundSkill[]; roots: SkillRoot[] };

/** How deep below a root skills are looked for: `root/group/skill/SKILL.md` at most. */
const MAX_DEPTH = 2;
/** A `SKILL.md` larger than this is not loaded. */
export const MAX_SKILL_BYTES = 256 * 1024;
const NAME = /^[a-z0-9][a-z0-9._-]{0,63}$/i;

const tokens = (chars: number) => Math.ceil(chars / 4);

/** A skill's description in the list is cut to this length: the list is in every prompt, the file holds the rest. */
const LISTING_MAX = 200;

/** `text` on one line, cut to `max` characters. */
export function oneLine(text: string, max = LISTING_MAX): string {
  const line = text.replace(/\s+/g, " ").trim();
  return line.length <= max ? line : `${line.slice(0, max - 1).trimEnd()}…`;
}

/**
 * One skill's line in the skills list, as `skillsList` writes it under its folder's heading: the name and what it is
 * for. The file is `<name>/SKILL.md` in that folder; a skill whose folder has another name says so.
 */
export function listingLine(
  skill: Pick<SkillInfo, "name" | "description" | "path">,
  description = skill.description,
): string {
  const folder = basename(dirname(skill.path));
  const where =
    basename(skill.path) !== "SKILL.md"
      ? ` (${folder}/${basename(skill.path)})`
      : folder === skill.name
        ? ""
        : ` (in ${folder}/)`;
  return `- ${skill.name}: ${oneLine(description)}${where}`;
}

/** The folder a skill's own folder is in: the heading its line goes under. */
export const listingRoot = (skill: Pick<SkillInfo, "path">): string =>
  dirname(dirname(skill.path));

/** The owner's choices about roots: vendor roots switched on, roots hidden, and folders added by path. */
export type RootChoices = {
  added: readonly string[];
  hidden?: readonly string[] | undefined;
  custom?: readonly string[] | undefined;
  /** Folders the owner took out of the list. */
  removed?: readonly string[] | undefined;
  /** The folders of the studios that are on. */
  studios?: readonly { path: string; label: string }[] | undefined;
};

/** Every root, nearest first. `added` are the vendor roots the owner switched on; `hidden` roots are only counted. */
export async function skillRoots(
  options: {
    folder?: string | undefined;
    userHome: string;
    workstationHome: string;
    /** The skills that ship with Workstation, the last choice for a name. */
    builtIn?: string | undefined;
  } & RootChoices,
): Promise<RootSpec[]> {
  const { userHome } = options;
  const roots: RootSpec[] = [];
  if (options.folder !== undefined)
    for (const { path, base, label } of await projectPlaces(
      "skills",
      options.folder,
      userHome,
    )) {
      roots.push({ path, scope: "project", label, active: true });
      if (label === "Project .agents")
        roots.push({
          path: join(base, ".claude", "skills"),
          scope: "project",
          label: "Project .claude",
          active: true,
        });
    }
  roots.push(
    ...ownerPlaces("skills", options.workstationHome, userHome).map(
      ({ path, label }) => ({
        path,
        scope: "user" as const,
        label,
        active: true,
      }),
    ),
    {
      path: join(userHome, ".claude", "skills"),
      scope: "user",
      label: "Claude Code",
      active: true,
      skip: ["synced"],
    },
    {
      path: join(userHome, ".pi", "agent", "skills"),
      scope: "user",
      label: "Pi",
      active: true,
    },
  );
  for (const root of options.studios ?? [])
    roots.push({ ...root, scope: "studio", active: true });
  for (const path of options.custom ?? [])
    roots.push({ path, scope: "custom", label: basename(path), active: true });
  if (options.builtIn !== undefined)
    roots.push({
      path: options.builtIn,
      scope: "user",
      label: "Built in",
      active: true,
    });
  const hidden = new Set(options.hidden ?? []);
  for (const root of roots) if (hidden.has(root.path)) root.active = false;
  for (const [path, label] of [
    [join(userHome, ".codex", "skills"), "Codex"],
    [join(userHome, ".gemini", "skills"), "Gemini"],
    [join(userHome, ".hermes", "skills"), "Hermes"],
    [join(userHome, ".claude", "skills", "synced"), "Claude synced"],
  ] as const)
    roots.push({
      path,
      scope: "other",
      label,
      active: options.added.includes(path),
    });
  const removed = new Set(options.removed ?? []);
  return roots.filter((root) => !removed.has(root.path));
}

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
 * The real path of `file` inside a skill's folder, or undefined when it is not a plain relative path to a file that
 * stays inside the folder once links are followed.
 */
export async function fileInSkill(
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

/** One file of a skill, for the read-only viewer: text, an image, or why it is not shown. */
export async function viewFile(
  dir: string,
  file: string,
): Promise<SkillFileContent | undefined> {
  const real = await fileInSkill(dir, file);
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

async function exists(path: string): Promise<boolean> {
  return (await stat(path).catch(() => undefined)) !== undefined;
}

/** The skill folders under one root: a folder with `SKILL.md` is a skill and is not looked into further. */
async function skillDirs(root: RootSpec): Promise<string[]> {
  const found: string[] = [];
  const seen = new Set<string>();
  const walk = async (dir: string, depth: number) => {
    const real = await realpath(dir).catch(() => undefined);
    if (real === undefined || seen.has(real)) return;
    seen.add(real);
    const entries = await readdir(dir).catch(() => [] as string[]);
    entries.sort((a, b) => a.localeCompare(b));
    for (const name of entries) {
      if (name.startsWith(".") || name === "node_modules") continue;
      if (depth === 0 && root.skip?.includes(name)) continue;
      const path = join(dir, name);
      // `stat` follows links, so a linked skill counts.
      const info = await stat(path).catch(() => undefined);
      if (info?.isDirectory() !== true) continue;
      if (await exists(join(path, "SKILL.md"))) found.push(path);
      else if (depth < MAX_DEPTH) await walk(path, depth + 1);
    }
  };
  await walk(root.path, 0);
  return found;
}

/** What its frontmatter says about when to use it; undefined when it says nothing. */
function cardOf(fields: Record<string, string>): AbilityCard | undefined {
  const line = (key: string) =>
    fields[key] === undefined
      ? undefined
      : oneLine(fields[key], 300) || undefined;
  const names = (fields["goes-with"] ?? "")
    .split(/[\s,]+/)
    .filter((name) => name !== "" && name.length <= 80)
    .slice(0, 10);
  const card = given({
    use: line("when-to-use") ?? line("when_to_use"),
    avoid: line("when-not-to-use"),
    with: names.length === 0 ? undefined : names,
  });
  return Object.keys(card).length === 0 ? undefined : card;
}

/** Whether its text has a command in the form that Claude Code runs before the model sees it, or anything close. */
export const startsPrograms = (text: string): boolean =>
  /!\s*`|`{3,}\s*!/.test(text);

/** Reads one skill's `SKILL.md`; a skill that cannot be used comes back with a problem. */
async function readSkill(
  dir: string,
  root: RootSpec,
  path = join(dir, "SKILL.md"),
): Promise<FoundSkill> {
  const base: FoundSkill = {
    name: basename(dir),
    description: "",
    path,
    dir,
    root: root.path,
    scope: root.scope,
    group: groupOf(root),
    ...(root.scope === "studio" ? { studio: root.label } : {}),
    bytes: 0,
    listingTokens: 0,
    modelInvocable: true,
    status: "ok",
  };
  const info = await stat(path).catch(() => undefined);
  if (info === undefined || !info.isFile())
    return { ...base, status: "problem", problem: "SKILL.md is not a file." };
  if (info.size > MAX_SKILL_BYTES)
    return {
      ...base,
      bytes: info.size,
      status: "problem",
      problem: "SKILL.md is larger than 256 KB.",
    };
  const text = await readOpen(path).catch(() => undefined);
  if (text === undefined)
    return {
      ...base,
      bytes: info.size,
      status: "problem",
      problem: "SKILL.md cannot be read.",
    };
  const parsed = parseFrontmatter(text);
  const skill = { ...base, bytes: info.size };
  if (parsed === undefined)
    return { ...skill, status: "problem", problem: "No frontmatter." };
  const name = parsed.fields.name?.trim() || skill.name;
  const description = parsed.fields.description?.trim() ?? "";
  const named = {
    ...skill,
    name,
    description,
    modelInvocable: !truthy(parsed.fields["disable-model-invocation"]),
    ...(parsed.fields.context?.trim() === "fork" ? { fork: true } : {}),
    ...given({ card: cardOf(parsed.fields) }),
    ...(startsPrograms(text) ? { startsPrograms: true } : {}),
    ...(parsed.fields.agent?.trim()
      ? { agent: parsed.fields.agent.trim() }
      : {}),
  };
  if (!NAME.test(name))
    return {
      ...named,
      status: "problem",
      problem: `"${name}" is not a valid name.`,
    };
  if (description === "")
    return { ...named, status: "problem", problem: "No description." };
  return { ...named, listingTokens: tokens(listingLine(named).length + 1) };
}

/** Scans every root in order. Inactive roots are counted but their skills are left out. */
export async function scanSkills(
  roots: readonly RootSpec[],
): Promise<SkillScan> {
  const skills: FoundSkill[] = [];
  const byReal = new Map<string, FoundSkill>();
  const byName = new Map<string, FoundSkill>();
  const rootInfo: SkillRoot[] = [];
  const seenRoots = new Set<string>();
  for (const root of roots) {
    const rootExists = await exists(root.path);
    const real = rootExists
      ? await realpath(root.path).catch(() => root.path)
      : root.path;
    // A root reached twice, such as a project folder that is also the home folder, is read once.
    const repeat = seenRoots.has(real);
    seenRoots.add(real);
    const dirs = rootExists && !repeat ? await skillDirs(root) : [];
    rootInfo.push({
      path: root.path,
      scope: root.scope,
      group: groupOf(root),
      label: root.label,
      active: root.active,
      exists: rootExists,
      count: dirs.length,
    });
    if (!root.active) continue;
    for (const dir of dirs) {
      const realDir = await realpath(dir).catch(() => dir);
      const same = byReal.get(realDir);
      if (same !== undefined) {
        same.alsoAt = [...(same.alsoAt ?? []), join(dir, "SKILL.md")];
        continue;
      }
      const skill = await readSkill(dir, root);
      byReal.set(realDir, skill);
      if (skill.status === "ok") {
        const winner = byName.get(skill.name);
        if (winner !== undefined) {
          skill.status = "shadowed";
          skill.shadowedBy = winner.path;
        } else byName.set(skill.name, skill);
      }
      skills.push(skill);
    }
  }
  return { skills, roots: rootInfo };
}

/** The skills of the plugins there are, each under its plugin's name, so that none hides another. */
export async function pluginSkills(
  plugins: readonly Plugin[],
): Promise<FoundSkill[]> {
  const all = await Promise.all(
    plugins.map(async (plugin) => {
      const { skills, commands } = await partsOf(plugin);
      const root: RootSpec = {
        path: plugin.folder,
        scope: "plugin",
        label: plugin.id,
        active: true,
      };
      const read = async (dir: string, path?: string) => {
        const found = await readSkill(dir, root, path);
        const name = partName(plugin.id, path ?? dir);
        // Claude Code's commands need neither front matter nor a description.
        const command = path !== undefined && found.bytes <= MAX_SKILL_BYTES;
        return {
          ...found,
          name,
          plugin: plugin.id,
          ...(command
            ? {
                status: "ok" as const,
                problem: undefined,
                description: found.description || name,
              }
            : {}),
        };
      };
      const found = await Promise.all([
        ...skills.map((dir) => read(dir)),
        ...commands.map((path) => read(dirname(path), path)),
      ]);
      const taken = new Set<string>();
      return found.filter(({ name }) => !taken.has(name) && taken.add(name));
    }),
  );
  return all.flat();
}

/** The files in a skill's folder, relative to it, for the Skills page. */
export async function skillFiles(dir: string, limit = 200): Promise<string[]> {
  const files: string[] = [];
  const walk = async (path: string, prefix: string, depth: number) => {
    const entries = await readdir(path, { withFileTypes: true }).catch(
      () => [],
    );
    entries.sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      if (files.length >= limit) return;
      if (entry.name.startsWith(".") || entry.name === "node_modules") continue;
      const relative = prefix === "" ? entry.name : `${prefix}/${entry.name}`;
      const full = join(path, entry.name);
      const info = await stat(full).catch(() => undefined);
      if (info?.isDirectory() === true) {
        if (depth < 4) await walk(full, relative, depth + 1);
      } else if (info?.isFile() === true) files.push(relative);
    }
  };
  await walk(dir, "", 0);
  return files;
}
