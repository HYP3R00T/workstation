// Using agent definitions: the lookup Core installs so tools can find a conversation's agents, the prompt's agents
// list, and how an agent's instructions reach the child that plays it. The design note is
// docs/develop/agents.md

import { basename, dirname } from "node:path";
import type { AgentDef, MessageSource, ModelRef } from "@workstation/protocol";
import { given } from "../../base/shared/given.ts";
import { shortList } from "../../base/shared/short-list.ts";
import {
  type Checkout,
  checkoutNote,
} from "../../computer/worktrees/checkouts.ts";
import { isOwn } from "../../computer/worktrees/worker-trees.ts";
import {
  bothLeave,
  NO_SERVICES,
  type Services,
  servicesOf,
} from "../../models/claude-code/connections/services.ts";
import { OTHER_STEP } from "../../models/claude-code/session/names.ts";
import type { Models, ModelThinkingLevel } from "../../models/engine/ai.ts";
import {
  AgentDoc,
  type CompactionSettings,
  type ConversationId,
  configure,
  defineDoc,
  type ToolRegistration,
  type Tx,
} from "../../models/engine/durable.ts";
import { matchModel } from "../../models/providers/match-model.ts";
import type { ToolCatalog } from "../tools/catalog.ts";

export { checkoutNote };

import { PROFILES, renderProfile } from "../profiles/profiles.ts";
import { agentIntro } from "./be.ts";
import { agentLine } from "./scan.ts";
import { leftBy, narrowTools } from "./tools.ts";

/** What the conversations know of the agents one may start. */
export type AgentDefs = {
  /** The agents switched on for a conversation, nearest definition first. */
  lookup: (conversationId: number) => Promise<AgentDef[]>;
  /**
   * Whether a conversation's prompt lists the agents it can start: its profile's `agents`. "none" for a plain
   * conversation, which starts an agent by a name the owner or a skill gave.
   */
  listed: (conversationId: number) => "none" | "all" | readonly string[];
  /**
   * What a child of this conversation runs with: its instructions, composed for a worker in the same place playing
   * `role`, and the tools switched on for it on `model`, or else its parent's. Undefined when Core does not know the conversation.
   */
  worker: (
    conversationId: number,
    role?: string,
    checkout?: Checkout,
    model?: ModelRef,
  ) =>
    | {
        tools: ToolRegistration[];
        instructions: string;
        /** As its own program and model need it, which may not be its parent's. */
        compaction: CompactionSettings | null;
      }
    | undefined;
  /**
   * The project's dev worktree, when the conversation starting the worker uses one (a project coordinator whose project
   * has it on, in a git repository). `key` names the start: the worker holds the worktree's turn until it ends.
   */
  checkout: (
    conversationId: number,
    key: string,
  ) => Promise<Checkout | undefined>;
  /** The nearest level to `effort` that the child's model has; without `model`, its parent's model. */
  effort: (
    conversationId: number,
    model: ModelRef | undefined,
    effort: ModelThinkingLevel,
  ) => ModelThinkingLevel;
  /** The model that answers in a conversation; undefined when Core does not know it. */
  modelOf: (conversationId: number) => ModelRef | undefined;
  /** The names of the tools a conversation has as the agent it is; undefined for one that is no agent. */
  within: (conversationId: number) => Promise<string[] | undefined>;
  /** What a conversation may use of the services Claude Code is connected to. */
  services: (conversationId: number) => Promise<Services>;
  /** What the owner chose for helpers, as provider/model; empty for their parent's. */
  usual: () => string;
  /** The whole text of the skills a helper starts with: those its file names, and its own. */
  skillTexts: (id: number, def: AgentDef) => Promise<string[]>;
  /** What the tool catalog knows: the tools of a group, and which of some tools are declared to the model. */
  catalog: Pick<ToolCatalog, "groupTools" | "declared" | "has">;
};

/**
 * Filled in whole by conversation/abilities/agent-tools.ts when the conversations open, before any of them runs. Until
 * then it knows no agents, so the tools can be tried by themselves.
 */
