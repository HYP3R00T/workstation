// Finds agent definitions on the machine: `*.md` files with `name` and `description` in their frontmatter, as Claude
// Code reads them. Roots are read nearest first: a project's `.agents/agents` (from its folder up to the repository's
// root), then the owner's `~/.agents/agents`, then the read-only extras, each switchable off in Advanced: a project's
// and the owner's `.claude/agents`, and the `agents` folders of plugins found under `~/.claude/plugins`. A file
// without a `name` is documentation, as in Claude Code; a later definition with a name already taken is listed as
// shadowed. The design note is docs/discovery/agents-registry-and-modes.md.

import { readdir, readFile, realpath, stat } from "node:fs/promises";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";
import type {
  AgentDef,
  AgentDefRole,
  AgentDefRoot,
  AgentDefScope,
} from "@workstation/protocol";
import { parseFrontmatter } from "../skills/frontmatter.ts";
import { projectDirs } from "../skills/scan.ts";

export type AgentRoot = {
  path: string;
  scope: AgentDefScope;
  label: string;
  editable: boolean;
  /** A read-only extra that Advanced can switch off. */
  extra: boolean;
  /** Added by the owner by path. */
  custom?: boolean;
  /** Hidden by the owner: counted, not scanned. */
  hidden?: boolean;
};

export type AgentScan = { agents: AgentDef[]; roots: AgentDefRoot[] };

/** Which read-only extras are scanned; both on unless Advanced switches them off. */
export type AgentSources = { claude?: boolean; plugins?: boolean };

/** A definition larger than this is not loaded. */
export const MAX_AGENT_BYTES = 128 * 1024;
const NAME = /^[a-z0-9][a-z0-9._-]{0,63}$/i;
const tokens = (chars: number) => Math.ceil(chars / 4);

/** One definition's line in the agents list the model gets. */
export function agentLine(
  agent: Pick<AgentDef, "name" | "description">,
): string {
  return `- ${agent.name}: ${agent.description.replace(/\s+/g, " ").trim()}`;
}

