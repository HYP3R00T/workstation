// The agents switched on for a conversation, as Claude Code starts them: the same files a child on pi is cast from.
import { agentIntro } from "../../agent/agents/be.ts";
import { narrowTools, ruledOut } from "../../agent/agents/tools.ts";
import { agentDefs, agentFolder } from "../../agent/agents/use.ts";
import { AGENT_TOOL } from "../../agent/tools/agent/tool.ts";
import { given } from "../../base/shared/given.ts";
import {
  type Services,
  servicesOf,
} from "../../models/claude-code/connections/services.ts";
import type {
  HelperAgent,
  HelperAgents,
} from "../../models/claude-code/helpers/helpers.ts";
import { effortOf } from "../../models/claude-code/models.ts";
import { onClaude } from "../../models/claude-code/runs-on.ts";
import {
  DONE_THERE,
  newNames,
  toolsFor,
} from "../../models/claude-code/session/names.ts";
import { HELPER_TOOLS, LEADS } from "../../models/claude-code/session/notes.ts";
import type { ModelThinkingLevel } from "../../models/engine/ai.ts";
import { matchModel } from "../../models/providers/match-model.ts";
import { SIDE_LACKS } from "../abilities/tool-switches.ts";
import type { HostParts } from "../host/parts.ts";
import { instructionLayers } from "../instructions/instruction-layers.ts";
import {
  projectOf,
  type StoredConversation,
  workerDraft,
} from "../workspace/workspace.ts";

/** The tools a helper of this conversation may use: the same as a worker's on pi, and no more than an agent it is has. */
export async function helperToolsOf(
  { store, tools, activeAgent }: HostParts,
  id: number,
): Promise<Set<string>> {
  const stored = store.find(id);
  const within = await activeAgent.toolNames(id);
  return new Set(
    (stored === undefined
      ? []
      : tools.toolsFor(store.state, workerDraft(stored))
    )
      .map(({ name }) => name)
      .filter(
        (name) =>
          within?.includes(name) !== false &&
          (stored?.sideOf === undefined || !SIDE_LACKS.includes(name)),
      ),
  );
}

/** What a worker in the same place is told, playing `role`. Left out is the state, which would go stale: what counts of it is in the task. */
function toldTo(
  { store, folders, instructions, models }: HostParts,
  draft: StoredConversation,
  role: string,
): string {
  const { state } = store;
  return [
    ...instructionLayers(
      state,
      draft,
      models.program(state, draft),
      folders.folderNote(state, draft),
      role,
    )
      .filter(({ level }) => level !== "state")
      .map(({ text }) => text.trim()),
    ...instructions.bashNotes(projectOf(state, draft).project?.id),
  ]
    .filter((text) => text !== "")
    .join("\n\n");
}

export async function claudeAgents(
  host: HostParts,
  id: number,
): Promise<HelperAgents> {
  const { env, store } = host;
  const stored = store.find(id);
  if (stored === undefined) return { agents: {}, unable: {} };
  const defs = await agentDefs.lookup(id);
  // Its helpers run inside it.
  const models = (await env.models.getAvailable()).filter(onClaude);
  // What Claude Code does itself, of what a helper may use here.
  const has = [...(await helperToolsOf(host, id))]
    .filter((name) => DONE_THERE.has(name))
    .map((name) => ({ name }));
  // Only one whose file says so starts others, and only where the conversation itself may.
  const leading = host.tools
    .toolsFor(store.state, stored)
    .filter(({ name }) => name === AGENT_TOOL)
    .map(({ name }) => ({ name }));
  const agents: Record<string, HelperAgent> = {};
  const unable: Record<string, string> = {};
  const services: Record<string, Services> = {};
  const known = (name: string) => env.tools.has(name);
  for (const def of defs.toSorted((a, b) => a.name.localeCompare(b.name))) {
    const said = servicesOf(def, known);
    const theirs = said.only ?? [];
    const ours = (
      names: readonly string[] | undefined,
      not: Services["never"],
    ) => names?.filter((name) => !not.includes(name.trim()));
    const listed = ours(def.tools, theirs);
    const never = ruledOut(
      ours(def.disallowedTools, said.never),
      env.tools.groupTools,
    );
    const { tools, problems } = narrowTools(
      listed,
      listed === undefined ? has : [...has, ...leading],
      known,
    );
    const own = tools.filter(({ name }) => !never.has(name));
    const missing = problems.map(({ name }) => name);
    if (def.tools !== undefined && own.length + theirs.length === 0) {
      unable[def.name] =
        `its file gives it only ${def.tools.join(", ") || "no tools"}, which a helper on Claude Code does not have here.`;
      continue;
    }
    const found = matchModel(def.model, models);
    const model = found && { provider: found.provider, modelId: found.id };
    const level =
      def.effort &&
      agentDefs.effort(id, model, def.effort as ModelThinkingLevel);
    const runsOn = found ?? models[0];
    services[def.name] = said;
    agents[def.name] = {
      description: def.description.replace(/\s+/g, " ").trim(),
      prompt: [
        toldTo(host, workerDraft(stored), agentIntro(def)),
        ...(await host.skills.textsOf(id, def.skills, agentFolder(def))),
        HELPER_TOOLS,
        ...(def.tools !== undefined &&
        own.some(({ name }) => name === AGENT_TOOL)
          ? [LEADS]
          : []),
        ...(missing.length === 0
          ? []
          : [
              `Your file also names ${missing.join(", ")}, which you do not have here. If the task needs one, say so in your report.`,
            ]),
      ].join("\n\n"),
      model: found?.id ?? "inherit",
      ...given({
        tools:
          def.tools === undefined
            ? undefined
            : [...toolsFor(new Set(own.map(({ name }) => name))), ...theirs],
        disallowedTools:
          never.size + said.never.length === 0
            ? undefined
            : [...newNames(new Set(), never), ...said.never],
        effort:
          level && level !== "off" && runsOn !== undefined
            ? effortOf(runsOn, { reasoning: level })
            : undefined,
        maxTurns: def.maxTurns,
      }),
    };
  }
  return { agents, unable, services };
}