export const agentDefs: AgentDefs = {
  lookup: async () => [],
  effort: (_id, _model, effort) => effort,
  usual: () => "",
  modelOf: () => undefined,
  within: async () => undefined,
  services: async () => NO_SERVICES,
  skillTexts: async () => [],
  catalog: {
    groupTools: () => undefined,
    declared: () => null,
    has: () => false,
  },
  listed: () => "none",
  worker: () => undefined,
  checkout: async () => undefined,
};

/**
 * The line a worker's report ends with when it worked in the dev worktree, or in one of its own, whose work a finished
 * report brings into dev.
 */
export async function branchLine(
  childId: number,
  finished: boolean,
): Promise<string> {
  const checkout = workers.checkoutOf(childId);
  const landed = finished ? await workers.land(childId) : undefined;
  if (landed !== undefined) return `\n\n${landed}`;
  return checkout === undefined
    ? ""
    : `\n\nIts work is on the branch ${checkout.branch}, in ${isOwn(checkout) ? "its own" : "the dev"} worktree at ${checkout.path}.`;
}

/**
 * The folder an agent keeps its own skills, MCP servers and tools in: the one with its name that its file is in, in the
 * owner's folder. Only the agent gets what is there.
 */
export const agentFolder = ({
  name,
  path,
  scope,
  editable,
}: Pick<AgentDef, "name" | "path" | "scope" | "editable">):
  | string
  | undefined => {
  const folder = dirname(path);
  return scope === "user" && editable && basename(folder) === name
    ? folder
    : undefined;
};

/** An agent by name among the usable ones, or why not. */
export function findAgent(
  defs: readonly AgentDef[],
  name: string,
): { agent: AgentDef } | { error: string } {
  const usable = defs.filter((def) => def.status === "ok");
  const agent = usable.find((def) => def.name === name);
  if (agent !== undefined) return { agent };
  return {
    error:
      usable.length === 0
        ? `No agent is called "${name}": none are defined. Leave agent out to use a plain worker.`
        : `No agent is called "${name}". Agents: ${usable.map((def) => def.name).join(", ")}.`,
  };
}

/** Who a child is: the role it plays, which goes in its system prompt, and what it runs with where that is not its parent's. */
export type Cast = {
  role?: string;
  model?: ModelRef;
  thinkingLevel?: ModelThinkingLevel;
  maxTurns?: number;
  /** The only tools its file leaves it, and those it never has, as written there. */
  only?: string[];
  never?: string[];
  /** The tools of the agent that starts it, where that is held to a file of its own: a helper gets no more. */
  within?: string[];
  /** What its file asks for that is not here, for its report. */
  lacks?: string[];
  /** What that agent may use of Claude Code's services. */
  services?: Services;
};

/**
 * What a helper may use of the services Claude Code is connected to, should it run there. Kept with its conversation,
 * as it may have no record in the workspace.
 */
export const HelperServices = defineDoc<{
  /** Null for all there are. */
  only: string[] | null;
  never: string[];
}>({
  kind: "workstation.helper-services",
  version: 1,
  scope: "conversation",
  history: "latest",
  fork: "current",
  // One nothing is known of gets none.
  initial: () => ({ only: [], never: [] }),
  checkpointWhen: () => true,
});

/**
 * The child that `agent` (a name from the agents folders), `model` and `effort` ask for, or why there is none. A model
 * asked for must be one there is; the one a role's own file names, or else the owner chose for helpers, is used where their accounts have it.
 */
