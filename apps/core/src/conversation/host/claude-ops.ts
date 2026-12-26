// What Claude Code is told of the conversations it runs: where each works, its secrets, and the owner's hooks on the
// steps of its own helpers.
import type { ClaudeOps } from "../../claude-code/guard.ts";
import { maskSecrets } from "../../secrets/store.ts";
import type { ToolCatalog } from "../../tools/catalog.ts";
import type { ConversationOptions } from "../options.ts";
import { compactionFor, projectOf } from "../workspace.ts";
import { claudeAgents, helperToolsOf } from "./claude-agents.ts";
import { placeFor } from "./claude-place.ts";
import type { HostParts } from "./parts.ts";
import { ran } from "./recording.ts";

export function claudeOps(
  host: () => HostParts | undefined,
  { secrets }: ConversationOptions,
  tools: ToolCatalog,
): ClaudeOps {
  const now = () => {
    const parts = host();
    if (parts === undefined) throw new Error("Core is still starting.");
    return parts;
  };
  const folderOf = (id: number): string => {
    const { store, folders } = now();
    const stored = store.find(id);
    // Without a folder of its own, as Athena is, it stands in the owner's.
    return (stored && folders.folderOf(store.state, stored)) ?? store.root();
  };
  return {
    place: (id) => ({
      folder: folderOf(id),
      secrets: secrets?.values(host()?.store.projectIdOf(id)) ?? {},
    }),
    brings: (id) => {
      const { store, switches } = now();
      const stored = store.find(id);
      const project = stored && projectOf(store.state, stored).project;
      return placeFor(project, switches.levels("tools", store.state, stored));
    },
    skills: (id) => now().skills.runItself(id),
    summaries: (id, window) => {
      const { store, env } = now();
      const usual = env.runDefaults();
      const stored = store.find(id);
      const own =
        stored === undefined
          ? {}
          : compactionFor(projectOf(store.state, stored).project, stored);
      const limit = usual.claudeLimit;
      return {
        automatic: own.enabled ?? usual.autoCompaction,
        ...(limit === undefined ? {} : { window: Math.min(limit, window) }),
      };
    },
    helperTools: (id) => helperToolsOf(now(), id),
    agents: (id) => claudeAgents(now(), id),
    helperStep: async (id, tool, args) => {
      const said = await now().hooks.run(
        "before-tool",
        id,
        { tool, arguments: args },
        { cwd: folderOf(id) },
      );
      if (said?.stop !== undefined) return said.stop;
      return said?.ask === undefined
        ? undefined
        : `${said.ask}\nThis needs the person's yes, and a helper cannot ask them: say so in your report.`;
    },
    helperDid: (id, { helper, ...step }) => {
      const parts = host();
      if (parts !== undefined)
        ran(parts, id, { ...step, helper: helper || "helper" });
    },
    mask: (text) => maskSecrets(text, secrets?.allValues() ?? {}),
    rare: (name) =>
      tools.groups.some(({ registrations }) =>
        registrations.some(
          (tool) => tool.name === name && tool.deferred === true,
        ),
      ),
  };
}