/** A list written as `a, b` or as YAML lines `- a`, as the loose frontmatter reader joins them. */
export function listOf(value: string | undefined): string[] | undefined {
  if (value === undefined) return undefined;
  const items = value
    .replace(/^\[|\]$/g, "")
    .split(/\s*,\s*|\s+-\s+|^-\s+/)
    .map((item) => item.trim().replace(/^["']|["']$/g, ""))
    .filter((item) => item !== "");
  return items.length === 0 ? undefined : items;
}

async function exists(path: string): Promise<boolean> {
  return (await stat(path).catch(() => undefined)) !== undefined;
}

/** `agents` folders of installed plugins: `plugins/marketplaces/<name>/agents` and `plugins/cache/<m>/<name>/<v>/agents`. */
async function pluginRoots(userHome: string): Promise<AgentRoot[]> {
  const base = join(userHome, ".claude", "plugins");
  const roots: AgentRoot[] = [];
  const dirs = async (path: string) =>
    (await readdir(path, { withFileTypes: true }).catch(() => []))
      .filter((entry) => entry.isDirectory() && !entry.name.startsWith("."))
      .map((entry) => join(path, entry.name))
      .sort();
  // The marketplace checkout is enough: the cache holds the same files by version.
  for (const dir of await dirs(join(base, "marketplaces")))
    roots.push({
      path: join(dir, "agents"),
      scope: "plugin",
      label: basename(dir),
      editable: false,
      extra: true,
    });
  return roots;
}

/** The folder Workstation's own profiles are in: Athena, the coordinator, the worker and the coding agents. */
export const BUILTIN_AGENTS = fileURLToPath(
  new URL("../profiles/", import.meta.url),
).replace(/\/$/, "");

/** The folder the owner's own agents are written to, and read from first after a project's. */
export const userAgentsFolder = (userHome: string): string =>
  join(userHome, ".agents", "agents");

/** Every root, nearest first. */
export async function agentRoots(options: {
  folder?: string | undefined;
  userHome: string;
  sources?: AgentSources | undefined;
  /** Folders the owner added, read last. */
  custom?: readonly string[] | undefined;
  /** Folders the owner switched off. */
  hidden?: readonly string[] | undefined;
  /** Folders the owner took out of the list. */
  removed?: readonly string[] | undefined;
}): Promise<AgentRoot[]> {
  const { userHome } = options;
  const claude = options.sources?.claude !== false;
  const plugins = options.sources?.plugins !== false;
  const dirs =
    options.folder === undefined
      ? []
      : await projectDirs(options.folder, userHome);
  const roots: AgentRoot[] = [];
  for (const dir of dirs)
    roots.push({
      path: join(dir, ".agents", "agents"),
      scope: "project",
      label: "Project .agents",
      editable: false,
      extra: false,
    });
  roots.push({
    path: userAgentsFolder(userHome),
    scope: "user",
    label: "Your .agents",
    editable: true,
    extra: false,
  });
  if (claude) {
    for (const dir of dirs)
      roots.push({
        path: join(dir, ".claude", "agents"),
        scope: "project",
        label: "Project .claude",
        editable: false,
        extra: true,
      });
    roots.push({
      path: join(userHome, ".claude", "agents"),
      scope: "user",
      label: "Claude Code",
      editable: false,
      extra: true,
    });
  }
  if (plugins) roots.push(...(await pluginRoots(userHome)));
  for (const path of options.custom ?? [])
    roots.push({
      path,
      scope: "custom",
      label: basename(path),
      editable: false,
      extra: false,
      custom: true,
    });
  const hidden = new Set(options.hidden ?? []);
  const removed = new Set(options.removed ?? []);
  return [
    ...roots
      .filter((root) => !removed.has(root.path))
      .map((root) =>
        hidden.has(root.path) ? { ...root, hidden: true } : root,
      ),
    // Workstation's own profiles come last, so a file of the same name in any folder above replaces one.
    {
      path: BUILTIN_AGENTS,
      scope: "builtin" as const,
      label: "Workstation",
      editable: false,
      extra: false,
    },
  ];
}

/** The `.md` files under a root, one level of subfolders deep (Claude Code reads them recursively; this stops early). */
async function agentFiles(root: string): Promise<string[]> {
  const found: string[] = [];
  const walk = async (dir: string, depth: number) => {
    const entries = (await readdir(dir, { withFileTypes: true }).catch(
      () => [],
    )) as import("node:fs").Dirent[];
    entries.sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      if (entry.name.startsWith(".") || entry.name === "node_modules") continue;
      const path = join(dir, entry.name);
      const info = await stat(path).catch(() => undefined);
      if (info?.isDirectory() && depth < 2) await walk(path, depth + 1);
      else if (info?.isFile() && entry.name.endsWith(".md")) found.push(path);
    }
  };
  await walk(root, 0);
  return found;
}

/** Reads one file; `undefined` for documentation kept beside the agents (no frontmatter or no name). */
async function readAgent(
  path: string,
  root: AgentRoot,
): Promise<AgentDef | undefined> {
  const info = await stat(path).catch(() => undefined);
  if (info === undefined || !info.isFile()) return undefined;
  const base = {
    name: basename(path, ".md"),
    description: "",
    path,
    root: root.path,
    label: root.label,
    scope: root.scope,
    editable: root.editable,
    role: "worker" as AgentDefRole,
    bytes: info.size,
    instructions: "",
    listingTokens: 0,
    status: "ok" as const,
  };
  if (info.size > MAX_AGENT_BYTES)
    return {
      ...base,
      status: "problem",
      problem: "The file is larger than 128 KB.",
    };
  const text = await readFile(path, "utf8").catch(() => undefined);
  if (text === undefined)
    return { ...base, status: "problem", problem: "The file cannot be read." };
  const parsed = parseFrontmatter(text);
  const fieldName = parsed?.fields.name?.trim();
  if (parsed === undefined || fieldName === undefined || fieldName === "")
    return undefined;
  const description = parsed.fields.description?.trim() ?? "";
  const maxTurns = Number(parsed.fields.maxTurns);
  const field = (name: string) => {
    const value = parsed.fields[name]?.trim();
    return value === undefined || value === "" ? undefined : value;
  };
  const wanted = field("mode")?.toLowerCase();
  const mode = wanted === "be" || wanted === "ask" ? wanted : undefined;
  const agent: AgentDef = {
    ...base,
    name: fieldName,
    description,
    instructions: parsed.body.trim(),
    role:
      parsed.fields.role?.trim() === "coordinator" ? "coordinator" : "worker",
    ...(listOf(parsed.fields.tools) === undefined
      ? {}
      : { tools: listOf(parsed.fields.tools) as string[] }),
    ...(listOf(parsed.fields.disallowedTools) === undefined
      ? {}
      : { disallowedTools: listOf(parsed.fields.disallowedTools) as string[] }),
    ...(listOf(parsed.fields.on) === undefined
      ? {}
      : { on: listOf(parsed.fields.on) as string[] }),
    ...(listOf(parsed.fields.off) === undefined
      ? {}
      : { off: listOf(parsed.fields.off) as string[] }),
    ...(parsed.fields.model === undefined
      ? {}
      : { model: parsed.fields.model.trim() }),
    ...(listOf(parsed.fields.skills) === undefined
      ? {}
      : { skills: listOf(parsed.fields.skills) as string[] }),
    ...(mode === undefined ? {} : { mode }),
    ...(field("tone") === undefined ? {} : { tone: field("tone") as string }),
    ...(field("avatar") === undefined
      ? {}
      : { avatar: field("avatar") as string }),
    ...(field("color") === undefined
      ? {}
      : { color: field("color") as string }),
    ...(listOf(parsed.fields.agents) === undefined
      ? {}
      : { agents: listOf(parsed.fields.agents) as string[] }),
    ...(field("workers") === undefined
      ? {}
      : { workers: field("workers") as string }),
    ...(field("runs_on") === undefined
      ? {}
      : { runsOn: field("runs_on") as string }),
    ...(listOf(parsed.fields.backends) === undefined
      ? {}
      : { backends: listOf(parsed.fields.backends) as string[] }),
    ...(Number.isInteger(maxTurns) && maxTurns > 0 ? { maxTurns } : {}),
  };
  if (!NAME.test(fieldName))
    return {
      ...agent,
      status: "problem",
      problem: `"${fieldName}" is not a valid name.`,
    };
  if (description === "")
    return { ...agent, status: "problem", problem: "No description." };
  return { ...agent, listingTokens: tokens(agentLine(agent).length + 1) };
}

/** Scans every root in order. */
export async function scanAgents(
  roots: readonly AgentRoot[],
): Promise<AgentScan> {
  const agents: AgentDef[] = [];
  const byName = new Map<string, AgentDef>();
  const rootInfo: AgentDefRoot[] = [];
  const seenFiles = new Set<string>();
  for (const root of roots) {
    const rootExists = await exists(root.path);
    const files = rootExists ? await agentFiles(root.path) : [];
    let count = 0;
    for (const file of files) {
      const real = await realpath(file).catch(() => file);
      // The same file reached twice, by links or nested roots, counts once.
      if (seenFiles.has(real)) continue;
      seenFiles.add(real);
      const agent = await readAgent(file, root);
      if (agent === undefined) continue;
      count++;
      if (root.hidden === true) continue;
      if (agent.status === "ok") {
        const winner = byName.get(agent.name);
        if (winner !== undefined) {
          agent.status = "shadowed";
          agent.shadowedBy = winner.path;
        } else byName.set(agent.name, agent);
      }
      agents.push(agent);
    }
    // Workstation's own folder is not one the owner manages, so it is not listed among the folders.
    if (root.scope === "builtin") continue;
    rootInfo.push({
      path: root.path,
      scope: root.scope,
      label: root.label,
      extra: root.extra,
      exists: rootExists,
      active: root.hidden !== true,
      custom: root.custom === true,
      count,
    });
  }
  return { agents, roots: rootInfo };
}