export async function castAgent(
  parentId: number,
  {
    agent,
    model,
    effort,
  }: {
    agent?: string | undefined;
    model?: string | undefined;
    effort?: ModelThinkingLevel | undefined;
  },
  models: Models,
): Promise<Cast | { error: string }> {
  let def: AgentDef | undefined;
  if (agent !== undefined) {
    const found = findAgent(await agentDefs.lookup(parentId), agent);
    if ("error" in found) return found;
    def = found.agent;
  }
  const wanted = model?.trim() || def?.model || agentDefs.usual() || undefined;
  const found =
    wanted === undefined
      ? undefined
      : matchModel(
          wanted,
          await models.getAvailable(),
          agentDefs.modelOf(parentId),
        );
  if (model !== undefined && model.trim() !== "" && found === undefined)
    return {
      error: `No chat model here is called ${model}: list_models names them. Leave model out for the usual one.`,
    };
  const ref =
    found === undefined
      ? undefined
      : { provider: found.provider, modelId: found.id };
  // The scan keeps only a level there is.
  const level = effort ?? (def?.effort as ModelThinkingLevel | undefined);
  return {
    ...(def === undefined
      ? {}
      : {
          role: [
            agentIntro(def),
            ...(await agentDefs.skillTexts(parentId, def)),
          ].join("\n\n"),
        }),
    ...given({
      model: ref,
      thinkingLevel:
        level === undefined
          ? undefined
          : agentDefs.effort(parentId, ref, level),
      lacks:
        model === undefined && def?.model !== undefined && found === undefined
          ? [`the model ${def.model}`]
          : undefined,
      maxTurns: def?.maxTurns,
      only: def?.tools,
      never: def?.disallowedTools,
      within: await agentDefs.within(parentId),
      services: await agentDefs.services(parentId),
    }),
  };
}

/** The agents list for the prompt, within a budget of characters; undefined when there are none. */
export function agentsList(defs: readonly AgentDef[]): string | undefined {
  const usable = defs.filter((def) => def.status === "ok");
  if (usable.length === 0) return undefined;
  const { lines, rest } = shortList(usable, agentLine, "agents");
  return [
    "Agents you can start by name with the agent tool's `agent` argument; each plays its role on the task you give it:",
    "",
    ...lines.map(agentLine),
    ...(rest === undefined ? [] : [rest]),
  ].join("\n");
}

/** What a file's `tools` names that its agent does not have here. */
const notHad = (
  only: readonly string[] | undefined,
  tools: readonly ToolRegistration[],
  services: Services,
  exists: (tool: string) => boolean,
): string[] =>
  narrowTools(only, tools, exists)
    .problems.map(({ name }) => name)
    .filter(
      (name) =>
        !(
          services.only?.includes(name.trim()) &&
          tools.some((tool) => tool.name === OTHER_STEP)
        ),
    );

const lacksNote = (without: readonly string[]): string[] =>
  without.length === 0
    ? []
    : [
        `Your file also asks for ${without.join(", ")}, which you do not have here. Say so in your report, and do not do that part as if you had it.`,
      ];

/**
 * Configures a new child: a copy of its parent's agent without the tools in `remove`, with the instructions of a
 * worker in the same place, playing the role and on the model it is cast with. The first message stays the bare task.
 */
export async function configureChild(
  tx: Tx,
  parentId: number,
  childId: ConversationId,
  remove: readonly ToolRegistration[],
  { role, only, never, within, services, lacks = [], ...runs }: Cast = {},
  checkout?: Checkout,
): Promise<void> {
  const known = (tool: string) => agentDefs.catalog.has(tool);
  const file = { tools: only, disallowedTools: never };
  const may = bothLeave(services ?? NO_SERVICES, servicesOf(file, known));
  const kept = await tx.doc(HelperServices, childId);
  kept.never = [...may.never];
  kept.only = may.only === undefined ? null : [...may.only];
  const own = {
    ...(checkout === undefined ? {} : { cwd: checkout.path }),
    ...given(runs),
  };
  const worker = agentDefs.worker(parentId, role, checkout, runs.model);
  if (worker !== undefined) {
    const has = (tool: { name: string }) =>
      within?.includes(tool.name) !== false &&
      !remove.some((gone) => gone.name === tool.name);
    const tools = leftBy(
      file,
      worker.tools.filter(has),
      agentDefs.catalog.groupTools,
    );
    const without = [...notHad(only, tools, may, known), ...lacks];
    return configure(tx, childId, {
      tools,
      modelTools: agentDefs.catalog.declared(tools),
      compaction: worker.compaction,
      ...own,
      instructions: [worker.instructions, ...lacksNote(without)].join("\n\n"),
    });
  }
  // A parent Core's workspace does not know (the tools tried on their own): its instructions, then the worker's.
  const inherited =
    (await tx.doc(AgentDoc, parentId as ConversationId)).instructions ?? "";
  return configure(tx, childId, {
    tools: { remove },
    ...own,
    instructions: [
      inherited,
      checkout === undefined ? "" : checkoutNote(checkout),
      role ?? "",
      renderProfile(PROFILES.worker, {}),
    ]
      .filter((part) => part.trim() !== "")
      .join("\n\n"),
  });
}

