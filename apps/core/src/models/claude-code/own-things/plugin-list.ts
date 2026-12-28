// What the owner's Claude Code has of plugins and hooks, for Preferences: read from its files, so nothing is started.
import type { ClaudeHook, PluginInfo, PluginList } from "@workstation/protocol";
import { given } from "../../../base/shared/given.ts";
import {
  type Plugin,
  partName,
  partsOf,
  pluginKey,
} from "../../../base/shared/plugins.ts";
import type { Place } from "../connections/connections.ts";
import type { ClaudeProgram } from "../program.ts";
import { type ClaudeHooks, runsHere } from "./own-hooks.ts";

export const pluginEntry = (id: string, { switches }: Place) => {
  const key = pluginKey(id);
  const [label = id, from = ""] = id.split("@");
  return {
    ...{ key, id, label, from },
    computer: switches.computer?.[key] ?? true,
    ...given({ project: switches.project?.[key] }),
  };
};

async function infoOf(plugin: Plugin, place: Place): Promise<PluginInfo> {
  const parts = await partsOf(plugin);
  const names = (paths: readonly string[]) =>
    paths.map((path) => partName(plugin.id, path).split(":").at(-1) ?? path);
  return {
    ...pluginEntry(plugin.id, place),
    skills: names([...parts.skills, ...parts.commands]),
    agents: names(parts.agents),
    servers: Object.keys(parts.servers),
    hooks: parts.hooks,
  };
}

const LONGEST = 300;

const hookRows = (hooks: ClaudeHooks): ClaudeHook[] =>
  Object.entries(hooks).flatMap(([event, groups]) =>
    groups.flatMap(({ matcher, hooks: own }) =>
      (own ?? []).map((hook) => ({
        event,
        ...given({ matcher: matcher || undefined }),
        runs: String(
          hook.command ?? hook.url ?? hook.prompt ?? hook.type ?? "",
        ).slice(0, LONGEST),
        here: runsHere(event, hook),
      })),
    ),
  );

export async function pluginList(
  program: ClaudeProgram,
  place: Place,
): Promise<PluginList> {
  const [plugins, hooks] = await Promise.all([
    program.plugins(),
    program.hooks(),
  ]);
  const all = await Promise.all(plugins.map((one) => infoOf(one, place)));
  return {
    plugins: all.sort((a, b) => a.label.localeCompare(b.label)),
    hooks: hookRows(hooks),
  };
}
