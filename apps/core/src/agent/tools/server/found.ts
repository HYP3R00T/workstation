// Where MCP servers are found: a file for each in `mcp/`, and those that plugins bring, which are here for pi, as Claude
// Code has them itself. Each of those waits for the owner's yes as any other does, and goes with its plugin.
import type { MadeTool } from "@workstation/protocol";
import {
  type Plugin,
  type Plugins,
  partsOf,
  pluginName,
} from "../../../base/shared/plugins.ts";
import { mcpNamespace, type Tool } from "../../../models/engine/mcp.ts";
import { readOpen } from "../../../safety/fence/guard.ts";
import type { Scope } from "../made/scopes.ts";
import type { ServerFile } from "./file.ts";

/** A place with server files, or a plugin, whose servers are all in one. */
export type ServerScope = Scope & { plugin?: Plugin };

export type FoundServer = MadeTool & {
  name: string;
  file?: ServerFile;
  tools: Tool[];
  scope: ServerScope;
};

/** What a plugin's server is called here: with the plugin's name, so that it is no other one's. */
const nameIn = (plugin: Plugin, server: string): string => {
  const own = pluginName(plugin.id);
  return (own === server ? own : `${own}-${server}`)
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/^[^a-z]+/, "")
    .slice(0, 40);
};

/** The settings of a plugin's servers, by the names they have here. */
async function serversOf(plugin: Plugin): Promise<Map<string, string>> {
  const { servers } = await partsOf(plugin);
  return new Map(
    Object.entries(servers).map(([server, entry]) => [
      nameIn(plugin, server),
      JSON.stringify(entry, null, 2).replace(
        /\$\{CLAUDE_PLUGIN_ROOT\}/g,
        () => plugin.folder,
      ),
    ]),
  );
}

/** What a server is set to: its file, or what the plugin says of it. */
export const textOf = async (
  { plugin }: ServerScope,
  name: string,
  path: string,
): Promise<string> =>
  plugin === undefined
    ? readOpen(path).catch(() => "")
    : ((await serversOf(plugin)).get(name) ?? "");

export const pluginScopes = async (
  plugins: Plugins | undefined,
): Promise<(ServerScope & { plugin: Plugin; names: string[] })[]> =>
  Promise.all(
    ((await plugins?.()) ?? []).map(async (plugin) => ({
      from: `plugin:${plugin.id}`,
      name: pluginName(plugin.id),
      folders: [],
      plugin,
      names: [...(await serversOf(plugin)).keys()],
    })),
  );

/** The rows a server has among the tools: one for each of its own, or one that waits when it may not run yet. */
export const rowsOf = (
  server: string,
  tools: readonly { name: string; description: string }[] | undefined,
  description: string,
  made: MadeTool,
) => {
  const name = mcpNamespace(server);
  return (tools ?? [{ name, description }]).map((tool) => ({
    name: tool.name,
    label: tools === undefined ? server : tool.name.slice(name.length + 2),
    description: tool.description,
    enabledByDefault: true,
    made,
  }));
};
