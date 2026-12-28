// What the pieces of the host share and never change: Durable, the models, the tool catalog and the preferences.
import { dirname, join } from "node:path";
import type { ModelRef } from "@workstation/protocol";
import { AgentService } from "../../agent/agents/service.ts";
import { HookService } from "../../agent/hooks/service.ts";
import { SkillService } from "../../agent/skills/service.ts";
import { Tasks } from "../../agent/tasks/tasks.ts";
import type { ToolCatalog } from "../../agent/tools/catalog.ts";
import { MadeTools } from "../../agent/tools/made/service.ts";
import { McpServers } from "../../agent/tools/server/service.ts";
import type { Logger } from "../../base/logging/logger.ts";
import type { SecretStore } from "../../base/secrets/store.ts";
import { resolveHome } from "../../base/storage/home.ts";
import { RunRecord } from "../../base/storage/run-record.ts";
import { Yeses } from "../../base/storage/yeses.ts";
import { Computers } from "../../computer/computers/computers.ts";
import type { Models } from "../../models/engine/ai.ts";
import type { Harness } from "../../models/engine/durable.ts";
import type { ImageProcessor } from "../../models/engine/durable-tools.ts";
import type { BackgroundChoice } from "../../models/providers/background.ts";
import type { ExtraModelChoice } from "../../models/providers/extra-models.ts";
import type { Spending } from "../../models/usage/spending.ts";
import type { SearchIndex } from "../messages/search-index.ts";
import {
  type ConversationOptions,
  DEFAULT_RUN,
  type HabitSwitches,
  NO_HABITS,
  NO_WORKER_LIMITS,
  type RunDefaults,
  type WorkerLimits,
} from "../options.ts";
import type { WorkspaceState } from "../workspace/workspace.ts";
import type { HostParts } from "./parts.ts";

export type HostEnv = {
  readonly harness: Harness;
  readonly log: Logger;
  readonly models: Models;
  readonly defaultModel: ModelRef;
  readonly claude: ConversationOptions["claude"];
  readonly background: BackgroundChoice["chosen"];
  /** The decision models of the owner's accounts. */
  readonly decisions: Pick<ExtraModelChoice, "chosen"> | undefined;
  readonly subscriptions: () => string | undefined;
  readonly spending: Spending | undefined;
  readonly learning: () => boolean;
  /** What the owner chose for helpers; empty for the model of the agent that starts one. */
  readonly helperModel: () => string;
  /** The model that learns from past work. */
  readonly learner: BackgroundChoice["chosen"];
  /** Whether work that repeats leads to an offer. */
  readonly offers: () => boolean;
  /** How often past work is reviewed. */
  readonly reviews: () => "off" | "daily" | "weekly";
  readonly habits: () => HabitSwitches;
  /** Whether agents may change the owner's whole home folder. */
  readonly wholeHome: () => boolean;
  /** Whether what agents change in files can be undone. */
  readonly undo: () => boolean;
  /** Whether what agents change in the owner's folder is committed there. */
  readonly versions: () => boolean;
  readonly newConversation: () => { model: string; thinking: string };
  readonly runDefaults: () => RunDefaults;
  readonly workerLimits: () => WorkerLimits;
  readonly tools: ToolCatalog;
  readonly skills: SkillService;
  readonly agents: AgentService;
  readonly hooks: HookService;
  readonly made: MadeTools;
  readonly servers: McpServers;
  /** What the owner agreed to on this computer. */
  readonly yeses: Yeses;
  /** Other computers of the owner's, where heavy work can run. */
  readonly computers: Computers;
  /** What ran, and what the owner agreed to. */
  readonly record: RunRecord;
  /** The owner's tasks and parked ideas. */
  readonly tasks: Tasks;
  readonly secrets: SecretStore | undefined;
  readonly shortenNote: () => string | undefined;
  readonly workstationFolder: (() => string) | undefined;
  /** The owner's folder was used on another computer, never on this one. */
  readonly newComputer: boolean;
  /** The index over past conversations, for the palette, the thread list and `search_conversations`; derived, and rebuilt when deleted. */
  readonly search: SearchIndex;
  /** Fits images sent in messages to the model. */
  readonly images: ImageProcessor;
};

/** The owner's folder: the one given, or the one that holds the store. */
export const ownerFolder = (options: ConversationOptions): string =>
  options.workstationHome ?? dirname(dirname(options.storagePath));

