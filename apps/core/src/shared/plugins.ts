// Claude Code's plugins, for both programs: where one is and what it holds. Claude Code installs them and says which
// there are; Workstation reads their files where they are and keeps no copy. A plugin is on or off as a whole, at each
// level, under a name beside the tools' switches. See docs/designs/abilities.md.
import type { Dirent } from "node:fs";
import { readdir, readFile, stat } from "node:fs/promises";
import { basename, join, resolve, sep } from "node:path";
import { type Switches, switchAt } from "./switches.ts";

export type Plugin = {
  /** As name@marketplace. */
  id: string;
  folder: string;
};
/** The plugins that are on in Claude Code itself. */
export type Plugins = () => Promise<readonly Plugin[]>;

type Levels = {
  defaults?: Switches | undefined;
  project?: Switches | undefined;
  conversation?: Switches | undefined;
};

export const pluginKey = (id: string): string => `plugin:${id}`;
/** The name its parts go by, before their own: `name:skill`. */
export const pluginName = (id: string): string => id.split("@")[0] ?? id;

/** Whether a plugin is on, and which level said so. */
export const pluginSwitch = <Source extends string>(
  id: string,
  levels: Levels,
  source: Source,
) => switchAt(pluginKey(id), levels, true, source);

type Servers = Record<string, unknown>;
export type PluginParts = {
  /** Folders with a `SKILL.md`. */
  skills: string[];
  /** Files that are skills called by name. */
  commands: string[];
  /** Folders and files of agents. */
  agents: string[];
  servers: Servers;
  /** The moments its hooks act at, with how many there are at each. */
  hooks: Record<string, number>;
};

type Manifest = Partial<
  Record<"skills" | "commands" | "agents" | "mcpServers" | "hooks", unknown>
>;

const record = (value: unknown): Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};

async function json(path: string): Promise<Record<string, unknown>> {
  try {
    return record(JSON.parse(await readFile(path, "utf8")));
  } catch {
    return {};
  }
}

const isFile = async (path: string) =>
  (await stat(path).catch(() => undefined))?.isFile() === true;
const isFolder = async (path: string) =>
  (await stat(path).catch(() => undefined))?.isDirectory() === true;

/** The paths a manifest names, which stay inside the plugin. */
function named(folder: string, value: unknown): string[] {
  const list = Array.isArray(value) ? value : [value];
  return list
    .filter((item): item is string => typeof item === "string")
    .map((item) => resolve(folder, item))
    .filter((path) => path === folder || path.startsWith(folder + sep));
}

async function markdownIn(path: string, deep = 2): Promise<string[]> {
  if (path.endsWith(".md")) return (await isFile(path)) ? [path] : [];
  const entries: Dirent[] = await readdir(path, { withFileTypes: true }).catch(
    () => [],
  );
  const found = await Promise.all(
    entries
      .toSorted((a, b) => a.name.localeCompare(b.name))
      .map((entry) =>
        entry.isDirectory()
          ? deep > 0
            ? markdownIn(join(path, entry.name), deep - 1)
            : []
          : entry.name.endsWith(".md")
            ? [join(path, entry.name)]
            : [],
      ),
  );
  return found.flat();
}

async function skillsIn(path: string): Promise<string[]> {
  if (await isFile(join(path, "SKILL.md"))) return [path];
  const names = (await readdir(path).catch(() => [])).sort();
  const found = await Promise.all(
    names.map(async (name) =>
      (await isFile(join(path, name, "SKILL.md"))) ? [join(path, name)] : [],
    ),
  );
  return found.flat();
}

/** An object in the manifest, or a file it names, or the usual file. */
async function settingsOf(
  folder: string,
  value: unknown,
  usual: string,
): Promise<Record<string, unknown>> {
  const files = [join(folder, usual), ...named(folder, value)];
  const all = await Promise.all(files.map(json));
  return Object.assign({}, ...all, record(value));
}

const unique = (paths: string[]) => [...new Set(paths)];

/** What a plugin holds, in the places Claude Code looks. */
export async function partsOf({
  folder,
}: Pick<Plugin, "folder">): Promise<PluginParts> {
  const manifest: Manifest = await json(
    join(folder, ".claude-plugin", "plugin.json"),
  );
  const own = join(folder, "skills");
  const more = named(folder, manifest.skills);
  const skillPlaces =
    (await isFolder(own)) || more.length > 0 ? [own, ...more] : [folder];
  const [skills, commands, agents, servers, hooks] = await Promise.all([
    Promise.all(skillPlaces.map(skillsIn)),
    Promise.all(
      (manifest.commands === undefined
        ? [join(folder, "commands")]
        : named(folder, manifest.commands)
      ).map((path) => markdownIn(path)),
    ),
    Promise.all(
      (manifest.agents === undefined
        ? [join(folder, "agents")]
        : named(folder, manifest.agents)
      ).map((path) => markdownIn(path)),
    ),
    settingsOf(folder, manifest.mcpServers, ".mcp.json"),
    settingsOf(folder, manifest.hooks, join("hooks", "hooks.json")),
  ]);
  return {
    skills: unique(skills.flat()),
    commands: unique(commands.flat()),
    agents: unique(agents.flat()),
    servers: Object.fromEntries(
      Object.entries(
        "mcpServers" in servers ? record(servers.mcpServers) : servers,
      ).filter(([, entry]) => {
        // Some name a service and leave its address for the owner to fill in.
        const { url, command } = record(entry);
        return Boolean(url) || Boolean(command);
      }),
    ),
    hooks: countHooks("hooks" in hooks ? hooks.hooks : hooks),
  };
}

/** How many hooks there are at each moment, in the shape Claude Code's settings have. */
export function countHooks(hooks: unknown): Record<string, number> {
  return Object.fromEntries(
    Object.entries(record(hooks)).flatMap(([event, groups]) => {
      const count = (Array.isArray(groups) ? groups : []).reduce(
        (sum: number, group) => {
          const list = record(group).hooks;
          return sum + (Array.isArray(list) ? list.length : 0);
        },
        0,
      );
      return count === 0 ? [] : [[event, count]];
    }),
  );
}

/** What a part is called: a skill's folder or a file's name, after the plugin's. */
export const partName = (id: string, path: string): string =>
  `${pluginName(id)}:${basename(path, ".md")}`;