/** What the conversations do for a child that works on its own: start, follow and land it, and settle its report. */
export type Workers = {
  /**
   * A child a coordinator starts becomes a worker conversation: filed under the coordinator, listed in the sidebar,
   * openable and steerable. A call from anything but a coordinator is ignored.
   */
  register: (
    parentId: number,
    childId: number,
    task: string,
    checkout?: Checkout,
    cast?: Cast,
  ) => Promise<void>;
  /** Waits until the child may run: only so many do at once, and the rest wait in order. Rejects when `signal` aborts. */
  turn: (childId: number, signal: AbortSignal | undefined) => Promise<void>;
  /** Whether this one stays free to talk, so that its children never hold up its turn. */
  behind: (parentId: number) => boolean;
  /** Why Core stopped the child's last run, when it reached a limit. */
  limitOf: (childId: number) => string | undefined;
  /** Who the agent in a conversation is, for the messages it sends a child or a parent. Core names it. */
  senderOf: (conversationId: number) => MessageSource;
  /** The other children of the conversation that started this one, that run now. */
  beside: (conversationId: number) => Promise<{ id: number; title: string }[]>;
  /** A child was sent something by another: wakes it where it sleeps until a message comes. */
  told: (conversationId: number) => void;
  /** The dev worktree the worker works in, if its project has one. */
  checkoutOf: (conversationId: number) => Checkout | undefined;
  /** Makes sure the child's own worktree is there before it is sent more. */
  ready: (conversationId: number) => Promise<void>;
  /** Brings what a child did in a worktree of its own into dev, and says how it went. */
  land: (conversationId: number) => Promise<string | undefined>;
  /** Removes a stopped child's own worktree when nothing in it would be lost. */
  close: (conversationId: number) => Promise<void>;
  /** Marks a worker conversation as waiting on its delegator's answer, or not. Others are ignored. */
  asking: (conversationId: number, asking: boolean) => Promise<void>;
  /** Puts a report a child posted to its parent in the owner's inbox; `key` keeps a rerun from adding it twice. */
  reported: (report: {
    key: string;
    parentId: number;
    childId: number;
    text: string;
    outcome: "answered" | "questions" | "stopped";
    deliveredToWaiter?: boolean;
  }) => Promise<void>;
  /** What the owner's hooks add to a report before its parent reads it, or nothing. */
  finished: (
    parentId: number,
    text: string,
    failed: boolean,
  ) => Promise<string>;
  /**
   * Grades a child's finished answer against its tool calls (conversation/workers/grade.ts) and records the outcome on its
   * work row. `retry` is what to send it back with, when the grade failed and it was not sent back already; `note` is
   * Core's line for the parent when the final answer still failed.
   */
  grade: (
    childId: number,
    text: string,
    retried: boolean,
  ) => Promise<{ retry?: string; note?: string } | undefined>;
};

/** Filled in whole by conversation/workers/worker-tools.ts, as `agentDefs` is. */
export const workers: Workers = {
  register: async () => {},
  turn: async () => {},
  behind: () => false,
  limitOf: () => undefined,
  checkoutOf: () => undefined,
  beside: async () => [],
  told: () => {},
  ready: async () => {},
  land: async () => undefined,
  close: async () => {},
  reported: async () => {},
  finished: async () => "",
  grade: async () => undefined,
  asking: async () => {},
  senderOf: (conversationId) => ({ kind: "agent", conversationId }),
};