export const openRecord = (options: ConversationOptions): RunRecord =>
  RunRecord.open(
    options.machineHome === undefined
      ? undefined
      : resolveHome(options.machineHome).record,
    options.log,
  );

export const openTasks = (options: ConversationOptions): Promise<Tasks> =>
  Tasks.open(join(ownerFolder(options), "settings", "tasks.json"), options.log);

export const openHooks = (
  options: ConversationOptions,
  record: RunRecord,
): Promise<HookService> =>
  HookService.open({
    folder: join(ownerFolder(options), "hooks"),
    file: options.hooksPath,
    userHome: options.userHome,
    studios: options.studioRoots,
    log: options.log,
    record,
  });

/** The tools and MCP servers kept as files; `host` is asked at each use. */
export async function openMade(
  options: ConversationOptions,
  catalog: ToolCatalog,
  host: () => HostParts | undefined,
  record: RunRecord,
): Promise<Pick<HostEnv, "made" | "servers" | "yeses" | "computers">> {
  const home =
    options.machineHome === undefined
      ? undefined
      : resolveHome(options.machineHome);
  const secrets = (project?: string) => options.secrets?.values(project) ?? {};
  const projectOf = (id: number) => host()?.store.projectIdOf(id);
  const yeses = await Yeses.open(home?.yeses, record, options.log);
  const program = options.claude?.code.program;
  const shared = {
    owner: ownerFolder(options),
    userHome: options.userHome,
    studios: options.studioRoots,
    yeses,
    catalog,
    folderOf: (id: number) => {
      const parts = host();
      const stored = parts?.store.find(id);
      return parts === undefined || stored === undefined
        ? undefined
        : parts.folders.folderOf(parts.store.state, stored);
    },
  };
  return {
    yeses,
    computers: await Computers.open(home?.computers, options.log),
    made: new MadeTools({ ...shared, secrets: (id) => secrets(projectOf(id)) }),
    servers: await McpServers.open({
      ...shared,
      plugins: program && (() => program.plugins()),
      files:
        home === undefined
          ? undefined
          : { servers: home.servers, signIns: home.serverSignIns },
      secrets: (of) =>
        secrets("project" in of ? of.project : projectOf(of.conversation)),
      log: options.log,
    }),
  };
}

export function hostEnv(
  options: ConversationOptions,
  opened: Pick<
    HostEnv,
    | "harness"
    | "tools"
    | "search"
    | "images"
    | "hooks"
    | "made"
    | "servers"
    | "yeses"
    | "computers"
    | "record"
    | "tasks"
  >,
  state: () => WorkspaceState,
): HostEnv {
  const userHome =
    options.userHome === undefined ? {} : { userHome: options.userHome };
  const program = options.claude?.code.program;
  const plugins = program && (() => program.plugins());
  return {
    ...opened,
    log: options.log,
    models: options.models,
    defaultModel: options.defaultModel,
    claude: options.claude,
    background:
      options.background ??
      (() => ({ missing: "There is no background model" })),
    decisions: options.decisions,
    subscriptions: options.subscriptions ?? (() => undefined),
    spending: options.spending,
    learning: options.learning ?? (() => false),
    helperModel: options.helperModel ?? (() => ""),
    learner:
      options.learner ?? (() => ({ missing: "There is no learning model" })),
    offers: options.offers ?? (() => false),
    reviews: options.reviews ?? (() => "off"),
    habits: options.habits ?? (() => NO_HABITS),
    wholeHome: options.wholeHome ?? (() => false),
    undo: options.undo ?? (() => true),
    versions: options.versions ?? (() => false),
    newConversation:
      options.newConversation ?? (() => ({ model: "", thinking: "last" })),
    runDefaults: options.runDefaults ?? (() => DEFAULT_RUN),
    workerLimits: options.workerLimits ?? (() => NO_WORKER_LIMITS),
    skills: new SkillService({
      ...userHome,
      plugins,
      workstationHome: ownerFolder(options),
      studios: options.studioRoots,
    }),
    agents: new AgentService({
      ...userHome,
      plugins,
      owner: ownerFolder(options),
      studios: options.studioRoots,
      folders: () => ({
        custom: state().customAgentRoots ?? [],
        hidden: state().hiddenAgentRoots ?? [],
        removed: state().removedAgentRoots ?? [],
      }),
    }),
    secrets: options.secrets,
    shortenNote: options.shortenNote ?? (() => undefined),
    workstationFolder: options.workstationFolder,
    newComputer: options.newComputer === true,
  };
}
