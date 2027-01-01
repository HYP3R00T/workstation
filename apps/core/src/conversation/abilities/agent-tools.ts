// What the `agent` tool gets from the conversations: which agents one may start, and what each runs with.
import type { ModelRef } from "@workstation/protocol";
import { resolveAgents, switchedOn } from "../../agent/agents/switches.ts";
import {
  type AgentDefs,
  agentDefs,
  agentFolder,
} from "../../agent/agents/use.ts";
import type { ConversationHost } from "../host.ts";
import {
  folderFor,
  profileOf,
  type StoredConversation,
  workerDraft,
} from "../workspace/workspace.ts";

export function connectAgents(host: ConversationHost): void {
  /** What answers in the conversation that starts a helper, which a helper without a model of its own has too. */
  const modelOf = (id: number): ModelRef => {
    const { state } = host.store;
    const stored = host.store.find(id);
    return stored === undefined
      ? host.models.defaults(state).model
      : host.models.answering(state, stored);
  };
  Object.assign(agentDefs, {
    effort: (parentId, model, effort) => {
      return host.models.thinking(model ?? modelOf(parentId), effort).level;
    },
    modelOf,
    within: (id) => host.activeAgent.toolNames(id),
    usual: () => host.env.helperModel(),
    checkout: (parentId, key) => host.workerPlaces.take(parentId, key),
    listed: (id) =>
      // Claude Code lists them itself, but for one whose agents are Workstation's own.
      host.models.onClaude(host.store.state, host.store.find(id)) &&
      !host.coordinators.handsOut(id)
        ? "none"
        : (profileOf(host.store.state, host.store.find(id))?.agents ??
          // The agent a conversation has become says who it lists, as a profile does.
          host.activeAgent.activeLists.get(id) ??
          "none"),
    worker: (id, role, checkout, model = modelOf(id)) => {
      const stored = host.store.find(id);
      if (stored === undefined) return undefined;
      const draft: StoredConversation = {
        ...workerDraft(stored),
        model,
        ...(checkout === undefined ? {} : { checkout }),
      };
      const instructions = host.instructions.instructionsOf(
        host.store.state,
        draft,
        role,
      );
      // Its parent's switches, as the profile of a worker leaves them.
      const tools = host.tools.toolsFor(host.store.state, draft);
      return {
        instructions,
        tools,
      };
    },
    skillTexts: (id, def) =>
      host.skills.textsOf(id, def.skills, agentFolder(def)),
    lookup: async (id) => {
      const stored = host.store.find(id);
      if (stored === undefined) return [];
      const scan = await host.env.agents.scan(
        folderFor(host.store.state, stored),
      );
      return switchedOn(
        resolveAgents(
          scan.agents,
          host.switches.levels("agents", host.store.state, stored),
          host.switches.levels("tools", host.store.state, stored),
        ),
      );
    },
  } satisfies Omit<AgentDefs, "catalog">);
  // The owner's own files may replace Workstation's profiles: read them before the first answer.
  void host.env.agents.scan(undefined).catch(() => undefined);
}
