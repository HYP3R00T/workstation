// The plugins Claude Code installed, with what is in each and the hooks of its settings, read from Core and switched there.
import type { PluginInfo, PluginList } from "@workstation/protocol";
import { useState } from "react";
import { call } from "@/lib/api.ts";
import { useFetched } from "@/lib/use-fetched.ts";
import { switchedTo } from "./connections.ts";

export function usePlugins(project?: string) {
  const [problem, setProblem] = useState<string>();
  const { value, failed, reload } = useFetched<PluginList>(
    `/api/plugins${project === undefined ? "" : `?project=${project}`}`,
  );
  return {
    value,
    problem: failed ? "Core did not answer." : problem,
    reload,
    turn: async (item: PluginInfo, on: boolean) => {
      setProblem(
        await call("PUT", "/api/connections/switch", {
          key: item.key,
          on: switchedTo(on, item, project !== undefined),
          ...(project === undefined ? {} : { project }),
        }),
      );
      reload();
    },
  };
}

const KINDS = [
  { key: "skills", title: "Skills", one: "skill" },
  { key: "agents", title: "Agents", one: "agent" },
  { key: "servers", title: "MCPs", one: "MCP" },
] as const;

const counted = (count: number, one: string) =>
  `${count} ${one}${count === 1 ? "" : "s"}`;

/** What is in a plugin: each kind it has with the names, and all of it in a few words. */
export function partsOf(item: PluginInfo): {
  kinds: { title: string; names: readonly string[] }[];
  words: string;
} {
  const hooks = Object.entries(item.hooks);
  const kinds = [
    ...KINDS.map(({ key, title, one }) => ({
      title,
      names: item[key] as readonly string[],
      words: counted(item[key].length, one),
    })),
    {
      title: "Hooks",
      names: hooks.map(([event, count]) =>
        count === 1 ? event : `${event} (${count})`,
      ),
      words: counted(
        hooks.reduce((all, [, count]) => all + count, 0),
        "hook",
      ),
    },
  ].filter(({ names }) => names.length > 0);
  return {
    kinds: kinds.map(({ title, names }) => ({ title, names })),
    words: kinds.map(({ words }) => words).join(", "),
  };
}
