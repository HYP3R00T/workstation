// Opens what the host runs on: the tools, Durable over its SQLite file, and the workspace record in it.

import { agentDefs } from "../../agent/agents/use.ts";
import { skillsExtension } from "../../agent/skills/skills.ts";
import type { ToolCatalog } from "../../agent/tools/catalog.ts";
import { Commands } from "../../agent/tools/command/process.ts";
import { createToolCatalog } from "../../agent/tools/groups.ts";
import type { SecretStore } from "../../base/secrets/store.ts";
import { given } from "../../base/shared/given.ts";
import { movedPaths } from "../../base/storage/layout.ts";
import {
  claudeExtension,
  claudeStepGroup,
  cutOffSteps,
  stepsTaken,
} from "../../models/claude-code/session/extension.ts";
import { CodemodeSandbox } from "../../models/engine/codemode-sandbox.ts";
import {
  createRegistry,
  defineExtension,
  Harness,
  hook,
  type Report,
  ToolTask,
} from "../../models/engine/durable.ts";
import { durableVersion } from "../../models/engine/durable-info.ts";
import { createNodePiImages } from "../../models/engine/durable-pi-images.ts";
import { openNodeSqliteStorage } from "../../models/engine/durable-sqlite.ts";
import type { ImageProcessor } from "../../models/engine/durable-tools.ts";
import { FencedEnv } from "../../models/engine/fenced-env.ts";
import { longerCacheExtension } from "../../models/providers/longer-cache.ts";
import { providerOptionsExtension } from "../../models/providers/provider-options.ts";
import { createStubToolGroup } from "../../models/scripted/tools.ts";
import { SIDE_LACKS } from "../abilities/tool-switches.ts";
import { changePoints } from "../changes/changes.ts";
import { claudeOps } from "../claude-code/claude-ops.ts";
import { hookPoints } from "../hooks/hook-points.ts";
import { folderRulePoints } from "../instructions/folder-rules.ts";
import { stateExtension } from "../instructions/state-parts.ts";
import { habitPoints } from "../learning/habits.ts";
import { type ConversationOptions, DEFAULT_RUN } from "../options.ts";
import { putBack } from "../runs/after-summary.ts";
import { programPoints } from "../runs/change-program.ts";
import { extrasNote } from "../runs/extras.ts";
import { turnPoints } from "../runs/in-order.ts";
import { recordPoints } from "../runs/recording.ts";
import { withSummaryModel } from "../runs/summaries.ts";
import { spendingPoints } from "../usage/spending.ts";
import {
  fromStored,
  store,
  WorkspaceDoc,
  type WorkspaceState,
} from "../workspace/workspace.ts";
import { context } from "./part.ts";
import type { HostParts } from "./parts.ts";

/** The storage was written by a newer Pi Durable than this Core runs. Durable cannot read it, so Core stops. */
export class StorageTooNew extends Error {
  constructor(path: string, detail: string) {
    super(
      `${path} was written by a newer Pi Durable than this Core uses (${durableVersion}), so Core cannot open it ` +
        `(${detail}). Upgrade Core's Durable, or move the file and its -wal and -shm files aside to start empty.`,
    );
    this.name = "StorageTooNew";
  }
}

/** How long the first try after a failed one waits: Durable's own time, which tests shorten (vitest.config.ts). */
const soonerRetries = () => {
  const { WORKSTATION_RETRY_MS: ms } = process.env;
  return ms === undefined ? {} : { baseDelayMs: Number(ms) };
};

/**
 * Durable over the store, with every tool registered. `host` is asked at each use: the tools work for conversations the
 * host does not know until it is made from what this returns.
 */
