// What Claude Code is told of the conversations it runs: where each works, its secrets, and the owner's hooks on the
// steps of its own helpers.
import { CLAUDE_LEAST_CONTEXT } from "@workstation/protocol/settings";
import type { ClaudeOps } from "../../claude-code/claude-code.ts";
import { maskSecrets } from "../../secrets/store.ts";
import type { ToolCatalog } from "../../tools/catalog.ts";
import type { ConversationOptions } from "../options.ts";
import { compactionFor, projectOf, workerDraft } from "../workspace.ts";
import type { HostParts } from "./parts.ts";
import { SIDE_LACKS } from "./tool-switches.ts";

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
    summaries: (id, window) => {
      const { store, env } = now();
      const usual = env.runDefaults();
      const stored = store.find(id);
      const own =
        stored === undefined
          ? {}
          : compactionFor(projectOf(store.state, stored).project, stored);
      const limit = usual.context?.limit ?? 0;
      return {
        automatic: own.enabled ?? usual.autoCompaction,
        // Claude Code takes no notice of a smaller one than its least.
        window:
          limit === 0
            ? window
            : Math.min(Math.max(limit, CLAUDE_LEAST_CONTEXT), window),
      };
    },
    // The same as a worker's on pi: a coordinator's own files are off, its helpers' are not.
    helperTools: (id) => {
      const { store, tools: switches } = now();
      const stored = store.find(id);
      return new Set(
        (stored === undefined
          ? []
          : switches.toolsFor(store.state, workerDraft(stored))
        )
          .map(({ name }) => name)
          .filter(
            (name) =>
              stored?.sideOf === undefined || !SIDE_LACKS.includes(name),
          ),
      );
    },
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
    mask: (text) => maskSecrets(text, secrets?.allValues() ?? {}),
    rare: (name) =>
      tools.groups.some(({ registrations }) =>
        registrations.some(
          (tool) => tool.name === name && tool.deferred === true,
        ),
      ),
  };
}
