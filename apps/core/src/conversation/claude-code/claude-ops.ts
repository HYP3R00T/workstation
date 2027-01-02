// What Claude Code is told of the conversations it runs: where each works, its secrets, and the owner's hooks on the
// steps of its own helpers.

import { provenance } from "@workstation/protocol";
import { agentInput } from "../../agent/tools/agent/child.ts";
import type { ToolCatalog } from "../../agent/tools/catalog.ts";
import { maskSecrets } from "../../base/secrets/store.ts";
import { shownAlone } from "../../base/shared/command-about.ts";
import { given } from "../../base/shared/given.ts";
import { CLAUDE_CODE } from "../../models/claude-code/models.ts";
import type { ClaudeOps } from "../../models/claude-code/session/guard.ts";
import { cutOffWith } from "../../models/claude-code/session/notes.ts";
import { helperCannotAsk, madeOf } from "../hooks/hook-points.ts";
import { context } from "../host/part.ts";
import type { HostParts } from "../host/parts.ts";
import type { ConversationOptions } from "../options.ts";
import { ran } from "../runs/recording.ts";
import { compactionFor, projectOf } from "../workspace/workspace.ts";
import { claudeAgents, helperToolsOf } from "./claude-agents.ts";
import { placeFor } from "./claude-place.ts";

export function claudeOps(
  host: () => HostParts | undefined,
  { secrets, log }: ConversationOptions,
  tools: ToolCatalog,
): ClaudeOps {
  const now = () => {
    const parts = host();
    if (parts === undefined) throw new Error("Core is still starting.");
    return parts;
  };
  const folderOf = (id: number): string => {
    const { store, folders } = now();
    const stored = store.recordFor(id);
    return (
      // A helper may have a worktree of its own.
      (store.find(id) === undefined
        ? store.helpers.get(id)?.folder
        : undefined) ??
      (stored && folders.folderOf(store.state, stored)) ??
      // Without a folder of its own, as Athena is, it stands in the owner's.
      store.root()
    );
  };
  /** Tells a conversation of its background, once for each `key`. */
  const tell = async (id: number, key: string, said: string) => {
    const { store, channels } = now();
    const { conversation } = await (store.find(id) === undefined
      ? channels.openChannel(id)
      : channels.channel(id));
    await conversation.submit(
      {
        type: "input",
        ...agentInput(
          maskSecrets(said, secrets?.allValues() ?? {}),
          provenance({ kind: "system", id: "command" }, "notice"),
        ),
        requestId: key,
        whenBusy: "followUp",
      },
      context,
    );
    tools.waits.messageCame(id);
  };
  const untold = (error: unknown) =>
    log.warn("could not tell what ended in the background", { error });
  const mask = (text: string) => maskSecrets(text, secrets?.allValues() ?? {});
  return {
    knows: (id) => now().places.know(id),
    passing: (id) => host()?.store.find(id) === undefined,
    account: (id) => now().store.recordFor(id)?.accounts?.[CLAUDE_CODE],
    place: (id) => ({
      folder: folderOf(id),
      secrets: secrets?.values(host()?.store.projectIdOf(id)) ?? {},
    }),
    brings: (id) => {
      const { store, switches } = now();
      const stored = store.recordFor(id);
      const project = stored && projectOf(store.state, stored).project;
      return placeFor(project, switches.levels("tools", store.state, stored));
    },
    services: (id) => now().activeAgent.services(id),
    skills: (id) => now().skills.runItself(id),
    summaries: (id, window) => {
      const { store, env } = now();
      const usual = env.runDefaults();
      const stored = store.recordFor(id);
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
    afterSummary: (id, about) =>
      now().afterSummary.inSession(id, { ...about, cwd: folderOf(id) }),
    helperTools: (id) => helperToolsOf(now(), id),
    agents: (id) => claudeAgents(now(), id),
    helperStep: async (id, tool, args) => {
      const said = await now().hooks.run(
        "before-tool",
        id,
        { tool, arguments: args },
        { cwd: folderOf(id), helper: true },
      );
      return given({
        why: said?.stop ?? (said?.ask && helperCannotAsk(said.ask)),
        args: said?.change as Record<string, unknown> | undefined,
        add: said?.add,
      });
    },
    looked: async (id, step, helper) => {
      const made = madeOf(
        await now().hooks.run(
          "after-tool",
          id,
          { ...step, arguments: shownAlone(step.tool, step.arguments) },
          { cwd: folderOf(id), helper: helper !== undefined },
        ),
      );
      const looked =
        made?.now === undefined ? made : { ...made, now: mask(made.now) };
      // The conversation's own steps get them by way of Durable, as on every program.
      if (helper === undefined || step.failed) return looked;
      const rules = await now().folderRules.forHelper(
        id,
        helper,
        { name: step.tool, arguments: step.arguments },
        folderOf(id),
      );
      return rules === undefined
        ? looked
        : { ...(looked ?? { by: [] }), add: [...(looked?.add ?? []), rules] };
    },
    holdsUp: async (id) =>
      (
        await now().hooks.run(
          "before-summary",
          id,
          { text: "threshold" },
          { cwd: folderOf(id) },
        )
      )?.stop !== undefined,
    looksAt: (id, tool) =>
      now().hooks.any("after-tool", id, tool, folderOf(id)),
    helperDid: (id, { helper, ...step }) => {
      const parts = host();
      if (parts !== undefined)
        ran(parts, id, { ...step, helper: helper || "helper" });
    },
    steered: (id) =>
      tools.waits.message(id).then(
        (comes) => comes === "next",
        (error: unknown) => {
          log.warn("could not look for a waiting message", { error });
          return false;
        },
      ),
    // Without this, and with what is true of it alone, its agents are helpers inside Claude Code again.
    threads: () => true,
    behindChanged: () => host()?.store.publish(),
    cutOff: (id, behind) => {
      const store = host()?.store;
      if (store?.find(id) === undefined) return;
      const key = behind.map(({ id: task, since }) => `${task}:${since}`);
      void tell(
        id,
        `claude-cut-off:${key.join(",")}`,
        cutOffWith(behind),
      ).catch(untold);
    },
    ended: (id, task, said) =>
      void tell(
        id,
        `claude-ended:${task}`,
        `What went on in the background has ended. ${said}`,
      ).catch(untold),
    mask,
    rare: (name) =>
      tools.groups.some(({ registrations }) =>
        registrations.some(
          (tool) => tool.name === name && tool.deferred === true,
        ),
      ),
  };
}