export async function openEngine(
  options: ConversationOptions,
  host: () => HostParts | undefined,
  onReport: (report: Report) => void,
): Promise<{ harness: Harness; tools: ToolCatalog; images: ImageProcessor }> {
  const registry = createRegistry();
  // Images are prepared in a worker thread that starts on first use; code mode's sandbox loads QuickJS on first use.
  const codemode = new CodemodeSandbox({
    memoryLimitBytes: options.codemode?.memoryLimitBytes ?? 256 * 1024 * 1024,
    ...given({ timeoutMs: options.codemode?.timeoutMs }),
  });
  const run = () => options.runDefaults?.() ?? DEFAULT_RUN;
  const images = await createNodePiImages();
  const tools = createToolCatalog(
    [
      ...(options.stubToolLineDelayMs === undefined
        ? []
        : [createStubToolGroup({ lineDelayMs: options.stubToolLineDelayMs })]),
      claudeStepGroup(() => options.claude?.code),
    ],
    {
      images,
      codemode,
      ...(options.secrets === undefined
        ? {}
        : {
            secrets: {
              values: (id: number) =>
                (options.secrets as SecretStore).values(
                  host()?.store.projectIdOf(id),
                ),
              all: () => (options.secrets as SecretStore).allValues(),
            },
          }),
      ...(options.shorten === undefined ? {} : { shorten: options.shorten }),
      commands: new Commands(options.commandsPath),
      support: [
        skillsExtension(
          async (id) => host()?.skills.conversationSkills(id) ?? undefined,
        ),
        turnPoints(host),
        defineExtension({
          name: "workstation-edit-turns",
          hooks: [
            hook(ToolTask, {
              beforeTool: async (call, api) => {
                if (!SIDE_LACKS.includes(call.name)) return undefined;
                const block = await host()?.editTurns.refuse(
                  Number(api.conversationId),
                  String(call.arguments.path ?? ""),
                );
                return block === undefined ? undefined : { block };
              },
            }),
          ],
        }),
        ...(options.claude === undefined
          ? []
          : [cutOffSteps(options.claude.code)]),
        hookPoints(
          () => host()?.hooks,
          options.claude && stepsTaken(options.claude.code),
        ),
        folderRulePoints(
          host,
          options.claude && stepsTaken(options.claude.code),
        ),
        habitPoints(() => host()?.habits),
        spendingPoints(host),
        changePoints(host),
        programPoints(host),
        extrasNote(host),
        putBack(host),
        stateExtension((id) => host()?.instructions.states.get(id)),
        // Last, so that it writes down what the others made of a call.
        recordPoints(host),
        providerOptionsExtension(
          (id) => host()?.models.providerOptionsOf(id) ?? undefined,
        ),
        longerCacheExtension((id) => host()?.hooks.isHelper(id) === false),
      ],
    },
  );
  const { claude } = options;
  agentDefs.catalog = tools;
  tools.install(registry);
  if (claude !== undefined) {
    claude.code.ops = claudeOps(host, options, tools);
    // After all others, so that it hears what they made of a call.
    registry.install(
      claudeExtension(
        claude.code,
        tools.groups.flatMap(({ registrations }) => registrations),
      ),
    );
  }
  const models = withSummaryModel(options.models, {
    chosen: () => options.summaryModel?.() ?? "",
    refused: async (model) => host()?.spending.refusal(model, undefined),
    lost: async (usage) => host()?.background.record("summaries", usage),
    warn: (why) => host()?.env.log.warn(why),
  });
  const storage = await openNodeSqliteStorage(options.storagePath);
  const harness = await Harness.open(
    storage,
    {
      models,
      registry,
      onReport,
      // Read at every use, so a change in Preferences applies from the next request.
      settings: () => {
        const { autoCompaction, compaction, retries } = run();
        const extra = options.harness?.() ?? {};
        return {
          ...extra,
          compaction: { enabled: autoCompaction, ...compaction },
          retry: {
            ...extra.retry,
            enabled: retries > 0,
            ...soonerRetries(),
            maxRetries: retries,
          },
        };
      },
      // No attribution headers: Workstation does not say its requests come from pi.
      identity: { attribution: null },
      // Folder tools run in the conversation's folder; a conversation without one gets none (see run-config.ts).
      env: async ({ conversationId, cwd }) => {
        if (cwd === undefined) return undefined;
        const conversation = Number(conversationId);
        await host()?.places.know(conversation);
        return new FencedEnv({ cwd, conversation });
      },
    },
    context,
  );
  // Scripts still running when Core stops resume in the next process's sandbox.
  void harness.closed.then(() => codemode.close());
  return { harness, tools, images };
}

/** The workspace as stored; a new store starts with the coordinator, its root conversation. */
export async function openWorkspace(
  harness: Harness,
  options: ConversationOptions,
): Promise<WorkspaceState> {
  const root = await harness.root(context, {
    agent: { model: options.defaultModel },
  });
  const stored = await harness.snapshot(WorkspaceDoc, context);
  const kept = fromStored(stored ?? WorkspaceDoc.definition.initial());
  const moved =
    options.workstationFolder === undefined
      ? kept
      : movedPaths(kept, options.workstationFolder());
  let state = (await options.upToDate?.(moved)) ?? moved;
  if (state !== kept) {
    const now = state;
    await harness.commit(async (tx) => {
      store(await tx.doc(WorkspaceDoc), now);
    }, context);
  }
  if (state.coordinator === undefined) {
    const agent = await root.agent(context);
    const now = Date.now();
    state = {
      ...state,
      coordinator: root.id,
      conversations: [
        {
          id: root.id,
          title: "Coordinator",
          titled: true,
          createdAt: now,
          updatedAt: now,
        },
        ...state.conversations,
      ],
      ...(agent.model === undefined
        ? {}
        : {
            model: {
              provider: agent.model.provider,
              modelId: agent.model.modelId,
            },
          }),
      thinkingLevel: agent.thinkingLevel,
    };
    const first = state;
    await harness.commit(async (tx) => {
      store(await tx.doc(WorkspaceDoc), first);
    }, context);
  }
  return state;
}

/** A failure to open the store as the owner should read it. */
export function openingError(error: unknown, path: string): unknown {
  return error instanceof Error && /has newer version/.test(error.message)
    ? new StorageTooNew(path, error.message)
    : error;
}
