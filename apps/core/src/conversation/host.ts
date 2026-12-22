import { randomUUID } from "node:crypto";
import { mkdir, readFile, rm, stat } from "node:fs/promises";
import { homedir } from "node:os";
import {
  basename,
  dirname,
  isAbsolute,
  join,
  relative,
  resolve,
} from "node:path";
import type {
  ActiveAgent,
  AgentDefCatalog,
  AnswerAsk,
  AskQuestion,
  CompactRequest,
  ConversationInfo,
  ConversationSetup,
  CoordinatorProfile,
  CreateConversation,
  CreateProject,
  CreateSection,
  DelegationOrder,
  DelegationState,
  FinalPrompt,
  ForkConversation,
  InboxItem,
  Item,
  MemoryNote,
  ModelOptions,
  ModelRef,
  OpenCoordinator,
  Page,
  Personalization,
  Project,
  ProjectPaths,
  PromptList,
  Proposal,
  Provenance,
  QuestionInfo,
  ResetRequest,
  RunOverrides,
  SaveAgentDef,
  Section,
  SendMessage,
  SendResult,
  ServerEvent,
  SetAgentRoots,
  SetAgents,
  SetDelegationOrder,
  SetSkillRoots,
  SetSkills,
  SetTools,
  SetWorkspaceFolders,
  SkillCatalog,
  SkillFile,
  SkillFileContent,
  SubagentInfo,
  SubagentList,
  TaskInfo,
  ToolCatalog as ToolCatalogInfo,
  ToolSourceFile,
  UpdateConversation,
  UpdateCoordinator,
  UpdatePersonalization,
  UpdateProject,
  UpdateSection,
  UpdateWork,
  Usage,
  UsageBreakdown,
  UsageSummary,
  WorkItem,
  WorkOutcome,
  Workspace,
  WorkspaceFolders,
} from "@workstation/protocol";
import {
  type InstructionLayer,
  type MessageReference,
  OWNER_MESSAGE,
  type PromptPreview,
  type PromptPreviewRequest,
  type PromptSegment,
  promptLabel,
  questionKey,
} from "@workstation/protocol";
import {
  askMessage,
  beInstructions,
  type HashCommand,
  matchModel,
  parseHash,
} from "../agents/be.ts";
import { AgentService } from "../agents/service.ts";
import {
  type AgentLevels,
  resolveAgents,
  switchedOn,
} from "../agents/switches.ts";
import { narrowTools } from "../agents/tools.ts";
import { agentDefs, agentsList, findAgent, workers } from "../agents/use.ts";
import { voiceText } from "../agents/voice.ts";
import {
  ADMIN_TOOLS,
  admin,
  DEFAULT_ORDER,
  delegation,
  effectiveOrder,
  isAdminTool,
  type ProjectReport,
} from "../builtins/kernel.ts";
import {
  clampThinkingLevel,
  getSupportedThinkingLevels,
  type Models,
  type ModelThinkingLevel,
} from "../engine/ai.ts";
import {
  Channel,
  DEFAULT_PAGE_SIZE,
  IDLE_CHANNEL_MS,
  toolRuns,
  toTaskInfo,
  type WaitingAsks,
} from "../engine/channel.ts";
// Durable's conversations, the workspace that files them into projects and sections, and the clients watching them.
//
// Durable replays nothing to a client that joins late: a watch gives the current view, then changes. So Core holds one
// watch per watched conversation and turns each change into protocol events for every open client, and a client that
// connects or reconnects first gets a snapshot (the latest page, the live state and the partial answer).
import { BACKGROUND_CONTEXT, type Context } from "../engine/chord-context.ts";
import { CodemodeSandbox } from "../engine/codemode-sandbox.ts";
import {
  type CompactionSettings,
  type Conversation,
  ConversationBusy,
  type ConversationId,
  createRegistry,
  defineExtension,
  type EntryId,
  Harness,
  hook,
  LiveDoc,
  type Report,
  type TaskGraph,
  type TaskGraphWatch,
  type TaskId,
  ToolTask,
  UsageDoc,
} from "../engine/durable.ts";
import { NodeExecutionEnv } from "../engine/durable-env.ts";
import { durableVersion } from "../engine/durable-info.ts";
import { createNodePiImages } from "../engine/durable-pi-images.ts";
import { openNodeSqliteStorage } from "../engine/durable-sqlite.ts";
import type { ImageProcessor } from "../engine/durable-tools.ts";
import {
  PROJECT_UPDATE_ENTRY,
  QUESTION_ANSWER_ENTRY,
  toUsage,
  USER_ENTRY,
  type UserEntryData,
} from "../engine/mapping.ts";
import { projectFilePath, readProjectFile } from "../files/project-files.ts";
import { listProjectPaths } from "../files/project-paths.ts";
import type { Logger } from "../logging/logger.ts";
import {
  expandTools,
  PROFILES,
  type Profile,
  parseProfile,
  profileFile,
  setOperating,
  startsOf,
  withOperating,
} from "../profiles/profiles.ts";
import { prompts } from "../prompts/registry.ts";
import { envelope } from "../provenance/envelope.ts";
import { createStubToolGroup } from "../providers/stub.ts";
import { folderFilesSection } from "../skills/folder-files.ts";
import { SkillService } from "../skills/service.ts";
import {
  type ConversationSkills,
  expandSkillCommand,
  expandSkillMentions,
  READ_TOOL,
  resolveSkills,
  type SkillLevels,
  skillsExtension,
  skillsList,
  skillText,
} from "../skills/skills.ts";
import { AGENT_TOOL } from "../tools/agent.ts";
import {
  AskSignal,
  answerSummary,
  checkAnswer,
  decisionText,
  type HeldQuestion,
  type WorkerLink,
  workerDecisions,
} from "../tools/ask.ts";
import {
  AgentMessage,
  ANCHOR_TASK,
  agentLive,
  decisionMessage,
  MESSAGE_TASK,
} from "../tools/background-agents.ts";
import { type AnswerMessage, reportOf } from "../tools/child-agent.ts";
import { type BriefingWork, briefing } from "./briefing.ts";
import {
  type Checkout,
  devPath,
  devWorktree,
  existingDevWorktree,
  mainTree,
  removeCheckout,
  syncDev,
} from "./checkouts.ts";
import {
  applyEdit as applyFileEdit,
  clashNote,
  coordinatorFile,
  coordinatorFolder,
  editablePath,
  editText,
  ensureCoordinatorFolder,
  type FileEdit,
  leadFile,
  operatingOutdated,
  parsePersona,
  readText,
  renderPersona,
  resetOperating,
  settleOperating,
  writeText,
} from "./coordinator-files.ts";
import {
  commitInDev,
  devAction,
  mergeAction,
  WORKSTATION_REPO,
} from "./dev.ts";
import { endTurn, takeFreeTurn, takeTurn } from "./folder-lock.ts";
import { gradeReport, retryMessage } from "./grade.ts";
import { nextRung, type Rung, rungsOf, startingRung } from "./ladder.ts";
import {
  ATHENA_NOTES_LIMIT,
  athenaNotesFile,
  notesFile,
  notesFrom,
  readNotes,
  writeNotes,
} from "./notes-file.ts";
import {
  applyEdit,
  parseSuggestions,
  putProposal,
  samePending,
} from "./proposals.ts";
import { type SearchHit, SearchIndex } from "./search.ts";
import {
  outcomeOf,
  outcomeRollup,
  putWork,
  rollupLine,
  workByHandoff,
  workKind,
  workTitle,
  workView,
} from "./work.ts";

/** The tools a side chat goes without: those that write files. */
const SIDE_LACKS: readonly string[] = ["write", "edit"];

/** How many inbox items Core keeps. */
const INBOX_KEEP = 100;
/** The signal a question for the owner parks on: `ask_human`, and admin steps waiting for approval. */
const ASK_SIGNAL = "workstation.ask-answer";
/** How many resolved questions Core keeps, so a stale card can say what happened to its question. */
const RESOLVED_KEEP = 50;

import type { SecretStore } from "../secrets/store.ts";
import {
  applySwitches,
  createToolCatalog,
  type ToolCatalog,
  type ToolGroupEntry,
  type ToolLevels,
} from "../tools/catalog.ts";
import { readOrigin, toolOrigin } from "../tools/origins.ts";
import { AgentsAdmin } from "./agents-admin.ts";
import {
  makeConversationFolder,
  makeProjectFolder,
  projectScratch,
  removeConversationFolder,
  workstationRoot,
} from "./folders.ts";
import type { ExtraSettings } from "./harness-settings.ts";
import { mergeOutcomeMessage } from "./merge-settle.ts";
import { controlsFor, providerOptionsExtension } from "./provider-options.ts";
import { Reports } from "./reports.ts";
import {
  decisionFrom,
  type RoutingLog,
  routingNote,
  routingQuestion,
} from "./routing.ts";
import { rootChoices, SkillsAdmin } from "./skills-admin.ts";
import {
  BASE,
  checkFolders,
  compactionFor,
  folderFor,
  fromStored,
  GENERAL,
  instructionLayers,
  instructionsFor,
  type ModelOptionValues,
  newId,
  profileOf,
  projectOf,
  type StoredConversation,
  type StoredInboxItem,
  type StoredQuestion,
  titleFrom,
  toStored,
  WorkspaceDoc,
  WorkspaceError,
  type WorkspaceState,
  workerDraft,
} from "./workspace.ts";

/** What can be switched on or off at the three levels. */
type SwitchKind = "tools" | "skills" | "agents";

const context: Context = BACKGROUND_CONTEXT;

export { DEFAULT_PAGE_SIZE };

/** The project a conversation works for: its section's, the one it coordinates, or its coordinator's. */
function projectAround(
  state: WorkspaceState,
  conversation: StoredConversation,
): WorkspaceState["projects"][number] | undefined {
  const byId = (id: string | undefined) =>
    id === undefined
      ? undefined
      : state.projects.find((project) => project.id === id);
  if (conversation.coordinatorOf !== undefined)
    return byId(conversation.coordinatorOf);
  if (conversation.workerOf !== undefined) {
    const parent = state.conversations.find(
      (item) => item.id === conversation.workerOf,
    );
    if (parent !== undefined && parent.id !== conversation.id)
      return projectAround(state, parent);
  }
  return projectOf(state, conversation).project;
}

/** Every unresolved question, and the newest resolved ones. */
function keepQuestions(questions: StoredQuestion[]): StoredQuestion[] {
  const resolved = questions
    .filter((item) => item.resolution !== undefined)
    .sort((a, b) => (b.resolution?.at ?? 0) - (a.resolution?.at ?? 0))
    .slice(0, RESOLVED_KEEP);
  const kept = new Set(resolved.map((item) => item.key));
  return questions.filter(
    (item) => item.resolution === undefined || kept.has(item.key),
  );
}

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

/** Run settings every conversation follows unless it sets its own: the machine's Preferences, read at each use. */
export type RunDefaults = {
  autoCompaction: boolean;
  /** Tool steps one answer may take; 0 is no limit. */
  maxTurns: number;
  /** Retries of a failed model request. */
  retries: number;
  /** Durable's compaction thresholds, in tokens; absent keeps Durable's own. */
  compaction?: {
    keepRecentTokens: number;
    backgroundTokens: number;
  };
  /**
   * The context limit in tokens (0: the model's whole window) and the share of it, in percent, at which older messages
   * are summarized. Each conversation's room for the answer is worked out from them and its model's window.
   */
  context?: { limit: number; summarizeAt: number };
};

/**
 * The room kept for the answer that makes a conversation summarize at `summarizeAt` percent of its limit: the window
 * less that point. Undefined when the model's window is unknown.
 */
export function reserveFor(
  window: number | undefined,
  context: { limit: number; summarizeAt: number },
): number | undefined {
  if (window === undefined || window <= 0) return undefined;
  const limit = context.limit > 0 ? Math.min(context.limit, window) : window;
  const at = Math.floor((limit * context.summarizeAt) / 100);
  return Math.max(1024, window - at);
}

const DEFAULT_RUN: RunDefaults = {
  autoCompaction: true,
  maxTurns: 0,
  retries: 3,
};

export type ConversationOptions = {
  /** A shorter-output form of a shell command (rtk), or undefined to run it as it is. */
  shorten?: (command: string) => Promise<string | undefined>;
  /** The Workstation folder as General sets it, `~` and all; empty for the default. */
  workstationFolder?: () => string;
  /** The owner's secrets: agents get them in the shell by name, masked in results, and are told their names. */
  secrets?: SecretStore;
  /** The run settings conversations follow by default; read at every use. */
  runDefaults?: () => RunDefaults;
  /** Durable's stream, retry, queue and recovery settings beyond `runDefaults`; read at every use. */
  harness?: () => ExtraSettings;
  /** Code mode's limits per script, read once when Core starts. Default 256 MB and Durable's 5 minutes. */
  codemode?: { memoryLimitBytes?: number; timeoutMs?: number };
  /** The SQLite file Durable keeps everything in. */
  storagePath: string;
  /** The search index's SQLite file; beside the storage unless given. */
  searchPath?: string;
  /** The owner's folder was used on another computer, never on this one: Athena is told to check its setup/. */
  newComputer?: boolean;
  /** Every provider and its auth; see providers.ts. */
  models: Models;
  /** The model a new conversation starts with. */
  defaultModel: ModelRef;
  /** Pause between the stub tool's output lines. */
  stubToolLineDelayMs: number;
  /** The model that names conversations, as provider/model; empty to name them after their first message. */
  titleModel?: () => string;
  /** A line on the subscriptions at or near their limit, for Athena and the coordinators; undefined when none is. */
  subscriptions?: () => string | undefined;
  /** Whether agents may hand work to the coding agents installed here (Preferences, Agents); off unless given. */
  externalAgents?: () => boolean;
  /** When to run the improvement review: "off", "after-work" or "nightly" (Preferences, Athena). */
  improvements?: () => string;
  /** Whether the background model reads each coordinator or Lead turn and keeps notes from it (Preferences, coordinator). */
  learning?: () => boolean;
  /** The picker's models when the model ladder is on (Preferences, Models & providers), else undefined. */
  modelLadder?: () => readonly string[] | undefined;
  /** Workstation's own repository, whose files proposals change in its dev worktree; this one unless given (tests). */
  workstationRepo?: string;
  /**
   * What a new conversation starts with when Preferences set it: a provider/model and a thinking level ("last": the
   * level used last). Read at every use; an empty or unknown model keeps the one used last.
   */
  /** Continue turns the last process left unfinished; on unless false (a preview on a copy of the data). */
  resume?: boolean;
  newConversation?: () => { model: string; thinking: string };
  /** The routing model as provider/model, empty for none; read at every message to a coordinator. */
  routingModel?: () => string;
  /** Where the routing model's decisions are kept. */
  routingLog?: RoutingLog;
  log: Logger;
  /** The owner's folder, whose `skills` folder holds the owner's Workstation skills. */
  workstationHome?: string;
  /**
   * This computer's own folder (`~/.workstation`): its discovery file, logs and sign-ins. The preview copies it and the
   * merge restarts the Core it names, so it must never be the owner's folder.
   */
  machineHome?: string;
  /** The owner's home folder, where skills are looked for; the real one unless given (tests). */
  userHome?: string;
  /** Admin mode and machine settings access for the global coordinator. */
  admin?: {
    mode: () => import("@workstation/protocol/settings").AdminMode;
    getSettings: () => Record<string, unknown>;
    setSetting: (key: string, value: unknown) => Promise<void>;
  };
};

/** How much of the first message the title model reads: enough to know the subject, and cheap. */
const TITLE_INPUT_CHARS = 1500;

type Client = (event: ServerEvent) => void;
type WorkspaceClient = (workspace: Workspace) => void;

/** A rough token estimate: four characters a token. */
const tokens = (chars: number) => Math.ceil(chars / 4);

/** Whether two tool lists hold the same tools in the same order. */
function sameNames(
  have: readonly { name: string }[],
  want: readonly { name: string }[],
): boolean {
  return (
    have.length === want.length &&
    have.every((tool, index) => tool.name === want[index]?.name)
  );
}

/**
 * Durable's one store: the coordinator, every project's conversations, and the workspace document that files them.
 * Workspace changes run one at a time, so each reads what the last one wrote.
 */
export class ConversationHost {
  readonly #harness: Harness;
  readonly #log: Logger;
  readonly #defaultModel: ModelRef;
  readonly #models: Models;
  readonly #titleModel: () => string;
  readonly #subscriptions: () => string | undefined;
  readonly #improvements: () => string;
  readonly #modelLadder: () => readonly string[] | undefined;
  readonly #learning: () => boolean;
  /** When each coordinator or Lead conversation was last read for notes, and those being read now. */
  readonly #learnedAt = new Map<number, number>();
  readonly #learning_ = new Set<number>();
  readonly #externalAgents: () => boolean;
  readonly #repo: string;
  readonly #newConversation: () => { model: string; thinking: string };
  readonly #routingModel: () => string;
  readonly #routingLog: RoutingLog | undefined;
  readonly #runDefaults: () => RunDefaults;
  readonly #tools: ToolCatalog;
  readonly #secrets: SecretStore | undefined;
  readonly #workstationFolder: (() => string) | undefined;
  readonly #newComputer: boolean;
  /** Who each conversation that has become an agent lists in its prompt, from that agent's file. */
  readonly #activeLists = new Map<number, Profile["agents"]>();
  readonly #skills: SkillService;
  readonly #skillsAdmin: SkillsAdmin;
  readonly #agentsAdmin: AgentsAdmin;
  readonly #agents: AgentService;
  #state: WorkspaceState;
  readonly #channels = new Map<number, Promise<Channel>>();
  readonly #workspaceClients = new Set<WorkspaceClient>();
  #busy = new Set<number>();
  /** Busy conversations' state for the lists: when their work started and whether it waits on the owner. */
  #activity = new Map<number, { since: number; waiting: boolean }>();
  /** Set while Core stops gracefully: no new turns start. */
  #draining = false;
  #mergeTimer: ReturnType<typeof setInterval> | undefined;
  #mergeScan: Promise<void> | undefined;
  readonly #mergeJournal: string;
  readonly #replayedMerges = new Set<string>();
  readonly #interruptedMerges = new Set<string>();
  /** Checks every half hour whether the nightly improvement review is due (between 2 and 5 at night, once a day). */
  readonly #nightly = setInterval(
    () => {
      if (!["nightly", "both"].includes(this.#improvements()) || this.#draining)
        return;
      const now = new Date();
      if (now.getHours() < 2 || now.getHours() >= 5) return;
      const tonight = new Date(now);
      tonight.setHours(2, 0, 0, 0);
      if ((this.#state.improvedAt ?? 0) >= tonight.getTime()) return;
      void this.reviewImprovements().catch((error: unknown) =>
        this.#log.warn(`improvement review: ${String(error)}`),
      );
    },
    30 * 60 * 1000,
  ).unref();
  /** The folders Athena's own edits hold now (refuseEdit). */
  readonly #editTurns = new Set<string>();
  /** Why each conversation's last run ended without an answer, read from Durable when it stops being busy. */
  readonly #failures = new Map<number, string>();
  #reports = new Reports();
  /** The index over past conversations, for `admin_search`; derived, and rebuilt when deleted. */
  #search: SearchIndex | undefined;
  /** Fits images sent in messages to the model. */
  #images: ImageProcessor | undefined;
  /** The task graph as clients see it, and its JSON, to publish only changes. */
  #tasks: TaskInfo[] = [];
  /** When this process first saw each live task, for how long it has run. */
  readonly #taskSeen = new Map<number, number>();
  #tasksJson = "[]";
  #graph: TaskGraphWatch | undefined;
  #queue: Promise<unknown> = Promise.resolve();
  /** Run once the change being made is stored and published, such as disconnecting a deleted conversation's viewers. */
  #afterPublish: (() => void)[] = [];
  /** How each question being answered now was answered, by key, until its record says so. */
  readonly #questionAnswers = new Map<
    string,
    NonNullable<QuestionInfo["resolution"]>
  >();
  /** Questions whose answer is being delivered now: a second answer meanwhile is refused. */
  readonly #answering = new Set<string>();

  private constructor(
    harness: Harness,
    state: WorkspaceState,
    options: ConversationOptions,
    tools: ToolCatalog,
  ) {
    this.#harness = harness;
    this.#tools = tools;
    this.#state = state;
    this.#secrets = options.secrets;
    this.#workstationFolder = options.workstationFolder;
    this.#newComputer = options.newComputer === true;
    const home =
      options.workstationHome ?? dirname(dirname(options.storagePath));
    const machineHome = options.machineHome ?? home;
    this.#mergeJournal = join(machineHome, "core", "merges.jsonl");
    this.#skills = new SkillService({
      ...(options.userHome === undefined ? {} : { userHome: options.userHome }),
      workstationHome: home,
    });
    this.#skillsAdmin = new SkillsAdmin(this.#skills, {
      state: () => this.#state,
      change: (change) => this.#change(change),
    });
    this.#agents = new AgentService({
      ...(options.userHome === undefined ? {} : { userHome: options.userHome }),
      folders: () => ({
        custom: this.#state.customAgentRoots ?? [],
        hidden: this.#state.hiddenAgentRoots ?? [],
        removed: this.#state.removedAgentRoots ?? [],
      }),
    });
    this.#agentsAdmin = new AgentsAdmin(this.#agents, {
      state: () => this.#state,
      change: (change) => this.#change(change),
    });
    this.#log = options.log;
    admin.ops = {
      workspace: () => this.workspace(),
      scopeOf: (id) => {
        if (id === this.coordinatorId) return { kind: "global" };
        const stored = this.#state.conversations.find((item) => item.id === id);
        if (stored === undefined || stored.workerOf !== undefined)
          return undefined;
        // A project coordinator, or an ordinary conversation in a project that switched the tools on: that project only.
        const projectId =
          stored.coordinatorOf ?? projectOf(this.#state, stored).project?.id;
        return projectId === undefined
          ? undefined
          : { kind: "project", projectId };
      },
      ...(options.admin === undefined
        ? {}
        : {
            adminMode: options.admin.mode,
            getSettings: options.admin.getSettings,
            setSetting: options.admin.setSetting,
          }),
      createConversation: (input, from) => this.createConversation(input, from),
      openProjectCoordinator: (projectId) =>
        this.openProjectCoordinator(projectId, {}),
      reportProject: (id, report) => this.#reportProject(id, report),
      isHandoff: (id, handoff) => this.#isHandoff(id, handoff),
      saveQuestion: (id, callId, saved) => this.saveQuestion(id, callId, saved),
      answerQuestion: (id, callId, answer) =>
        this.answer(id, { callId, answer }),
      sendMessage: (id, message, from) => this.send(id, message, from),
      senderOf: (id) => this.#senderOf(id),
      clearCoordinator: () => this.clearCoordinator(),
      updateCoordinator: (patch) => this.updateCoordinator(patch),
      editCoordinatorFile: (file, edit) => this.editCoordinatorFile(file, edit),
      editLead: (projectId, edit) => this.editLead(projectId, edit),
      remember: (scope, text) => this.remember(scope, text),
      forget: (id, scope) => this.forget(id, scope),
      updateConversation: (id, patch) => this.updateConversation(id, patch),
      deleteConversation: (id) => this.deleteConversation(id),
      createProject: (input) => this.createProject(input),
      updateProject: (id, patch) => this.updateProject(id, patch),
      deleteProject: (id) => this.deleteProject(id),
      createSection: (projectId, input) => this.createSection(projectId, input),
      updateSection: (id, patch) => this.updateSection(id, patch),
      deleteSection: (id) => this.deleteSection(id),
      makeFolder: (path) => this.#makeWorkspaceFolder(path),
      usage: () => this.usageBreakdown(),
      routingDecisions: () => this.routingDecisions(),
      work: () => this.workspace().work ?? [],
      proposals: () => this.#state.proposals ?? [],
      reviewMemory: () => this.reviewMemory(),
      reviewImprovements: () => this.reviewImprovements(),
      dev: (action) => devAction(action, machineHome, options.workstationHome),
      merge: (request) => mergeAction(request, machineHome),
      search: (query, projectId, limit) =>
        this.searchConversations(query, { projectId, limit }),
      recordWork: (input) => this.recordWork(input),
      updateWork: (id, patch, projectId) =>
        this.updateWork(id, patch, projectId),
    };
    workers.register = (parentId, childId, task, checkout) =>
      this.#registerWorker(parentId, childId, task, checkout);
    workers.outsideRun = (run) => this.#outsideRun(run);
    workers.checkoutOf = (id) =>
      this.#state.conversations.find((item) => item.id === id)?.checkout;
    agentDefs.checkout = async (parentId, key) => {
      const parent = this.#state.conversations.find(
        (item) => item.id === parentId,
      );
      if (parent?.coordinatorOf === undefined) return undefined;
      const project = this.#state.projects.find(
        (item) => item.id === parent.coordinatorOf,
      );
      const folder = project?.folders[0];
      if (project?.isolation !== true || folder === undefined) return undefined;
      const dev = await devWorktree(folder);
      if (dev !== undefined) {
        // One dev worktree per repository: its workers take turns in it, and each turn starts from the main branch's
        // latest commits when nothing is left uncommitted.
        await takeTurn(dev.path, key);
        const synced = await syncDev(dev).catch(() => "");
        this.#log.info(
          `project ${project.id}: dev worktree ${dev.path}: ${synced}`,
        );
        return dev;
      }
      // Outside git there is no worktree to give: the project's workers take turns in its folder instead.
      this.#log.info(
        `project ${project.id}: ${folder} is not a git repository with a commit, so its workers take turns`,
      );
      await takeTurn(folder, key);
      return undefined;
    };
    workers.senderOf = (id) => this.#senderOf(id);
    workers.asking = (id, asking) => this.#setAsking(id, asking);
    workerDecisions.hold = (question) => this.#holdQuestion(question);
    workers.grade = (childId, text, retried) =>
      this.#grade(childId, text, retried);
    workers.reported = async (report) => {
      await this.#settleWork(
        (row) => row.conversationId === report.childId,
        report.outcome === "answered"
          ? "done"
          : report.outcome === "questions"
            ? "blocked"
            : "failed",
        report.text,
      );
      if (report.deliveredToWaiter) return;
      await this.addInbox({
        key: report.key,
        kind: "worker_report",
        conversationId: report.parentId,
        title:
          this.#state.conversations.find((item) => item.id === report.childId)
            ?.title ?? `Background agent in ${this.#titleOf(report.parentId)}`,
        text: report.text,
        outcome: report.outcome,
      });
    };
    delegation.order = () => this.#delegationOrder();
    agentDefs.listed = (id) =>
      profileOf(
        this.#state,
        this.#state.conversations.find((item) => item.id === id),
      )?.agents ??
      // The agent a conversation has become says who it lists, as a profile does.
      this.#activeLists.get(id) ??
      "none";
    // The owner's own files may replace Workstation's profiles: read them before the first answer.
    void this.#agents.scan(undefined).catch(() => undefined);
    agentDefs.worker = (id, role, checkout) => {
      const stored = this.#state.conversations.find((item) => item.id === id);
      if (stored === undefined) return undefined;
      const draft: StoredConversation = {
        ...workerDraft(stored),
        ...(checkout === undefined ? {} : { checkout }),
      };
      const instructions = this.#instructions(this.#state, draft, role);
      // A child has a copy of its parent's tools, Core's own and a coordinator's alike.
      return { instructions };
    };
    agentDefs.lookup = async (id) => {
      const stored = this.#state.conversations.find((item) => item.id === id);
      if (stored === undefined) return [];
      const scan = await this.#agents.scan(folderFor(this.#state, stored));
      return switchedOn(
        resolveAgents(scan.agents, this.#agentLevels(this.#state, stored)),
      );
    };
    this.#defaultModel = options.defaultModel;
    this.#models = options.models;
    this.#titleModel = options.titleModel ?? (() => "");
    this.#subscriptions = options.subscriptions ?? (() => undefined);
    this.#improvements = options.improvements ?? (() => "off");
    this.#modelLadder = options.modelLadder ?? (() => undefined);
    this.#learning = options.learning ?? (() => false);
    this.#externalAgents = options.externalAgents ?? (() => false);
    this.#repo = options.workstationRepo ?? WORKSTATION_REPO;
    this.#newConversation =
      options.newConversation ?? (() => ({ model: "", thinking: "last" }));
    this.#routingModel = options.routingModel ?? (() => "");
    this.#routingLog = options.routingLog;
    this.#runDefaults = options.runDefaults ?? (() => DEFAULT_RUN);
  }

  static async open(options: ConversationOptions): Promise<ConversationHost> {
    const { models } = options;
    const registry = createRegistry();
    // Images are prepared in a worker thread that starts on first use; code mode's sandbox loads QuickJS on first use.
    const codemode = new CodemodeSandbox({
      memoryLimitBytes: options.codemode?.memoryLimitBytes ?? 256 * 1024 * 1024,
      ...(options.codemode?.timeoutMs === undefined
        ? {}
        : { timeoutMs: options.codemode.timeoutMs }),
    });
    const run = () => options.runDefaults?.() ?? DEFAULT_RUN;
    let created: ConversationHost | undefined;
    const images = await createNodePiImages();
    const tools = createToolCatalog(
      [createStubToolGroup({ lineDelayMs: options.stubToolLineDelayMs })],
      {
        images,
        codemode,
        ...(options.secrets === undefined
          ? {}
          : {
              secrets: {
                values: (id: number) =>
                  (options.secrets as SecretStore).values(
                    created?.projectIdOf(id),
                  ),
                all: () => (options.secrets as SecretStore).allValues(),
              },
            }),
        ...(options.shorten === undefined ? {} : { shorten: options.shorten }),
        support: [
          skillsExtension(
            async (id) => created?.conversationSkills(id) ?? undefined,
          ),
          defineExtension({
            name: "workstation-edit-turns",
            hooks: [
              hook(ToolTask, {
                beforeTool: async (call, api) => {
                  if (call.name !== "write" && call.name !== "edit")
                    return undefined;
                  const block = await created?.refuseEdit(
                    Number(api.conversationId),
                    String(call.arguments.path ?? ""),
                  );
                  return block === undefined ? undefined : { block };
                },
              }),
            ],
          }),
          providerOptionsExtension(
            (id) => created?.providerOptionsOf(id) ?? undefined,
          ),
        ],
      },
    );
    tools.install(registry);
    const reports = new Reports();
    const onReport = (report: Report) => {
      options.log.error(`durable reported ${report.kind}`, {
        error: report.error,
      });
      reports.add(report);
      created?.publishReports();
    };
    const storage = await openNodeSqliteStorage(options.storagePath);
    let harness: Harness | undefined;
    try {
      harness = await Harness.open(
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
                maxRetries: retries,
              },
            };
          },
          // No attribution headers: Workstation does not say its requests come from pi.
          identity: { attribution: null },
          // Folder tools run in the conversation's folder; a conversation without one gets none (see #agentFor).
          env: ({ cwd }) =>
            cwd === undefined ? undefined : new NodeExecutionEnv({ cwd }),
        },
        context,
      );
      // Scripts still running when Core stops resume in the next process's sandbox.
      void harness.closed.then(() => codemode.close());
      // The root conversation is the coordinator. Before projects it was the one conversation, so its history stays.
      const root = await harness.root(context, {
        agent: { model: options.defaultModel },
      });
      const stored = await harness.snapshot(WorkspaceDoc, context);
      let state = fromStored(stored ?? WorkspaceDoc.definition.initial());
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
          Object.assign(await tx.doc(WorkspaceDoc), toStored(first));
        }, context);
      }
      // Every conversation keeps its own model and thinking level, so none follows a later change of the defaults.
      const model = state.model ?? options.defaultModel;
      const thinkingLevel = state.thinkingLevel ?? "off";
      state = {
        ...state,
        conversations: state.conversations.map((conversation) => ({
          ...conversation,
          model: conversation.model ?? model,
          thinkingLevel: conversation.thinkingLevel ?? thinkingLevel,
        })),
      };
      const host = new ConversationHost(harness, state, options, tools);
      created = host;
      host.#reports = reports;
      host.#images = images;
      host.#search = new SearchIndex(
        options.searchPath ??
          join(dirname(options.storagePath), "search.sqlite"),
      );
      await host.#syncCoordinator();
      await host.#watchBusy();
      await host.#reconcileStandalone();
      const ended = host.#readFailures(
        host.#state.conversations
          .map((conversation) => conversation.id)
          .filter((id) => !host.#busy.has(id)),
      );
      // Continue whatever the last process left unfinished, such as an answer a crash cut off.
      if (options.resume !== false) {
        harness.resume();
        host.#startMergeRecovery();
      }
      void ended.then((found) => host.#closeEndedWorkers(found));
      return host;
    } catch (error) {
      await harness?.close(context).catch(() => {});
      if (error instanceof Error && /has newer version/.test(error.message)) {
        throw new StorageTooNew(options.storagePath, error.message);
      }
      throw error;
    }
  }

  // ---- The workspace

  get coordinatorId(): number {
    return this.#state.coordinator ?? 0;
  }

  workspace(): Workspace {
    const state = this.#state;
    return {
      coordinator: this.coordinatorId,
      profile: state.profile,
      projects: state.projects,
      sections: state.sections,
      conversations: state.conversations.map((conversation) =>
        this.#info(state, conversation),
      ),
      ...(this.#tasks.length === 0 ? {} : { tasks: this.#tasks }),
      ...(this.#reports.items.length === 0
        ? {}
        : { reports: [...this.#reports.items] }),
      ...(state.inbox === undefined || state.inbox.length === 0
        ? {}
        : { inbox: state.inbox.map(({ key: _key, ...item }) => item) }),
      ...(state.notes === undefined || state.notes.length === 0
        ? {}
        : { notes: state.notes }),
      ...(state.personalization === undefined
        ? {}
        : { personalization: state.personalization }),
      ...this.#questionsShown(state),
      ...this.#workShown(state),
      ...this.#proposalsShown(state),
    };
  }

  #proposalsShown(state: WorkspaceState): { proposals?: Proposal[] } {
    return state.proposals === undefined || state.proposals.length === 0
      ? {}
      : { proposals: state.proposals };
  }

  // ---- Proposals (proposals.ts): changes agents suggest, which the owner approves or rejects

  /** Adds a pending proposal, unless the same one is pending already. */
  propose(
    input: Omit<Proposal, "id" | "state" | "createdAt" | "decidedAt" | "error">,
  ): Promise<Proposal | undefined> {
    return this.#change(async (state) => {
      const list = state.proposals ?? [];
      if (samePending(list, input)) return { state, result: undefined };
      const item: Proposal = {
        ...input,
        id: newId().slice(0, 8),
        state: "pending",
        createdAt: Date.now(),
      };
      return {
        state: { ...state, proposals: putProposal(list, item) },
        result: item,
      };
    });
  }

  /** The owner's decision: approving applies the change at once, and a failure is kept with its reason. */
  async decideProposal(
    id: string,
    decision: "approve" | "reject",
  ): Promise<Proposal> {
    const found = (this.#state.proposals ?? []).find((item) => item.id === id);
    if (found === undefined) throw new WorkspaceError(404, "No such proposal.");
    // A change Core made itself waits for the owner too: keeping it changes nothing, rejecting it reverts it.
    const made =
      found.auto === true &&
      found.state === "applied" &&
      found.decidedAt === undefined;
    if (found.state !== "pending" && !made)
      throw new WorkspaceError(409, `That proposal is already ${found.state}.`);
    let next: Proposal = { ...found, decidedAt: Date.now() };
    if (made) {
      if (decision === "reject")
        try {
          await this.#applyProposal(found, true);
          next = { ...next, state: "reverted" };
        } catch (error) {
          next = {
            ...next,
            state: "failed",
            error: `Could not revert: ${error instanceof Error ? error.message : String(error)}`,
          };
        }
    } else if (decision === "reject") next = { ...next, state: "rejected" };
    else
      try {
        await this.#applyProposal(found);
        next = { ...next, state: "applied" };
      } catch (error) {
        next = {
          ...next,
          state: "failed",
          error: error instanceof Error ? error.message : String(error),
        };
      }
    return this.#change(async (state) => ({
      state: {
        ...state,
        proposals: putProposal(state.proposals ?? [], next),
      },
      result: next,
    }));
  }

  /** Makes a proposal's change, or with `undo` takes it back: a note dropped again, an edit swapped back. */
  async #applyProposal(proposal: Proposal, undo = false): Promise<void> {
    if (proposal.note !== undefined) {
      const { scope, text } = proposal.note;
      const action = undo
        ? proposal.note.action === "add"
          ? "remove"
          : "add"
        : proposal.note.action;
      if (action === "add") {
        await this.remember(scope, text);
        return;
      }
      await this.#readNotes(scope);
      const note = (this.#state.notes ?? []).find(
        (item) => item.scope === scope && item.text === text.trim(),
      );
      if (note === undefined) throw new Error("That note is no longer there.");
      await this.forget(note.id, scope);
      return;
    }
    const target = await this.#proposalTarget(proposal);
    const before = proposal.before ?? "";
    const after = proposal.after ?? "";
    if (undo && before === "")
      throw new Error("An appended passage is not taken back here.");
    if (undo) await applyEdit(target, after, before);
    else await applyEdit(target, before, after);
    // A change in her folder is read again; its history is the owner's own git, if they track the folder.
    const folder = coordinatorFolder(this.#root());
    if (!relative(folder, target).startsWith(".."))
      await this.#syncCoordinator();
    // A change to Workstation's own files is a commit on the dev branch, which a merge then carries.
    if (target !== proposal.target)
      await commitInDev(
        this.#repo,
        target,
        `Proposal ${proposal.id}: ${proposal.reason}`.slice(0, 200),
      );
  }

  /** The delegation order as it applies now: the owner's, with the coding agents off unless external agents are on. */
  #delegationOrder(): DelegationOrder {
    return effectiveOrder(
      this.#state.delegationOrder ?? DEFAULT_ORDER,
      this.#externalAgents(),
    );
  }

  /** Where a file proposal is applied: Workstation's own files in its dev worktree, any other file in place. */
  async #proposalTarget(proposal: Proposal): Promise<string> {
    const inside = relative(this.#repo, proposal.target);
    if (inside.startsWith("..") || isAbsolute(inside)) return proposal.target;
    // Without a dev worktree the change is made in the checkout itself, left uncommitted for the owner.
    const dev = await existingDevWorktree(this.#repo);
    return dev === undefined ? proposal.target : join(dev.path, inside);
  }

  /**
   * Makes a change at once and keeps it as a proposal the owner may revert from the Inbox. Returns it, or undefined
   * when the same change is pending already.
   */
  async #applyNow(
    input: Omit<
      Proposal,
      "id" | "state" | "createdAt" | "decidedAt" | "error" | "auto"
    >,
  ): Promise<Proposal | undefined> {
    const made = await this.propose({ ...input, auto: true });
    if (made === undefined) return undefined;
    let next: Proposal;
    try {
      await this.#applyProposal(made);
      next = { ...made, state: "applied" };
    } catch (error) {
      next = {
        ...made,
        state: "failed",
        decidedAt: Date.now(),
        error: error instanceof Error ? error.message : String(error),
      };
    }
    return this.#change(async (state) => ({
      state: { ...state, proposals: putProposal(state.proposals ?? [], next) },
      result: next,
    }));
  }

  /** After a coordinator or Lead turn: the background model reads it and keeps what is worth remembering. */
  #learnFrom(id: number): void {
    const stored = this.#state.conversations.find((item) => item.id === id);
    const lead = stored?.coordinatorOf;
    if (
      !this.#learning() ||
      this.#draining ||
      this.#learning_.has(id) ||
      this.#backgroundModel() === undefined ||
      (id !== this.coordinatorId && lead === undefined)
    )
      return;
    this.#learning_.add(id);
    void this.reviewMemory({ conversationId: id, scope: lead })
      .catch((error: unknown) =>
        this.#log.warn(`learning from conversation ${id}: ${String(error)}`),
      )
      .finally(() => this.#learning_.delete(id));
  }

  /**
   * The improvement review: the background model reads finished work (one ledger row's conversation, or everything
   * since the last review for the nightly one) with the agents' instruction files, and proposes small edits for the
   * owner to approve. Returns the proposals it made.
   */
  async reviewImprovements(row?: WorkItem): Promise<Proposal[]> {
    const index = this.#search;
    if (index === undefined) return [];
    const now = Date.now();
    await this.searchConversations("", {});
    const state = this.#state;
    const since =
      row?.createdAt ??
      Math.max(state.improvedAt ?? 0, now - 24 * 60 * 60 * 1000);
    const ids =
      row === undefined
        ? state.conversations.map((item) => item.id)
        : [row.conversationId, row.requestedBy].filter(
            (id): id is number => id !== undefined,
          );
    const titles = new Map(
      state.conversations.map((item) => [item.id, item.title]),
    );
    const lines = index.recent(since, new Set(ids), 30_000);
    const made: Proposal[] = [];
    const dev = await existingDevWorktree(this.#repo);
    const tree = dev?.path ?? this.#repo;
    if (lines.length > 0) {
      const files = new Map<string, { target: string; text: string }>();
      for (const name of ["athena.md", "coordinator.md", "worker.md"]) {
        const rel = join("apps", "core", "src", "profiles", name);
        const text = await readFile(join(tree, rel), "utf8").catch(
          () => undefined,
        );
        if (text !== undefined)
          files.set(name, { target: join(this.#repo, rel), text });
      }
      // Her own files and the Lead's, which Core changes at once (the owner can revert from the Inbox).
      const own: [string, string][] = [];
      if (this.#workstationFolder !== undefined) {
        const root = this.#root();
        own.push(
          ["persona.md", coordinatorFile(root, "persona")],
          ["operating.md", coordinatorFile(root, "operating")],
        );
        const project = state.projects.find(
          (item) => item.id === row?.projectId,
        );
        if (project !== undefined)
          own.push(["lead.md", leadFile(root, project.name)]);
      }
      const owned = new Set<string>();
      for (const [name, target] of own) {
        const text = await readText(target);
        if (text === undefined) continue;
        files.set(name, { target, text });
        owned.add(target);
      }
      const input = [
        ...[...files].map(
          ([name, file]) => `File ${name}:\n<<<\n${file.text}\n>>>`,
        ),
        "",
        row === undefined
          ? "Conversations since the last review:"
          : `The work: ${row.title} (${row.state}${row.result === undefined ? "" : `: ${row.result}`})`,
        ...lines.map(
          (line) =>
            `[${titles.get(line.conversationId) ?? line.conversationId}] ${line.role === "user" ? "Message" : "Agent"}: ${line.text}`,
        ),
      ].join("\n");
      const answer = await this.#askBackground(
        prompts.text("review.improvements"),
        input,
      );
      for (const item of parseSuggestions(answer).slice(0, 3)) {
        const file = files.get(item.file?.trim() ?? "");
        const before = item.before ?? "";
        const after = item.after ?? "";
        if (file === undefined || before === "" || before === after) continue;
        // Only an edit that applies: its passage is in the file once.
        if (file.text.split(before).length !== 2) continue;
        const change = {
          kind: "instructions" as const,
          target: file.target,
          before,
          after,
          reason:
            item.reason?.trim().slice(0, 300) || "From the improvement review.",
          ...(row?.conversationId === undefined
            ? {}
            : { conversationId: row.conversationId }),
        };
        const proposal = owned.has(file.target)
          ? await this.#applyNow(change)
          : await this.propose(change);
        if (proposal !== undefined) made.push(proposal);
      }
    }
    if (row === undefined)
      await this.#change(async (current) => ({
        state: { ...current, improvedAt: now },
        result: undefined,
      }));
    return made;
  }

  /** The owner's cheap background model (Preferences, Conversation titles), or undefined when none is chosen. */
  #backgroundModel() {
    const ref = this.#titleModel().trim();
    const slash = ref.indexOf("/");
    if (slash <= 0) return undefined;
    return this.#models.getModel(ref.slice(0, slash), ref.slice(slash + 1));
  }

  /** Asks the background model one question and returns its text. */
  async #askBackground(system: string, text: string): Promise<string> {
    const model = this.#backgroundModel();
    if (model === undefined)
      throw new WorkspaceError(
        409,
        "Choose a background model first: Preferences, Models, Conversation titles.",
      );
    const answer = await this.#models.completeSimple(
      model,
      {
        systemPrompt: system,
        messages: [{ role: "user", content: text, timestamp: Date.now() }],
      },
      { maxTokens: 2000, signal: AbortSignal.timeout(120_000) },
    );
    if (answer.stopReason === "error")
      throw new WorkspaceError(
        502,
        `The background model failed: ${answer.errorMessage ?? "no reason given"}`,
      );
    return answer.content
      .map((part) => (part.type === "text" ? part.text : ""))
      .join("");
  }

  /**
   * The memory review: the background model reads what was said since the last review (a day back at most, the first
   * time) and the notes as they are, and proposes notes to add or drop. Returns the proposals it made.
   */
  async reviewMemory(
    only:
      | { conversationId: number; scope: string | undefined }
      | undefined = undefined,
  ): Promise<Proposal[]> {
    const index = this.#search;
    if (index === undefined) return [];
    const now = Date.now();
    // One conversation's turn (after it, see #learnFrom): what it said since it was last read, an hour back at most.
    const since =
      only === undefined
        ? Math.max(this.#state.reviewedAt ?? 0, now - 24 * 60 * 60 * 1000)
        : Math.max(
            this.#learnedAt.get(only.conversationId) ?? 0,
            now - 60 * 60 * 1000,
          );
    await this.searchConversations("", {});
    const state = this.#state;
    const titles = new Map(
      state.conversations.map((item) => [item.id, item.title]),
    );
    const lines = index.recent(
      since,
      new Set(only === undefined ? titles.keys() : [only.conversationId]),
      30_000,
    );
    if (only !== undefined) this.#learnedAt.set(only.conversationId, now);
    await this.#readNotes("global");
    for (const project of state.projects) await this.#readNotes(project.id);
    const notes = this.#state.notes ?? [];
    const scopeName = (scope: string) =>
      scope === "global"
        ? "global"
        : (state.projects.find((item) => item.id === scope)?.name ?? scope);
    const input = [
      "Notes now:",
      ...(notes.length === 0
        ? ["(none)"]
        : notes.map((note) => `- [${scopeName(note.scope)}] ${note.text}`)),
      "",
      `Projects: ${state.projects.map((item) => item.name).join(", ") || "(none)"}`,
      "",
      "Conversations since the last review:",
      ...(lines.length === 0
        ? ["(nothing new)"]
        : lines.map(
            (line) =>
              `[${titles.get(line.conversationId) ?? line.conversationId}] ${line.role === "user" ? "Message" : "Agent"}: ${line.text}`,
          )),
    ].join("\n");
    const made: Proposal[] = [];
    if (lines.length > 0) {
      const answer = await this.#askBackground(
        prompts.text("review.memory"),
        input,
      );
      for (const item of parseSuggestions(answer).slice(0, 8)) {
        const text = item.text?.trim() ?? "";
        const action: "add" | "remove" =
          item.action === "remove" ? "remove" : "add";
        const raw = item.scope?.trim() ?? "global";
        const project = state.projects.find(
          (p) => p.id === raw || p.name.toLowerCase() === raw.toLowerCase(),
        );
        // A Lead keeps notes for its own project only.
        const scope = only?.scope ?? project?.id ?? "global";
        if (text === "" || text.length > 600) continue;
        if (
          action === "remove" &&
          !notes.some((note) => note.scope === scope && note.text === text)
        )
          continue;
        const target =
          scope === "global"
            ? athenaNotesFile(this.#root())
            : notesFile(this.#root(), project?.name ?? scope);
        const change = {
          kind: "note" as const,
          target,
          note: { scope, action, text },
          reason:
            item.reason?.trim().slice(0, 300) || "From the memory review.",
          ...(only === undefined
            ? {}
            : { conversationId: only.conversationId }),
        };
        // After a turn, a fact is kept at once; dropping a note always waits for the owner.
        const proposal =
          only !== undefined && action === "add"
            ? await this.#applyNow(change)
            : await this.propose(change);
        if (proposal !== undefined) made.push(proposal);
      }
    }
    if (only === undefined)
      await this.#change(async (current) => ({
        state: { ...current, reviewedAt: now },
        result: undefined,
      }));
    return made;
  }

  /** The ledger as the screens show it: rows with a question waiting for the owner read `waiting_on_owner`. */
  #workShown(state: WorkspaceState): { work?: WorkItem[] } {
    if (state.work === undefined || state.work.length === 0) return {};
    return {
      work: workView(state.work, this.#questionsShown(state).questions ?? []),
    };
  }

  // ---- The work ledger (work.ts)

  /** Adds a row to the ledger, or with `handoff` of a follow-up, moves the earlier row back to running. */
  async recordWork(input: {
    title: string;
    owner: WorkItem["owner"];
    projectId?: string | undefined;
    conversationId?: number | undefined;
    requestedBy?: number | undefined;
    state?: WorkItem["state"];
    handoff?: string | undefined;
    followUp?: string | undefined;
    result?: string | undefined;
    kind?: WorkItem["kind"];
  }): Promise<WorkItem> {
    const row = await this.#change(async (state) => {
      const work = state.work ?? [];
      // A replayed delegation carries the same handoff: its row is already there.
      const same =
        input.handoff === undefined
          ? undefined
          : workByHandoff(work, input.handoff);
      if (same !== undefined) return { state, result: same };
      const now = Date.now();
      const previous =
        input.followUp === undefined
          ? undefined
          : workByHandoff(work, input.followUp);
      // A completed handoff is a separate piece of work; keep its result intact.
      const earlier =
        previous?.state === "done" || previous?.state === "failed"
          ? undefined
          : previous;
      const item: WorkItem =
        earlier !== undefined
          ? {
              ...earlier,
              state: input.state ?? "running",
              handoffs: [
                ...(earlier.handoffs ?? []),
                ...(input.handoff === undefined ? [] : [input.handoff]),
              ],
              updatedAt: now,
            }
          : {
              id: newId().slice(0, 8),
              title: workTitle(input.title),
              owner: input.owner,
              ...(input.projectId === undefined
                ? {}
                : { projectId: input.projectId }),
              ...(input.conversationId === undefined
                ? {}
                : { conversationId: input.conversationId }),
              ...(input.requestedBy === undefined
                ? {}
                : { requestedBy: input.requestedBy }),
              state: input.state ?? "running",
              ...(input.result === undefined || input.result.trim() === ""
                ? {}
                : { result: input.result.trim() }),
              ...(input.handoff === undefined
                ? {}
                : { handoffs: [input.handoff] }),
              kind: input.kind ?? workKind(input.title),
              createdAt: now,
              updatedAt: now,
            };
      if (
        earlier !== undefined &&
        item.state !== "done" &&
        item.state !== "failed"
      )
        delete item.outcome;
      return {
        state: {
          ...state,
          work: putWork(work, item),
        },
        result: item,
      };
    });
    // The first answer can already be durable before admin_delegate records its row.
    if (
      row.owner === "worker" &&
      row.projectId === undefined &&
      row.conversationId !== undefined &&
      !this.#busy.has(row.conversationId)
    )
      await this.#reconcileStandalone([row.conversationId]);
    return row;
  }

  /** A coding agent's session in the ledger: its row made on the first run, moved along by every later one. */
  #outsideRun(run: Parameters<typeof workers.outsideRun>[0]): Promise<void> {
    return this.#change(async (state) => {
      const work = state.work ?? [];
      const now = Date.now();
      const earlier = work.find((item) => item.session?.id === run.sessionId);
      const caller = state.conversations.find(
        (item) => item.id === run.conversationId,
      );
      const projectId =
        caller === undefined
          ? undefined
          : (caller.coordinatorOf ?? projectOf(state, caller).project?.id);
      const item: WorkItem = {
        ...(earlier ?? {
          id: newId().slice(0, 8),
          title: workTitle(`${run.agent}: ${run.task}`),
          owner: "worker" as const,
          ...(projectId === undefined ? {} : { projectId }),
          conversationId: run.conversationId,
          requestedBy: run.conversationId,
          session: { agent: run.agent, id: run.sessionId, cwd: run.cwd },
          kind: workKind(run.task),
          model: run.agent,
          createdAt: now,
        }),
        state: run.state,
        ...(run.result === undefined ? {} : { result: run.result }),
        updatedAt: now,
      };
      return {
        state: { ...state, work: putWork(work, item) },
        result: undefined,
      };
    });
  }

  /** Replay the detached merge journal until each managed result has a durable conversation submission. */
  #startMergeRecovery(): void {
    const scan = () => {
      if (this.#draining || this.#mergeScan !== undefined) return;
      this.#mergeScan = this.#recoverMerges()
        .catch((error: unknown) =>
          this.#log.warn("merge recovery failed", { error }),
        )
        .finally(() => {
          this.#mergeScan = undefined;
        });
    };
    scan();
    this.#mergeTimer = setInterval(scan, 5000).unref();
  }

  async #recoverMerges(): Promise<void> {
    let contents: string;
    try {
      contents = await readFile(this.#mergeJournal, "utf8");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return;
      throw error;
    }
    // Check all terminal records first: an attempt may have completed since its start was written.
    const started = new Map<string, number[]>();
    const completed = new Set<string>();
    for (const line of contents.split("\n").slice(0, -1)) {
      try {
        const item = JSON.parse(line) as Record<string, unknown>;
        if (typeof item.work !== "string") continue;
        if (
          item.event === "started" &&
          Number.isSafeInteger(item.pid) &&
          (item.pid as number) > 0
        ) {
          started.set(item.work, [
            ...(started.get(item.work) ?? []),
            item.pid as number,
          ]);
        } else if (
          typeof item.ok === "boolean" &&
          typeof item.step === "string" &&
          typeof item.detail === "string"
        )
          completed.add(item.work);
      } catch {
        /* An incomplete or malformed record cannot prove an outcome. */
      }
    }
    // Only complete JSON lines are visible: an append interrupted midway can finish on the next scan.
    for (const line of contents.split("\n").slice(0, -1)) {
      let value: unknown;
      try {
        value = JSON.parse(line);
      } catch {
        continue;
      }
      if (typeof value !== "object" || value === null) continue;
      const item = value as Record<string, unknown>;
      if (
        typeof item.work !== "string" ||
        typeof item.ok !== "boolean" ||
        typeof item.step !== "string" ||
        typeof item.detail !== "string"
      )
        continue;
      if (this.#replayedMerges.has(item.work)) continue;
      try {
        const row = (this.#state.work ?? []).find(
          (work) => work.id === item.work,
        );
        if (
          row?.owner !== "athena" ||
          row.requestedBy === undefined ||
          this.resolve(row.requestedBy) === undefined
        )
          continue;
        if (row.mergeRecovery === "outcome") {
          this.#replayedMerges.add(item.work);
          continue;
        }
        const recipient = row.requestedBy;
        const result = `${item.step}: ${item.detail}`.slice(0, 2000);
        const text = `Managed merge ${item.ok ? "succeeded" : "failed"} [work:${row.id}]: ${result}`;
        const conversation = (await this.#channel(recipient)).conversation;
        await conversation.commit(async (tx) => {
          await conversation.admit(tx, {
            type: "input",
            requestId: `merge-outcome:${row.id}`,
            whenBusy: "followUp",
            onAbort: "keep",
            entry: { kind: QUESTION_ANSWER_ENTRY, data: { text } },
            content: mergeOutcomeMessage(text),
          });
        }, context);
        // Admission is durable before settlement. A crash between them is repaired by replaying this journal line.
        await this.#change(async (workspace) => {
          const current = (workspace.work ?? []).find(
            (work) => work.id === row.id,
          );
          if (current === undefined || current.mergeRecovery === "outcome")
            return { state: workspace, result: undefined };
          const terminal =
            current.state === "done" || current.state === "failed";
          const updated: WorkItem = {
            ...current,
            mergeRecovery: "outcome",
            ...(terminal
              ? {}
              : {
                  state: item.ok ? "done" : "failed",
                  outcome: item.ok ? "good" : "failed",
                  result,
                  updatedAt: Date.now(),
                }),
          };
          return {
            state: {
              ...workspace,
              work: putWork(workspace.work ?? [], updated),
            },
            result: undefined,
          };
        });
        this.#replayedMerges.add(item.work);
      } catch (error) {
        this.#log.warn(
          `merge outcome ${item.work} could not be delivered; will retry`,
          { error },
        );
      }
    }
    for (const [work, pids] of started) {
      if (completed.has(work) || this.#interruptedMerges.has(work)) continue;
      // A live (or inaccessible) process might still append a final result. Never rerun the merge.
      const alive = (pid: number) => {
        try {
          process.kill(pid, 0);
          return true;
        } catch (error) {
          return (error as NodeJS.ErrnoException).code !== "ESRCH";
        }
      };
      if (pids.some(alive)) continue;
      try {
        // Close the race where the script appended its outcome after our first read, then exited.
        const latest = await readFile(this.#mergeJournal, "utf8");
        const hasOutcome = latest
          .split("\n")
          .slice(0, -1)
          .some((line) => {
            try {
              const record = JSON.parse(line) as Record<string, unknown>;
              return (
                record.work === work &&
                typeof record.ok === "boolean" &&
                typeof record.step === "string" &&
                typeof record.detail === "string"
              );
            } catch {
              return false;
            }
          });
        if (hasOutcome) continue;
        const row = (this.#state.work ?? []).find((item) => item.id === work);
        if (
          row?.owner !== "athena" ||
          row.requestedBy === undefined ||
          this.resolve(row.requestedBy) === undefined
        )
          continue;
        if (row.mergeRecovery !== undefined) {
          this.#interruptedMerges.add(work);
          continue;
        }
        const text = `Managed merge outcome unknown [work:${work}]: the merge process exited without recording an outcome. Do not assume success or failure; inspect the checkout, Core health, and merge log before taking further action.`;
        const conversation = (await this.#channel(row.requestedBy))
          .conversation;
        await conversation.commit(async (tx) => {
          await conversation.admit(tx, {
            type: "input",
            requestId: `merge-interrupted:${work}`,
            whenBusy: "followUp",
            onAbort: "keep",
            entry: { kind: QUESTION_ANSWER_ENTRY, data: { text } },
            content: mergeOutcomeMessage(text),
          });
        }, context);
        await this.#change(async (workspace) => {
          const current = (workspace.work ?? []).find(
            (item) => item.id === work,
          );
          if (current === undefined || current.mergeRecovery !== undefined)
            return { state: workspace, result: undefined };
          const terminal =
            current.state === "done" || current.state === "failed";
          const updated: WorkItem = {
            ...current,
            mergeRecovery: "interrupted",
            ...(terminal
              ? {}
              : {
                  state: "blocked",
                  result: text.slice(0, 2000),
                  updatedAt: Date.now(),
                }),
          };
          return {
            state: {
              ...workspace,
              work: putWork(workspace.work ?? [], updated),
            },
            result: undefined,
          };
        });
        this.#interruptedMerges.add(work);
      } catch (error) {
        this.#log.warn(
          `interrupted merge ${work} could not be reported; will retry`,
          { error },
        );
      }
    }
  }

  /** Changes one row: its state, result or title. `projectId` limits it to one project's rows. */
  updateWork(
    id: string,
    patch: UpdateWork,
    projectId?: string,
  ): Promise<WorkItem> {
    return this.#change(async (state) => {
      const work = state.work ?? [];
      const row = work.find((item) => item.id === id.trim());
      if (
        row === undefined ||
        (projectId !== undefined && row.projectId !== projectId)
      )
        throw new WorkspaceError(404, `No work ${id} in the ledger.`);
      const item: WorkItem = {
        ...row,
        ...(patch.state === undefined ? {} : { state: patch.state }),
        ...(patch.title === undefined ? {} : { title: workTitle(patch.title) }),
        ...(patch.kind === undefined ? {} : { kind: patch.kind }),
        ...(patch.outcome === undefined ? {} : { outcome: patch.outcome }),
        ...(patch.result === undefined
          ? {}
          : { result: patch.result.trim().slice(0, 2000) }),
        updatedAt: Date.now(),
      };
      if (
        patch.state !== undefined &&
        patch.state !== "done" &&
        patch.state !== "failed" &&
        patch.outcome === undefined
      )
        delete item.outcome;
      return { state: { ...state, work: putWork(work, item) }, result: item };
    });
  }

  /**
   * Moves the open row a conversation (or one of its handoffs) does to `next`, if there is one. A row that ends takes
   * the model, thinking level and tokens of the conversation that did it, and its outcome.
   */
  async #settleWork(
    match: (row: WorkItem) => boolean,
    next: WorkItem["state"],
    result: string,
  ): Promise<void> {
    const open = (item: WorkItem) =>
      item.state !== "done" && item.state !== "failed" && match(item);
    const found = (this.#state.work ?? []).find(open);
    const ends = next === "done" || next === "failed";
    const spent =
      ends && found?.conversationId !== undefined
        ? await this.#doneBy(found.conversationId)
        : {};
    return this.#change(async (state) => {
      const work = state.work ?? [];
      const row = work.find(open);
      if (row === undefined) return { state, result: undefined };
      const line = result.replace(/\s+/g, " ").trim();
      const outcome = ends ? outcomeOf(row, next) : undefined;
      const item: WorkItem = {
        ...row,
        ...(row.id === found?.id ? spent : {}),
        state: next,
        result: line.length > 400 ? `${line.slice(0, 399)}…` : line,
        ...(outcome === undefined ? {} : { outcome }),
        updatedAt: Date.now(),
      };
      if (!ends) delete item.outcome;
      if (
        (next === "done" || next === "failed") &&
        ["after-work", "both"].includes(this.#improvements())
      )
        setTimeout(() => {
          void this.reviewImprovements(item).catch((error: unknown) =>
            this.#log.warn(`improvement review: ${String(error)}`),
          );
        }, 0);
      return {
        state: { ...state, work: putWork(work, item) },
        result: undefined,
      };
    });
  }

  /** At startup: closes worker rows still "running" though the worker and whoever waits for it are idle. */
  async #closeEndedWorkers(
    idle: ReadonlyMap<number, { reason: string } | undefined>,
  ): Promise<void> {
    const isOver = (row: WorkItem) =>
      row.owner === "worker" &&
      row.state === "running" &&
      row.conversationId !== undefined &&
      idle.has(row.conversationId) &&
      row.requestedBy !== undefined &&
      !this.#busy.has(row.requestedBy) &&
      this.#state.conversations.some(
        (item) => item.id === row.conversationId && item.workerOf !== undefined,
      );
    if (!(this.#state.work ?? []).some(isOver)) return;
    await this.#change(async (state) => ({
      state: {
        ...state,
        work: (state.work ?? []).map((row) =>
          isOver(row)
            ? {
                ...row,
                state: idle.get(row.conversationId as number)
                  ? "failed"
                  : "done",
                result: "Ended without its report being kept here; read it.",
                updatedAt: Date.now(),
              }
            : row,
        ),
      },
      result: undefined,
    })).catch((error: unknown) =>
      this.#log.warn("could not close ended workers' rows", { error }),
    );
  }

  /** Settle standalone rows from their original durable submission. With no IDs, recover unfinished rows at startup. */
  async #reconcileStandalone(ids?: readonly number[]): Promise<void> {
    for (const row of this.#state.work ?? []) {
      const conversationId = row.conversationId;
      if (
        conversationId === undefined ||
        (ids !== undefined && !ids.includes(conversationId)) ||
        row.owner !== "worker" ||
        row.projectId !== undefined ||
        row.session !== undefined ||
        row.requestedBy === undefined ||
        row.result !== undefined ||
        row.state !== "running" ||
        !this.#state.conversations.some(
          (item) => item.id === conversationId && item.workerOf === undefined,
        )
      )
        continue;
      await this.#reconcileStandaloneRow(row, conversationId).catch(
        (error: unknown) =>
          this.#log.warn("could not reconcile standalone work", { error }),
      );
    }
  }

  async #reconcileStandaloneRow(
    row: WorkItem,
    conversationId: number,
  ): Promise<void> {
    const report = await this.#harness.commit(async (tx) => {
      const { items } = await tx.scanEntries(
        {
          conversationId: conversationId as ConversationId,
          order: "ascending",
        },
        200,
      );
      const first = items.find((entry) => entry.kind === USER_ENTRY);
      const data = first?.data as UserEntryData | undefined;
      if (
        data?.from?.wake !== "delegation" ||
        data.from.source.kind !== "agent" ||
        data.from.source.conversationId !== row.requestedBy ||
        data.clientId === undefined
      )
        return undefined;
      const submission = await tx.submissionByRequest(
        conversationId as ConversationId,
        data.clientId,
      );
      if (
        submission === undefined ||
        (submission.status !== "done" && submission.status !== "unanswered")
      )
        return undefined;
      const answer =
        submission.status === "done" && submission.type === "input"
          ? await tx.entry(submission.answer)
          : undefined;
      return reportOf(
        submission,
        answer?.model?.[0] as AnswerMessage | undefined,
        true,
      );
    }, context);
    if (report === undefined) return;
    if (!report.failed && !report.asks)
      await this.#grade(conversationId, report.text, true);
    await this.#settleWork(
      (item) =>
        item.id === row.id &&
        item.state === "running" &&
        item.result === undefined,
      report.failed ? "failed" : report.asks ? "blocked" : "done",
      report.text,
    );
  }

  /** The model ladder's rungs, cheapest first, when it is on: the picker's models Core can find, with their price. */
  #rungs(): Rung[] | undefined {
    const picker = this.#modelLadder();
    if (picker === undefined) return undefined;
    return rungsOf(
      picker.flatMap((ref) => {
        const slash = ref.indexOf("/");
        const model =
          slash > 0
            ? this.#models.getModel(ref.slice(0, slash), ref.slice(slash + 1))
            : undefined;
        return model === undefined
          ? []
          : [{ ref, cost: model.cost.input + model.cost.output }];
      }),
    );
  }

  /** Moves a worker one rung up the model ladder, when it is on and there is a rung above. */
  async #climb(childId: number): Promise<void> {
    const rungs = this.#rungs();
    const stored = this.#state.conversations.find(
      (item) => item.id === childId,
    );
    if (rungs === undefined || stored?.workerOf === undefined) return;
    const model = stored.model ?? this.#defaults(this.#state).model;
    const up = nextRung(rungs, `${model.provider}/${model.modelId}`);
    if (up === undefined) return;
    const slash = up.indexOf("/");
    await this.setConversationModel(childId, {
      provider: up.slice(0, slash),
      modelId: up.slice(slash + 1),
    });
  }

  /**
   * Grades a worker's finished answer against its tool calls. A first failure sends it back (`retry`); otherwise the
   * outcome goes on its open work row before the report settles it: good, ok when it needed the retry or changed files
   * without a check, failed when the retry still failed.
   */
  async #grade(
    childId: number,
    text: string,
    retried: boolean,
  ): Promise<{ retry?: string; note?: string } | undefined> {
    // Read through the harness, not the child's Channel: this runs inside the reporter task, where opening one waits.
    const child = await this.#harness.conversation(
      childId as ConversationId,
      context,
    );
    const runs =
      child === undefined
        ? undefined
        : await toolRuns(child).catch(() => undefined);
    if (runs === undefined) return undefined;
    const grade = gradeReport(text, runs);
    const failed = grade.failures.length > 0;
    if (failed && !retried) {
      await this.#climb(childId);
      return { retry: retryMessage(grade) };
    }
    const outcome: WorkOutcome | undefined = failed
      ? "failed"
      : retried || grade.unchecked
        ? "ok"
        : undefined;
    if (outcome !== undefined)
      await this.#change(async (state) => {
        const work = state.work ?? [];
        const row = work.find(
          (item) =>
            item.conversationId === childId &&
            item.state !== "done" &&
            item.state !== "failed",
        );
        if (row === undefined) return { state, result: undefined };
        return {
          state: { ...state, work: putWork(work, { ...row, outcome }) },
          result: undefined,
        };
      });
    return failed
      ? { note: `Core's check, after one retry: ${grade.failures.join(" ")}` }
      : undefined;
  }

  /** The model, thinking level and tokens of the conversation that did a piece of work. */
  async #doneBy(
    id: number,
  ): Promise<Pick<WorkItem, "model" | "thinking" | "tokens">> {
    const stored = this.#state.conversations.find((item) => item.id === id);
    if (stored === undefined) return {};
    const ref = stored.model ?? this.#state.model;
    const thinking = stored.thinkingLevel ?? this.#state.thinkingLevel;
    const spent = toUsage(
      await this.#harness
        .snapshot(UsageDoc, id as ConversationId, context)
        .catch(() => undefined),
    );
    return {
      ...(ref === undefined ? {} : { model: `${ref.provider}/${ref.modelId}` }),
      ...(thinking === undefined ? {} : { thinking }),
      ...(spent === undefined ? {} : { tokens: spent.total.totalTokens }),
    };
  }

  #questionsShown(state: WorkspaceState): { questions?: QuestionInfo[] } {
    const questions = (state.questions ?? []).flatMap((item) => {
      const info = this.#questionInfo(state, item);
      return info === undefined ? [] : [info];
    });
    return questions.length === 0 ? {} : { questions };
  }

  /** Tells clients about a new report from Durable. */
  publishReports(): void {
    this.#publish();
  }

  clearReports(): void {
    this.#reports.clear();
    this.#publish();
  }

  /** Stops one live task and the work it owns, such as a subagent and its child. */
  async stopTask(id: number): Promise<void> {
    if (!this.#tasks.some((task) => task.id === id))
      throw new WorkspaceError(404, "No such task is running.");
    await this.#harness.abortTask(id as TaskId, context);
  }

  /** Sends the workspace now and after every change, until the returned function is called. */
  subscribeWorkspace(send: WorkspaceClient): () => void {
    this.#workspaceClients.add(send);
    send(this.workspace());
    return () => this.#workspaceClients.delete(send);
  }

  #publish(): void {
    const workspace = this.workspace();
    for (const client of this.#workspaceClients) client(workspace);
  }

  /**
   * Why Athena may not edit `path` now, or undefined when she may. In a project with Dev worktree on she edits only that
   * worktree, and takes the turn its workers take, until her own turn ends (#watchBusy).
   */
  async refuseEdit(id: number, path: string): Promise<string | undefined> {
    if (id !== this.coordinatorId) return undefined;
    const target = resolve(this.#root(), path.replace(/^~(?=\/)/, homedir()));
    const inside = (folder: string) => target.startsWith(`${folder}/`);
    for (const project of this.#state.projects) {
      const folder = project.folders[0];
      if (project.isolation !== true || folder === undefined) continue;
      const top = (await mainTree(folder)) ?? folder;
      if (inside(top)) {
        const dev = await devWorktree(folder);
        if (dev !== undefined)
          return `${project.name} is changed only in its dev worktree: use ${dev.path} instead of ${top}.`;
      }
      const place = inside(devPath(top)) ? devPath(top) : inside(top) && top;
      if (place === false) continue;
      const key = `edits:${place}`;
      if (!takeFreeTurn(place, key))
        return `A worker of ${project.name} is changing ${place} now. Wait for its report, or send this change to that work as a follow-up; do not make it another way.`;
      this.#editTurns.add(key);
    }
    return undefined;
  }

  /** Busy conversations are the ones with live work: Durable's task graph says which. */
  async #watchBusy(): Promise<void> {
    const watch = await this.#harness.watchTaskGraph(context);
    this.#graph = watch;
    const update = async (graph: TaskGraph) => {
      const busy = new Set<number>();
      for (const task of Object.values(graph.tasks))
        if (!task.background) busy.add(task.conversationId);
      const now = Date.now();
      const tasks = Object.values(graph.tasks)
        .map(toTaskInfo)
        .sort((a, b) => a.id - b.id)
        .map((task) => {
          const since = this.#taskSeen.get(task.id) ?? now;
          this.#taskSeen.set(task.id, since);
          return { ...task, since };
        });
      const live = new Set(tasks.map((task) => task.id));
      for (const id of this.#taskSeen.keys())
        if (!live.has(id)) this.#taskSeen.delete(id);
      const activity = new Map<number, { since: number; waiting: boolean }>();
      for (const task of tasks) {
        if (task.background) continue;
        const waiting =
          task.signals?.some((signal) => signal.startsWith(ASK_SIGNAL)) ??
          false;
        const known = activity.get(task.conversationId);
        activity.set(task.conversationId, {
          since: Math.min(known?.since ?? now, task.since),
          waiting: (known?.waiting ?? false) || waiting,
        });
      }
      const tasksJson = JSON.stringify(tasks);
      const same =
        busy.size === this.#busy.size &&
        [...busy].every((id) => this.#busy.has(id));
      if (same && tasksJson === this.#tasksJson) return;
      const stopped = [...this.#busy].filter((id) => !busy.has(id));
      if (stopped.includes(this.coordinatorId)) {
        for (const key of this.#editTurns) endTurn(key);
        this.#editTurns.clear();
      }
      // A new run clears the last one's failure, as Durable does.
      for (const id of busy) this.#failures.delete(id);
      this.#activity = activity;
      this.#busy = busy;
      this.#tasks = tasks;
      this.#tasksJson = tasksJson;
      this.#publish();
      if (stopped.length > 0)
        void this.#readFailures(stopped).then((found) =>
          this.#tellDelegators(found),
        );
      for (const id of stopped) this.#learnFrom(id);
      this.#watchQuestions();
      void this.#expireOrphaned(live).catch((error: unknown) =>
        this.#log.warn("could not settle questions of stopped workers", {
          error,
        }),
      );
      if (stopped.length > 0) await this.#reconcileStandalone(stopped);
    };
    await update(watch.value);
    watch.start(async (call) => {
      if (call.kind === "value") await update(call.value);
    });
  }

  /**
   * Reads why each conversation's last run failed, if it did, and tells clients when that changed. Returns each
   * conversation still idle with its failure (reason and detail), or undefined when its run ended without one.
   */
  async #readFailures(
    ids: readonly number[],
  ): Promise<Map<number, { reason: string; detail?: string } | undefined>> {
    const idle = new Map<
      number,
      { reason: string; detail?: string } | undefined
    >();
    try {
      const found = await this.#harness.commit(async (tx) => {
        const result = new Map<number, string | undefined>();
        for (const id of ids) {
          const live = await tx.doc(LiveDoc, id as ConversationId);
          const reason = live.runFailure?.reason;
          // A reset is the owner's own doing, not a failure to point out; a stop is kept apart from failures.
          result.set(id, reason === "reset" ? undefined : reason);
          if (!this.#busy.has(id))
            idle.set(
              id,
              reason === undefined || reason === "reset"
                ? undefined
                : {
                    reason,
                    ...(live.runFailure?.detail === undefined
                      ? {}
                      : { detail: live.runFailure.detail }),
                  },
            );
        }
        return result;
      }, context);
      let changed = false;
      for (const [id, reason] of found) {
        // It started again meanwhile: that run's outcome is not known yet.
        if (this.#busy.has(id) || this.#failures.get(id) === reason) continue;
        if (reason === undefined) this.#failures.delete(id);
        else this.#failures.set(id, reason);
        changed = true;
      }
      if (changed) this.#publish();
    } catch (error) {
      this.#log.warn("could not read how runs ended", { error });
    }
    return idle;
  }

  /**
   * A project coordinator went idle with Athena's handoff still open and no report: wakes the conversation that handed
   * it out with how it ended (failed, stopped by the owner, or quiet), and moves the row to match. A coordinator whose
   * background worker still runs is not idle (the worker's reporter task is its own, not a background one), so it is
   * checked when the worker's answer has been handled; one waiting on a question to the owner is left alone, since the
   * question's card is the update. A settled row is no longer open, so each end wakes once.
   */
  async #tellDelegators(
    ended: Map<number, { reason: string; detail?: string } | undefined>,
  ): Promise<void> {
    for (const [id, failure] of ended) {
      try {
        await this.#tellDelegator(id, failure);
      } catch (error) {
        this.#log.warn("could not tell the delegator how work ended", {
          error,
        });
      }
    }
  }

  async #tellDelegator(
    id: number,
    failure: { reason: string; detail?: string } | undefined,
  ): Promise<void> {
    const project = this.#state.projects.find(
      (item) => item.coordinator === id,
    );
    if (project === undefined || this.#busy.has(id)) return;
    const rows = (this.#state.work ?? []).filter(
      (row) =>
        row.owner === "lead" &&
        row.conversationId === id &&
        row.requestedBy !== undefined &&
        (row.handoffs?.length ?? 0) > 0 &&
        (row.state === "running" || row.state === "queued"),
    );
    if (rows.length === 0) return;
    if (this.#waitsOnOwner(id)) return;
    const how =
      failure === undefined
        ? "went idle without reporting"
        : failure.reason === "aborted"
          ? "stopped by the owner"
          : "failed";
    const detail = failure?.detail?.replace(/\s+/g, " ");
    const why =
      failure === undefined
        ? "Its turn ended with this handoff still open and no report."
        : failure.reason === "aborted"
          ? "The owner stopped it. That is his decision: know it, and do not restart or resend this work unless he asks."
          : `Its run failed (${failure.reason}${detail === undefined ? "" : `: ${detail.length > 300 ? `${detail.slice(0, 300)}…` : detail}`}).`;
    const next =
      failure?.reason === "aborted"
        ? ""
        : ` Read [conversation:${id}] for where it stands, then route around it (a follow-up handoff) or tell the owner what you cannot settle.`;
    for (const row of rows) {
      const handoff = row.handoffs?.at(-1) ?? row.id;
      const origin = row.requestedBy as number;
      const delegator = (await this.#channel(origin)).conversation;
      const summary = `${how}. ${why}`;
      // One wake per handoff: a row reopened by hand that goes quiet again is left as it is.
      const requestId = `project-ended:${id}:${handoff}`;
      const woken = await delegator.commit(async (tx) => {
        if (
          (await tx.submissionByRequest(
            origin as ConversationId,
            requestId,
          )) !== undefined
        )
          return false;
        await delegator.admit(tx, {
          type: "input",
          requestId,
          whenBusy: "followUp",
          onAbort: "keep",
          entry: {
            kind: PROJECT_UPDATE_ENTRY,
            data: {
              project: project.name,
              conversationId: id,
              outcome: "blocked",
              task: row.title,
              summary,
              handoff,
            },
          },
          content: envelope(
            {
              source: { kind: "system", id: "work-ended" },
              trust: "system",
              wake: "notice",
              handoff,
            },
            `Project work in ${project.name} ${how}: ${row.title} [work:${row.id}]. ${why}${next}`,
          ),
        });
        return true;
      }, context);
      if (woken)
        await this.#settleWork(
          (item) => item.id === row.id,
          failure !== undefined && failure.reason !== "aborted"
            ? "failed"
            : "blocked",
          `Coordinator ${summary}`,
        );
    }
  }

  /** Runs one workspace change after the last, stores it, then tells every client. */
  #change<T>(
    change: (
      state: WorkspaceState,
    ) => Promise<{ state: WorkspaceState; result: T }>,
  ): Promise<T> {
    const run = this.#queue.then(async () => {
      this.#afterPublish = [];
      const { state, result } = await change(this.#state);
      if (state !== this.#state) {
        await this.#harness.commit(async (tx) => {
          Object.assign(await tx.doc(WorkspaceDoc), toStored(state));
        }, context);
        this.#state = state;
        this.#publish();
      }
      // Viewers learn the new workspace first, then a deleted conversation's streams end.
      for (const task of this.#afterPublish.splice(0)) task();
      return result;
    });
    this.#queue = run.catch(() => {});
    return run;
  }

  #project(state: WorkspaceState, id: string): Project {
    const project = state.projects.find((item) => item.id === id);
    if (project === undefined)
      throw new WorkspaceError(404, "No such project.");
    return project;
  }

  #section(state: WorkspaceState, id: string): Section {
    const section = state.sections.find((item) => item.id === id);
    if (section === undefined)
      throw new WorkspaceError(404, "No such section.");
    return section;
  }

  #stored(state: WorkspaceState, id: number): StoredConversation {
    const conversation = state.conversations.find((item) => item.id === id);
    if (conversation === undefined)
      throw new WorkspaceError(404, "No such conversation.");
    return conversation;
  }

  /** A new project, with a "General" section to start in. */
  /** A new project; `studio` marks it as that studio's own (studios/host.ts). */
  createProject(input: CreateProject, studio?: string): Promise<Project> {
    return this.#change(async (state) => {
      if (input.folders.length === 0 && this.#workstationFolder === undefined)
        throw new WorkspaceError(400, "Add a folder.");
      const folders =
        input.folders.length === 0
          ? [await makeProjectFolder(this.#root(), input.name)]
          : await checkFolders(input.folders);
      const now = Date.now();
      const project: Project = {
        id: newId(),
        name: input.name,
        icon: input.icon ?? "folder",
        color: input.color ?? "default",
        folders,
        ...(studio === undefined ? {} : { studio }),
        createdAt: now,
      };
      const section: Section = {
        id: newId(),
        projectId: project.id,
        name: GENERAL,
        createdAt: now,
      };
      this.#log.info(`created project ${project.id} at ${folders.join(", ")}`);
      return {
        state: {
          ...state,
          projects: [...state.projects, project],
          sections: [...state.sections, section],
        },
        result: project,
      };
    });
  }

  updateProject(id: string, patch: UpdateProject): Promise<Project> {
    return this.#change(async (state) => {
      const project = { ...this.#project(state, id) };
      if (patch.name !== undefined) project.name = patch.name;
      if (patch.folders !== undefined)
        project.folders = await checkFolders(patch.folders);
      if (patch.icon !== undefined) project.icon = patch.icon;
      if (patch.color !== undefined) project.color = patch.color;
      if (patch.instructions !== undefined) {
        if (patch.instructions.trim() === "") delete project.instructions;
        else project.instructions = patch.instructions;
      }
      for (const key of ["review", "isolation"] as const) {
        if (patch[key] === true) project[key] = true;
        else if (patch[key] === false) delete project[key];
      }
      if (patch.commands !== undefined) {
        if (patch.commands.length === 0) delete project.commands;
        else project.commands = patch.commands;
      }
      if (patch.status !== undefined) {
        const text = patch.status.trim();
        if (text === "") delete project.status;
        else project.status = { text, at: Date.now() };
      }
      if (patch.lead !== undefined) {
        const text = patch.lead.trim();
        if (text === "") delete project.lead;
        else project.lead = text;
        await this.#writeLead(project.name, text);
      }
      // The project's own run choices: `null` goes back to the machine's.
      for (const key of [
        "model",
        "thinkingLevel",
        "autoCompaction",
        "startAs",
      ] as const) {
        const value = patch[key];
        if (value === null) delete project[key];
        else if (value !== undefined)
          (project as Record<string, unknown>)[key] = value;
      }
      if (patch.compaction !== undefined) {
        const thresholds: Record<string, number | undefined> = {
          ...project.compaction,
        };
        for (const [key, value] of Object.entries(patch.compaction)) {
          if (value === null) delete thresholds[key];
          else if (value !== undefined) thresholds[key] = value;
        }
        if (Object.keys(thresholds).length === 0) delete project.compaction;
        else project.compaction = thresholds;
      }
      return {
        state: {
          ...state,
          projects: state.projects.map((item) =>
            item.id === id ? project : item,
          ),
        },
        result: project,
      };
    });
  }

  /** Writes a Lead's lead.md; empty text removes the file. */
  async #writeLead(projectName: string, text: string): Promise<void> {
    if (this.#workstationFolder === undefined) return;
    const path = leadFile(this.#root(), projectName);
    if (text === "") await rm(path, { force: true });
    else await writeText(path, `${text}\n`);
  }

  /** Deletes a project with its sections and conversations. Its folder is left alone. */
  deleteProject(id: string): Promise<void> {
    return this.#change(async (state) => {
      this.#project(state, id);
      const sections = new Set(
        state.sections
          .filter((item) => item.projectId === id)
          .map((item) => item.id),
      );
      const removed = state.conversations.filter(
        (item) => item.sectionId !== undefined && sections.has(item.sectionId),
      );
      await this.#retire(removed.map((item) => item.id));
      this.#log.info(`deleted project ${id}`);
      return {
        state: {
          ...state,
          projects: state.projects.filter((item) => item.id !== id),
          sections: state.sections.filter((item) => !sections.has(item.id)),
          conversations: state.conversations.filter(
            (item) => !removed.includes(item),
          ),
        },
        result: undefined,
      };
    });
  }

  createSection(projectId: string, input: CreateSection): Promise<Section> {
    return this.#change(async (state) => {
      this.#project(state, projectId);
      const section: Section = {
        id: newId(),
        projectId,
        name: input.name,
        createdAt: Date.now(),
      };
      return {
        state: { ...state, sections: [...state.sections, section] },
        result: section,
      };
    });
  }

  updateSection(id: string, patch: UpdateSection): Promise<Section> {
    return this.#change(async (state) => {
      const section = { ...this.#section(state, id) };
      if (patch.name !== undefined) section.name = patch.name;
      if (patch.instructions !== undefined) {
        if (patch.instructions.trim() === "") delete section.instructions;
        else section.instructions = patch.instructions;
      }
      return {
        state: {
          ...state,
          sections: state.sections.map((item) =>
            item.id === id ? section : item,
          ),
        },
        result: section,
      };
    });
  }

  /** Deletes a section and its conversations. A project keeps at least one section. */
  deleteSection(id: string): Promise<void> {
    return this.#change(async (state) => {
      const section = this.#section(state, id);
      const siblings = state.sections.filter(
        (item) => item.projectId === section.projectId,
      );
      if (siblings.length <= 1) {
        throw new WorkspaceError(
          409,
          "A project needs at least one section. Delete the project instead.",
        );
      }
      const removed = state.conversations.filter(
        (item) => item.sectionId === id,
      );
      await this.#retire(removed.map((item) => item.id));
      return {
        state: {
          ...state,
          sections: state.sections.filter((item) => item.id !== id),
          conversations: state.conversations.filter(
            (item) => !removed.includes(item),
          ),
        },
        result: undefined,
      };
    });
  }

  /**
   * A new conversation in a section, working in its project's folder, or on its own. With a message, that message is
   * sent as its first, from `from`, and titles it.
   */
  async createConversation(
    input: CreateConversation,
    from: Provenance,
  ): Promise<ConversationInfo> {
    const created = await this.#create(input);
    if (input.message === undefined) return created;
    await this.send(created.id, input.message, from);
    return this.#info(this.#state, this.#stored(this.#state, created.id));
  }

  #create(input: CreateConversation): Promise<ConversationInfo> {
    return this.#change(async (state) => {
      if (input.sectionId !== undefined) this.#section(state, input.sectionId);
      const now = Date.now();
      const draft: StoredConversation = {
        id: 0,
        ...(input.sectionId === undefined
          ? {}
          : { sectionId: input.sectionId }),
        title: input.title ?? "New conversation",
        titled: input.title !== undefined,
        createdAt: now,
        updatedAt: now,
        ...this.#defaults(state),
        ...this.#projectDefaults(state, input.sectionId),
        ...(state.modelOptions?.fast === true ? { fast: true } : {}),
        ...(state.modelOptions?.answerLength === undefined
          ? {}
          : { answerLength: state.modelOptions.answerLength }),
        // It starts as the agent its project names, or else the machine's: a starting point the owner can change
        // with #name between messages.
        ...(() => {
          const startAs =
            projectOf(state, {
              sectionId: input.sectionId,
            } as StoredConversation).project?.startAs ?? state.startAs;
          return startAs === undefined || startAs === "none"
            ? {}
            : { agent: startAs };
        })(),
      };
      const conversation = await this.#harness.createConversation(
        {
          ownership: { kind: "ownerless" },
          agent: this.#agentFor(state, draft),
        },
        context,
      );
      const stored: StoredConversation = { ...draft, id: conversation.id };
      // Outside every project, a conversation gets a folder of its own under the Workstation folder.
      if (
        input.sectionId === undefined &&
        this.#workstationFolder !== undefined
      ) {
        const title =
          input.title ??
          (input.message?.text ? titleFrom(input.message.text) : "");
        try {
          stored.folder = await makeConversationFolder(
            this.#root(),
            title,
            conversation.id,
          );
        } catch (error) {
          this.#log.warn(
            `could not make conversation ${conversation.id}'s folder`,
            {
              error: String(error),
            },
          );
        }
      }
      this.#log.info(`created conversation ${conversation.id}`);
      // The next new conversation starts from Preferences' default again.
      this.#picked = { model: false, thinking: false };
      const next = {
        ...state,
        conversations: [...state.conversations, stored],
      };
      return { state: next, result: this.#info(next, stored) };
    });
  }

  /** Starts a project's coordinator afresh: a new empty one replaces it, and its workers leave the lists. */
  clearProjectCoordinator(projectId: string): Promise<ConversationInfo> {
    return this.#change(async (state) => {
      const project = this.#project(state, projectId);
      const old = state.conversations.find(
        (item) => item.id === project.coordinator,
      );
      if (old === undefined)
        throw new WorkspaceError(404, "This project has no coordinator yet.");
      const now = Date.now();
      const draft: StoredConversation = {
        ...old,
        id: 0,
        createdAt: now,
        updatedAt: now,
      };
      const created = await this.#harness.createConversation(
        {
          ownership: { kind: "ownerless" },
          agent: this.#agentFor(state, draft),
        },
        context,
      );
      const fresh = { ...draft, id: created.id };
      const gone = new Set([
        old.id,
        ...state.conversations
          .filter((item) => item.workerOf === old.id)
          .map((item) => item.id),
      ]);
      await this.#retire([...gone]);
      this.#log.info(`cleared coordinator ${old.id} → ${fresh.id}`);
      const next = {
        ...state,
        projects: state.projects.map((item) =>
          item.id === project.id ? { ...item, coordinator: fresh.id } : item,
        ),
        conversations: [
          ...state.conversations.filter((item) => !gone.has(item.id)),
          fresh,
        ],
      };
      return { state: next, result: this.#info(next, fresh) };
    });
  }

  #titleOf(id: number): string {
    return (
      this.#state.conversations.find((item) => item.id === id)?.title ??
      `conversation ${id}`
    );
  }

  /** Whether a question for the owner waits on this coordinator or one of its workers: its card is the update. */
  #waitsOnOwner(id: number): boolean {
    const workers = new Set(
      this.#state.conversations
        .filter((item) => item.workerOf === id)
        .map((item) => item.id),
    );
    return (this.#state.questions ?? []).some(
      (item) =>
        item.resolution === undefined &&
        (item.conversationId === id ||
          (item.worker !== undefined &&
            workers.has(item.worker.conversationId))),
    );
  }

  /**
   * Posts a project coordinator's milestone to Athena's chat as an update entry and wakes her, without writing an owner
   * message. One update per request and outcome: a retry or a repeat finds the first, and a blocked update after the
   * request's completion is refused. A request is Athena's handoff, or the owner's own message to the coordinator.
   */
  async #reportProject(id: number, report: ProjectReport): Promise<void> {
    const project = this.#state.projects.find(
      (item) => item.coordinator === id,
    );
    if (project === undefined)
      throw new WorkspaceError(
        403,
        "Only the current project coordinator can report.",
      );
    const oneLine = (value: string, limit: number) =>
      value.trim().replace(/\s+/g, " ").slice(0, limit);
    const task = oneLine(report.task, 100);
    const summary = oneLine(report.summary, 280);
    if (task === "" || summary === "")
      throw new WorkspaceError(400, "Give the task and a short update.");
    const given = report.handoff?.trim() || undefined;
    if (given !== undefined && !(await this.#isHandoff(id, given)))
      throw new WorkspaceError(
        400,
        "That Athena handoff does not belong to this coordinator.",
      );
    // A question waiting on the owner is already the blocked update: its card shows in Athena.
    if (report.outcome === "blocked" && this.#waitsOnOwner(id))
      throw new WorkspaceError(
        409,
        "A question for the owner is waiting: its card in Athena is the update. Report again when the work is done or blocked on something else.",
      );
    const request =
      given === undefined ? await this.#currentRequest(id) : undefined;
    const handoff = given ?? request?.handoff;
    const key =
      handoff ??
      (request === undefined
        ? JSON.stringify([task.toLowerCase(), summary.toLowerCase()])
        : `input:${request.entry}`);
    const origin = this.coordinatorId;
    const athena = (await this.#channel(origin)).conversation;
    // The owner's request the handoff quoted travels back with the update, so Athena can carry it into the next step
    // (a merge after a commit) without asking the owner again.
    const reference =
      handoff === undefined
        ? undefined
        : await this.#handoffReference(id, handoff);
    const matches = (row: WorkItem) =>
      row.state !== "done" &&
      row.state !== "failed" &&
      (handoff !== undefined
        ? row.handoffs?.includes(handoff) === true
        : row.owner === "lead" && row.conversationId === id);
    const found = (this.#state.work ?? []).find(matches);
    const spent =
      report.outcome === "done" && found?.conversationId !== undefined
        ? await this.#doneBy(found.conversationId)
        : {};
    const admission = this.#queue.then(async () => {
      let changed: WorkspaceState | undefined;
      let settled: WorkItem | undefined;
      await athena.commit(async (tx) => {
        const doc = await tx.doc(WorkspaceDoc);
        const requestId = `project-update:${id}:${report.outcome}:${key}`;
        const previous = await tx.submissionByRequest(
          origin as ConversationId,
          requestId,
        );
        if (
          report.outcome === "blocked" &&
          (await tx.submissionByRequest(
            origin as ConversationId,
            `project-update:${id}:done:${key}`,
          )) !== undefined
        )
          throw new WorkspaceError(
            409,
            "That request already has a completion update.",
          );
        // The update wakes Athena: she follows the work on (the next step the owner asked for, or the result told in her
        // own words), rather than leaving it for the owner to notice. Busy, it waits for her current turn to end.
        await athena.admit(tx, {
          type: "input",
          requestId,
          whenBusy: "followUp",
          onAbort: "keep",
          entry: {
            kind: PROJECT_UPDATE_ENTRY,
            data: {
              project: project.name,
              conversationId: id,
              outcome: report.outcome,
              task,
              summary,
              ...(handoff === undefined ? {} : { handoff }),
              ...(reference === undefined ? {} : { reference }),
            },
          },
          content: envelope(
            {
              source: {
                kind: "agent",
                name: `${project.name} coordinator`,
                conversationId: id,
              },
              trust: "peer",
              wake: "worker_report",
              ...(handoff === undefined ? {} : { handoff }),
            },
            `Project update from ${project.name}, ${report.outcome}: ${task}. ${summary}\n${report.outcome === "done" ? "The owner sees this card, not the details. If what the owner asked for has a next step that is yours (a merge, a follow-up handoff), take it now. Otherwise tell the owner the result in a few sentences, with what they can try, and check the coordinator's conversation when the summary is not enough." : "The owner sees this card. Work around the blocker if you can (another route, a follow-up handoff with what was missing); tell the owner only what you cannot settle yourself."}`,
          ),
        });
        // Duplicate reports do not settle a row reopened since the first admission.
        const row =
          previous === undefined
            ? (this.#state.work ?? []).find(matches)
            : undefined;
        if (row !== undefined) {
          const next = report.outcome === "done" ? "done" : "blocked";
          const line = `${task}: ${summary}`.replace(/\s+/g, " ").trim();
          const outcome = next === "done" ? outcomeOf(row, next) : undefined;
          settled = {
            ...row,
            ...(row.id === found?.id ? spent : {}),
            state: next,
            result: line.length > 400 ? `${line.slice(0, 399)}…` : line,
            ...(outcome === undefined ? {} : { outcome }),
            updatedAt: Date.now(),
          };
          if (next !== "done") delete settled.outcome;
          changed = {
            ...this.#state,
            work: putWork(this.#state.work ?? [], settled),
          };
          Object.assign(doc, toStored(changed));
        }
      }, context);
      if (changed !== undefined) {
        this.#state = changed;
        this.#publish();
      }
      if (
        settled !== undefined &&
        settled.state === "done" &&
        ["after-work", "both"].includes(this.#improvements())
      ) {
        const item = settled;
        setTimeout(() => {
          void this.reviewImprovements(item).catch((error: unknown) =>
            this.#log.warn(`improvement review: ${String(error)}`),
          );
        }, 0);
      }
    });
    this.#queue = admission.catch(() => {});
    await admission;
  }

  /** Adds an item to the owner's inbox, unless one with its key is there. The newest hundred are kept. */
  addInbox(
    item: Omit<InboxItem, "id" | "at" | "read"> & { key?: string },
  ): Promise<void> {
    return this.#change(async (state) => {
      const inbox = state.inbox ?? [];
      if (item.key !== undefined && inbox.some((old) => old.key === item.key))
        return { state, result: undefined };
      const line = item.text.replace(/\s+/g, " ").trim();
      const next: StoredInboxItem = {
        ...item,
        id: Math.max(0, ...inbox.map((old) => old.id)) + 1,
        at: Date.now(),
        text: line.length > 280 ? `${line.slice(0, 279)}…` : line,
      };
      return {
        state: { ...state, inbox: [next, ...inbox].slice(0, INBOX_KEEP) },
        result: undefined,
      };
    });
  }

  /** Marks inbox items read: these, or all of them. */
  markInboxRead(ids?: readonly number[]): Promise<void> {
    return this.#change(async (state) => {
      const inbox = state.inbox ?? [];
      if (
        !inbox.some(
          (item) => item.read !== true && (ids?.includes(item.id) ?? true),
        )
      )
        return { state, result: undefined };
      return {
        state: {
          ...state,
          inbox: inbox.map((item) =>
            ids === undefined || ids.includes(item.id)
              ? { ...item, read: true }
              : item,
          ),
        },
        result: undefined,
      };
    });
  }

  // ---- Questions for the owner: one record per waiting call, shared by every view (docs/discovery/message-provenance.md)

  /** Keeps a channel open on every conversation that waits on a question, or had one waiting, so the index follows it. */
  #watchQuestions(): void {
    const ids = new Set<number>();
    for (const [id, activity] of this.#activity)
      if (activity.waiting) ids.add(id);
    for (const question of this.#state.questions ?? [])
      if (question.resolution === undefined) ids.add(question.conversationId);
    for (const id of ids) {
      if (this.#channels.has(id)) continue;
      if (!this.#state.conversations.some((item) => item.id === id)) continue;
      void this.#channel(id).catch((error: unknown) =>
        this.#log.warn("could not follow a conversation's questions", {
          error,
        }),
      );
    }
  }

  /**
   * The Athena handoff the work in conversation `id` answers now: the newest delegation from Athena since the owner last
   * wrote there. Worker reports and notices in between keep it.
   */
  async #currentHandoff(id: number): Promise<string | undefined> {
    return (await this.#currentRequest(id))?.handoff;
  }

  /**
   * The request conversation `id` works on now: the newest input from the owner or from Athena, with Athena's handoff
   * ID when it came from her. Worker reports and notices in between keep it.
   */
  async #currentRequest(
    id: number,
  ): Promise<{ entry: number; handoff?: string } | undefined> {
    const athena = this.coordinatorId;
    return this.#harness.commit(async (tx) => {
      const { items } = await tx.scanEntries(
        { conversationId: id as ConversationId, order: "descending" },
        200,
      );
      for (const entry of items) {
        if (entry.kind !== USER_ENTRY) continue;
        const data = entry.data as UserEntryData | undefined;
        const from = data?.from;
        if (from === undefined || from.wake === "owner_message")
          return { entry: entry.id };
        if (
          from.wake === "delegation" &&
          from.source.kind === "agent" &&
          from.source.conversationId === athena &&
          id !== athena
        ) {
          const handoff = from.handoff ?? data?.clientId;
          return handoff === undefined
            ? { entry: entry.id }
            : { entry: entry.id, handoff };
        }
      }
      return undefined;
    }, context);
  }

  /** The quote of the owner's request Core attached to Athena's handoff `handoff` to conversation `id`, if any. */
  async #handoffReference(
    id: number,
    handoff: string,
  ): Promise<MessageReference | undefined> {
    return this.#harness.commit(async (tx) => {
      const submission = await tx.submissionByRequest(
        id as ConversationId,
        handoff,
      );
      const entry =
        submission?.entry === undefined
          ? undefined
          : await tx.entry(submission.entry);
      return entry?.kind === USER_ENTRY
        ? (entry.data as UserEntryData | undefined)?.from?.reference
        : undefined;
    }, context);
  }

  /** Whether `handoff` is a delegation Athena sent to conversation `id`. */
  async #isHandoff(id: number, handoff: string): Promise<boolean> {
    const athena = this.coordinatorId;
    return this.#harness.commit(async (tx) => {
      const submission = await tx.submissionByRequest(
        id as ConversationId,
        handoff,
      );
      const entry =
        submission?.entry === undefined
          ? undefined
          : await tx.entry(submission.entry);
      const from =
        entry?.kind === USER_ENTRY
          ? (entry.data as UserEntryData | undefined)?.from
          : undefined;
      return (
        from?.source.kind === "agent" &&
        from.source.conversationId === athena &&
        from.wake === "delegation"
      );
    }, context);
  }

  /** Brings the question records of conversation `id` in line with what it waits on now. */
  async #syncQuestions(id: number, waiting: WaitingAsks): Promise<void> {
    const known = new Map(
      (this.#state.questions ?? []).map((item) => [item.key, item]),
    );
    const fresh = waiting.asks.filter(
      (ask) =>
        !known.has(questionKey({ conversationId: id, callId: ask.callId })),
    );
    // A new question linked to a background agent names the worker conversation whose wait it answers.
    const links = new Map<string, StoredQuestion["worker"]>();
    for (const ask of fresh) {
      if (ask.agent === undefined) continue;
      const task = await this.#harness.commit(
        (tx) => tx.task(ask.agent as TaskId),
        context,
      );
      const child = (task?.state as { checkpoint?: { child?: unknown } })
        ?.checkpoint?.child;
      if (
        task !== undefined &&
        Number(task.conversationId) === id &&
        typeof child === "number"
      )
        links.set(ask.callId, {
          conversationId: child,
          anchor: ask.agent,
        });
    }
    const handoff =
      fresh.length > 0 ? await this.#currentHandoff(id) : undefined;
    await this.#change(async (state) => {
      const stored = state.conversations.find((item) => item.id === id);
      if (stored === undefined) return { state, result: undefined };
      const now = Date.now();
      let changed = false;
      const questions = [...(state.questions ?? [])];
      for (const ask of waiting.asks) {
        const key = questionKey({ conversationId: id, callId: ask.callId });
        const index = questions.findIndex((item) => item.key === key);
        if (index >= 0) continue;
        const worker = links.get(ask.callId);
        questions.push({
          key,
          conversationId: id,
          callId: ask.callId,
          question: ask.question,
          askedAt: now,
          ...(worker === undefined ? {} : { worker }),
          ...(handoff === undefined ? {} : { handoff }),
          // A conversation parked before questions were saved one at a time keeps its question saved.
          ...(stored.parked === true ? { savedAt: now } : {}),
        });
        changed = true;
      }
      // A question whose call no longer sleeps was answered, or its run was stopped or replaced.
      for (const [index, item] of questions.entries()) {
        if (
          item.conversationId !== id ||
          item.resolution !== undefined ||
          item.detached === true ||
          waiting.sleeping.has(item.callId)
        )
          continue;
        const { savedAt: _savedAt, ...rest } = item;
        questions[index] = {
          ...rest,
          resolution: this.#questionAnswers.get(item.key) ?? {
            outcome: "expired",
            at: now,
          },
        };
        this.#questionAnswers.delete(item.key);
        changed = true;
      }
      const conversations =
        stored.parked === true
          ? state.conversations.map((item) => {
              if (item.id !== id) return item;
              const { parked: _parked, ...rest } = item;
              return rest;
            })
          : state.conversations;
      if (!changed && conversations === state.conversations)
        return { state, result: undefined };
      return {
        state: {
          ...state,
          conversations,
          questions: keepQuestions(questions),
        },
        result: undefined,
      };
    });
    const channel = await this.#channels.get(id)?.catch(() => undefined);
    if (channel !== undefined) this.#releaseChannel(id, channel);
  }

  /** A stored question as every view shows it. */
  #questionInfo(
    state: WorkspaceState,
    item: StoredQuestion,
  ): QuestionInfo | undefined {
    const asker = state.conversations.find(
      (conversation) => conversation.id === item.conversationId,
    );
    if (asker === undefined) return undefined;
    const project = projectAround(state, asker);
    const worker =
      item.worker === undefined
        ? undefined
        : state.conversations.find(
            (conversation) => conversation.id === item.worker?.conversationId,
          );
    const origin: QuestionInfo["origin"] =
      worker !== undefined
        ? { conversationId: worker.id, title: worker.title, kind: "worker" }
        : asker.coordinatorOf !== undefined
          ? {
              conversationId: asker.id,
              title: asker.title,
              kind: "coordinator",
            }
          : asker.workerOf !== undefined
            ? { conversationId: asker.id, title: asker.title, kind: "worker" }
            : {
                conversationId: asker.id,
                title: asker.title,
                kind: "conversation",
              };
    const question =
      item.question.link?.conversationId !== undefined ||
      origin.kind !== "worker"
        ? item.question
        : {
            ...item.question,
            link: {
              ...item.question.link,
              conversationId: origin.conversationId,
              label: origin.title,
            },
          };
    return {
      key: item.key,
      conversationId: item.conversationId,
      callId: item.callId,
      title: item.question.title,
      question,
      ...(project === undefined
        ? {}
        : { projectId: project.id, projectName: project.name }),
      origin,
      ...(item.worker === undefined ? {} : { worker: item.worker }),
      ...(item.handoff === undefined ? {} : { handoff: item.handoff }),
      ...(item.detached === true ? { detached: true } : {}),
      state:
        item.resolution !== undefined
          ? "resolved"
          : item.savedAt !== undefined
            ? "saved"
            : "pending",
      ...(item.resolution === undefined ? {} : { resolution: item.resolution }),
      askedAt: item.askedAt,
      ...(item.savedAt === undefined ? {} : { savedAt: item.savedAt }),
    };
  }

  /**
   * Keeps a coordinator's question for a waiting worker without the coordinator's call waiting on it: the coordinator
   * goes on, and `answer()` hands the decision to the worker. One open question per worker wait: a second card for the
   * same worker is refused, so one answer cannot resume it twice. A question stored before this (asked by a call that
   * still sleeps on it) keeps waiting the old way.
   */
  async #holdQuestion(asked: {
    conversationId: number;
    callId: string;
    question: AskQuestion;
    link: WorkerLink;
  }): Promise<HeldQuestion> {
    const id = asked.conversationId;
    const key = questionKey({ conversationId: id, callId: asked.callId });
    const handoff = await this.#currentHandoff(id);
    return this.#change<HeldQuestion>(async (state) => {
      const questions = state.questions ?? [];
      const known = questions.find((item) => item.key === key);
      if (known !== undefined)
        return {
          state,
          result: known.detached === true ? "held" : "waiting",
        };
      const open = questions.find(
        (item) =>
          item.conversationId === id &&
          item.resolution === undefined &&
          item.worker?.anchor === asked.link.anchor,
      );
      if (open !== undefined)
        return {
          state,
          result: {
            refused: `Background agent ${asked.link.anchor} already has a question waiting for the owner: "${open.question.title}". One decision answers its wait, so this one was not asked.`,
          },
        };
      if (!state.conversations.some((item) => item.id === id))
        return {
          state,
          result: { refused: "This conversation is gone." },
        };
      const stored: StoredQuestion = {
        key,
        conversationId: id,
        callId: asked.callId,
        question: asked.question,
        worker: {
          conversationId: asked.link.child,
          anchor: asked.link.anchor,
        },
        detached: true,
        askedAt: Date.now(),
        ...(handoff === undefined ? {} : { handoff }),
      };
      return {
        state: { ...state, questions: keepQuestions([...questions, stored]) },
        result: "held",
      };
    });
  }

  /** A held question whose worker stopped has nothing left to answer: it is settled as no longer waiting. */
  async #expireOrphaned(live: ReadonlySet<number>): Promise<void> {
    const orphaned = (this.#state.questions ?? []).filter(
      (item) =>
        item.detached === true &&
        item.resolution === undefined &&
        item.worker !== undefined &&
        !live.has(item.worker.anchor) &&
        !this.#answering.has(item.key),
    );
    for (const item of orphaned)
      await this.#resolveQuestion(item.key, {
        outcome: "expired",
        at: Date.now(),
      });
  }

  /**
   * Answers a held question: hands the decision to the worker that waits on it, once, and tells the coordinator in a
   * passive notice. A rerun after a crash finds the delivery it already made and does not send it again.
   */
  async #answerHeld(record: StoredQuestion, request: AnswerAsk): Promise<void> {
    const problem = checkAnswer(record.question, request.answer);
    if (problem !== undefined) throw new WorkspaceError(400, problem);
    if (request.answer.outcome === "discuss")
      throw new WorkspaceError(
        400,
        "Answer the question on its card: this one has a worker waiting on it.",
      );
    const worker = record.worker;
    if (worker === undefined)
      throw new WorkspaceError(404, "No question is waiting for that answer.");
    const id = record.conversationId;
    const resolution: NonNullable<QuestionInfo["resolution"]> = {
      outcome: request.answer.outcome,
      label: answerSummary(record.question, request.answer).slice(0, 200),
      at: Date.now(),
    };
    const text = decisionText(record.question, request.answer);
    const channel = await this.#channel(id);
    let gone = false;
    await channel.conversation.commit(async (tx) => {
      const anchor = await tx.task(worker.anchor as TaskId);
      const sent = await tx.scanTasks(
        { conversationId: id as ConversationId, kind: MESSAGE_TASK },
        200,
      );
      if (
        sent.items.some(
          (task) =>
            (task.input as { decision?: string } | undefined)?.decision ===
            record.key,
        )
      )
        return undefined;
      if (!agentLive(anchor)) {
        gone = true;
        return undefined;
      }
      // The coordinator reads the decision on its next turn without one starting now.
      await channel.conversation.admit(tx, {
        type: "write",
        requestId: `question-answer:${record.key}`,
        entry: {
          kind: QUESTION_ANSWER_ENTRY,
          data: {
            text: `The owner answered "${record.question.title}": ${resolution.label ?? ""}. Core sent the decision to background agent ${worker.anchor}.`,
          },
          model: [
            {
              role: "user",
              content: envelope(
                {
                  source: { kind: "system", id: "question-answer" },
                  trust: "system",
                  wake: "notice",
                },
                `The owner answered the question you asked for background agent ${worker.anchor}. ${text}\nCore sent this decision to that agent; its report comes back to you.`,
              ),
              timestamp: Date.now(),
            },
          ],
        },
      });
      // After the notice: admitting reads tables, which a transaction cannot do after its first write.
      await tx.createTask(
        AgentMessage,
        decisionMessage(
          { anchor: worker.anchor, child: worker.conversationId },
          { conversationId: id, text },
          record.key,
        ),
        { ownership: { kind: "task", taskId: worker.anchor as TaskId } },
      );
      return undefined;
    }, context);
    if (gone) {
      await this.#resolveQuestion(record.key, {
        outcome: "expired",
        at: Date.now(),
      });
      throw new WorkspaceError(
        409,
        "That question is no longer waiting: its worker stopped.",
      );
    }
    this.#log.info(
      `answered held question ${record.callId} in conversation ${id}: ${request.answer.outcome}`,
    );
    await this.#resolveQuestion(record.key, resolution);
  }

  /**
   * Sets one waiting question aside for later (true) or brings it back (false). Nothing reaches the waiting work: it
   * stays asleep until an answer comes.
   */
  saveQuestion(id: number, callId: string, saved: boolean): Promise<void> {
    const key = questionKey({ conversationId: id, callId });
    return this.#change(async (state) => {
      this.#stored(state, id);
      const found = (state.questions ?? []).find((item) => item.key === key);
      if (found === undefined)
        throw new WorkspaceError(404, "No such question.");
      if (found.resolution !== undefined)
        throw new WorkspaceError(409, "That question is no longer waiting.");
      if ((found.savedAt !== undefined) === saved)
        return { state, result: undefined };
      const { savedAt: _savedAt, ...rest } = found;
      const next: StoredQuestion = saved
        ? { ...rest, savedAt: Date.now() }
        : rest;
      return {
        state: {
          ...state,
          questions: (state.questions ?? []).map((item) =>
            item.key === key ? next : item,
          ),
        },
        result: undefined,
      };
    });
  }

  /** The waiting questions of conversation `id`, as stored. */
  #waitingQuestions(state: WorkspaceState, id: number): StoredQuestion[] {
    return (state.questions ?? []).filter(
      (item) => item.conversationId === id && item.resolution === undefined,
    );
  }

  /** Records how a question was answered, so every view shows it resolved at once. */
  #resolveQuestion(
    key: string,
    resolution: NonNullable<QuestionInfo["resolution"]>,
  ): Promise<void> {
    return this.#change(async (state) => {
      const found = (state.questions ?? []).find((item) => item.key === key);
      if (found === undefined || found.resolution !== undefined)
        return { state, result: undefined };
      const { savedAt: _savedAt, ...rest } = found;
      return {
        state: {
          ...state,
          questions: keepQuestions(
            (state.questions ?? []).map((item) =>
              item.key === key ? { ...rest, resolution } : item,
            ),
          ),
        },
        result: undefined,
      };
    });
  }

  /** Marks a listed conversation as waiting on its delegator's answer, or clears the mark. Others are ignored. */
  #setAsking(id: number, asking: boolean): Promise<void> {
    return this.#change(async (state) => {
      const stored = state.conversations.find((item) => item.id === id);
      if (stored === undefined || (stored.asking === true) === asking)
        return { state, result: undefined };
      const { asking: _asking, ...rest } = stored;
      const next: StoredConversation = asking ? { ...rest, asking } : rest;
      return {
        state: {
          ...state,
          conversations: state.conversations.map((item) =>
            item.id === id ? next : item,
          ),
        },
        result: undefined,
      };
    });
  }

  /** Files a coordinator's child as a worker conversation under it. Idempotent; other parents are ignored. */
  #registerWorker(
    parentId: number,
    childId: number,
    task: string,
    checkout?: Checkout,
  ): Promise<void> {
    const rungs = this.#rungs();
    return this.#change(async (state) => {
      const parent = state.conversations.find((item) => item.id === parentId);
      // A child becomes a worker conversation in the lists when its parent coordinates: Athena, or a profile with workers.
      const isCoordinator =
        parent !== undefined &&
        (parent.id === this.coordinatorId ||
          profileOf(state, parent)?.workers !== undefined);
      if (
        !isCoordinator ||
        state.conversations.some((item) => item.id === childId)
      )
        return { state, result: undefined };
      const now = Date.now();
      const line = task.trim().split("\n")[0] ?? "";
      const worker: StoredConversation = {
        id: childId,
        ...(parent.sectionId === undefined
          ? {}
          : { sectionId: parent.sectionId }),
        workerOf: parent.id,
        ...(checkout === undefined ? {} : { checkout }),
        title: line.length > 60 ? `${line.slice(0, 59)}…` : line || "Worker",
        titled: true,
        createdAt: now,
        updatedAt: now,
        ...this.#defaults(state),
        ...(parent.model === undefined ? {} : { model: parent.model }),
        ...(parent.thinkingLevel === undefined
          ? {}
          : { thinkingLevel: parent.thinkingLevel }),
      };
      const kind = workKind(task);
      // The model ladder: the cheapest model the ledger shows holding this kind of work, else the parent's.
      if (rungs !== undefined) {
        const from = `${worker.model?.provider}/${worker.model?.modelId}`;
        const start = startingRung(rungs, state.work ?? [], kind, from, now);
        if (start !== from) {
          const slash = start.indexOf("/");
          worker.model = {
            provider: start.slice(0, slash),
            modelId: start.slice(slash + 1),
          };
          worker.thinkingLevel = this.#thinking(
            worker.model,
            worker.thinkingLevel ?? "off",
          ).level;
          this.#log.info(`worker ${childId} starts on ${start} for ${kind}`);
        }
      }
      this.#log.info(`worker ${childId} under ${parent.id}`);
      const projectId =
        parent.coordinatorOf ?? projectOf(state, parent).project?.id;
      const row: WorkItem = {
        id: newId().slice(0, 8),
        title: workTitle(task),
        owner: "worker",
        ...(projectId === undefined ? {} : { projectId }),
        conversationId: childId,
        requestedBy: parent.id,
        state: "running",
        kind,
        createdAt: now,
        updatedAt: now,
      };
      return {
        state: {
          ...state,
          conversations: [...state.conversations, worker],
          work: putWork(state.work ?? [], row),
        },
        result: undefined,
      };
    });
  }

  /** A project's coordinator conversation: the one it has, or a new one in its first section. */
  openProjectCoordinator(
    projectId: string,
    input: OpenCoordinator,
  ): Promise<ConversationInfo> {
    return this.#change(async (state) => {
      const project = this.#project(state, projectId);
      const existing =
        project.coordinator === undefined
          ? undefined
          : state.conversations.find((item) => item.id === project.coordinator);
      if (existing !== undefined)
        return { state, result: this.#info(state, existing) };
      const section = state.sections.find(
        (item) => item.projectId === project.id,
      );
      if (section === undefined)
        throw new WorkspaceError(409, "This project has no section.");
      const persona =
        input.persona === undefined
          ? undefined
          : (await this.#agents.scan(project.folders[0])).agents.find(
              (item) => item.name === input.persona && item.status === "ok",
            );
      if (input.persona !== undefined && persona === undefined)
        throw new WorkspaceError(404, `No agent is called "${input.persona}".`);
      const now = Date.now();
      const draft: StoredConversation = {
        id: 0,
        sectionId: section.id,
        coordinatorOf: project.id,
        title: persona?.name ?? "Coordinator",
        titled: true,
        createdAt: now,
        updatedAt: now,
        ...(persona === undefined ? {} : { instructions: voiceText(persona) }),
        ...this.#defaults(state),
        ...this.#projectDefaults(state, section.id),
      };
      const created = await this.#harness.createConversation(
        {
          ownership: { kind: "ownerless" },
          agent: this.#agentFor(state, draft),
        },
        context,
      );
      const stored = { ...draft, id: created.id };
      this.#log.info(`created coordinator ${created.id} for ${project.id}`);
      const next = {
        ...state,
        projects: state.projects.map((item) =>
          item.id === project.id ? { ...item, coordinator: created.id } : item,
        ),
        conversations: [...state.conversations, stored],
      };
      return { state: next, result: this.#info(next, stored) };
    });
  }

  updateConversation(
    id: number,
    patch: UpdateConversation,
  ): Promise<ConversationInfo> {
    return this.#change(async (state) => {
      const conversation = { ...this.#stored(state, id) };
      if (patch.title !== undefined) {
        conversation.title = patch.title;
        conversation.titled = true;
      }
      if (patch.instructions !== undefined) {
        if (patch.instructions.trim() === "") delete conversation.instructions;
        else conversation.instructions = patch.instructions;
      }
      if (patch.pinned !== undefined) {
        if (patch.pinned) conversation.pinned = true;
        else delete conversation.pinned;
      }
      if (patch.fast !== undefined) {
        if (patch.fast) conversation.fast = true;
        else delete conversation.fast;
      }
      if (patch.answerLength === null) delete conversation.answerLength;
      else if (patch.answerLength !== undefined)
        conversation.answerLength = patch.answerLength;
      if (patch.archived === true) {
        if (
          id === this.coordinatorId ||
          conversation.coordinatorOf !== undefined
        )
          throw new WorkspaceError(409, "A coordinator cannot be archived.");
        if (this.#busy.has(id))
          throw new WorkspaceError(
            409,
            "It is answering now. Stop it or wait for it to finish, then archive it.",
          );
        conversation.archived = true;
        conversation.archivedAt = Date.now();
      } else if (patch.archived === false) {
        delete conversation.archived;
        delete conversation.archivedAt;
      }
      // The old whole-conversation park saves or reopens each question waiting there.
      let questions = state.questions;
      if (patch.parked !== undefined) {
        const waiting = this.#waitingQuestions(state, id);
        if (patch.parked && waiting.length === 0)
          throw new WorkspaceError(409, "No question is waiting there.");
        const now = Date.now();
        questions = (state.questions ?? []).map((item) => {
          if (!waiting.includes(item)) return item;
          const { savedAt: _savedAt, ...rest } = item;
          return patch.parked ? { ...rest, savedAt: now } : rest;
        });
        delete conversation.parked;
      }
      if (patch.sectionId !== undefined) {
        if (id === this.coordinatorId)
          throw new WorkspaceError(
            409,
            "The coordinator sits above projects and cannot move into one.",
          );
        if (patch.sectionId === null) delete conversation.sectionId;
        else {
          this.#section(state, patch.sectionId);
          conversation.sectionId = patch.sectionId;
        }
      }
      const next = {
        ...state,
        conversations: state.conversations.map((item) =>
          item.id === id ? conversation : item,
        ),
        questions,
      };
      return { state: next, result: this.#info(next, conversation) };
    });
  }

  /**
   * Starts the coordinator afresh: a new, empty conversation takes its place and the old one is retired like a
   * deleted conversation. Its viewers are moved to the new one.
   */
  clearCoordinator(): Promise<ConversationInfo> {
    return this.#change(async (state) => {
      const old = this.#stored(state, this.coordinatorId);
      const now = Date.now();
      const draft: StoredConversation = {
        id: 0,
        title: old.title,
        titled: true,
        createdAt: now,
        updatedAt: now,
        // The coordinator keeps its model and thinking level through a clear.
        ...this.#defaults(state),
        ...(old.model === undefined ? {} : { model: old.model }),
        ...(old.thinkingLevel === undefined
          ? {}
          : { thinkingLevel: old.thinkingLevel }),
        // Its tool switches, such as which admin tools it has, survive a clear too.
        ...(old.tools === undefined ? {} : { tools: old.tools }),
      };
      const conversation = await this.#harness.createConversation(
        {
          ownership: { kind: "ownerless" },
          agent: this.#agentFor(state, draft),
        },
        context,
      );
      const fresh = { ...draft, id: conversation.id };
      // Clearing takes its workers' entries out of the lists too; their transcripts stay in the store.
      const gone = new Set([
        old.id,
        ...state.conversations
          .filter((item) => item.workerOf === old.id)
          .map((item) => item.id),
      ]);
      await this.#retire([...gone]);
      this.#log.info(`cleared the coordinator: ${old.id} → ${fresh.id}`);
      const next = {
        ...state,
        coordinator: fresh.id,
        conversations: [
          fresh,
          ...state.conversations.filter((item) => !gone.has(item.id)),
        ],
      };
      return { state: next, result: this.#info(next, fresh) };
    });
  }

  /**
   * Keeps a note for Athena (`global`) or a project's coordinator; it is in their instructions from the next answer.
   * A project's notes are a file in its Workstation folder, which this writes.
   */
  async remember(scope: string, text: string): Promise<MemoryNote> {
    await this.#readNotes(scope);
    const note = await this.#change(async (state) => {
      if (scope !== "global" && !state.projects.some((p) => p.id === scope))
        throw new WorkspaceError(404, "No such project.");
      const used = (state.notes ?? [])
        .filter((item) => item.scope === "global")
        .reduce((sum, item) => sum + item.text.length + 3, 0);
      if (scope === "global" && used + text.trim().length > ATHENA_NOTES_LIMIT)
        throw new WorkspaceError(
          409,
          `Athena's notes are full (${ATHENA_NOTES_LIMIT} characters): forget or merge one first.`,
        );
      const note: MemoryNote = {
        id: randomUUID().slice(0, 8),
        scope,
        text: text.trim(),
        at: Date.now(),
      };
      return {
        state: { ...state, notes: [...(state.notes ?? []), note] },
        result: note,
      };
    });
    await this.#writeNotes(scope);
    return note;
  }

  /** Rewrites a note's text. */
  async editNote(id: string, text: string): Promise<MemoryNote> {
    await this.#readNotes(this.#noteScope(id));
    const note = await this.#change(async (state) => {
      const found = (state.notes ?? []).find((note) => note.id === id);
      if (found === undefined) throw new WorkspaceError(404, "No such note.");
      const note = { ...found, text: text.trim(), at: Date.now() };
      return {
        state: {
          ...state,
          notes: (state.notes ?? []).map((item) =>
            item.id === id ? note : item,
          ),
        },
        result: note,
      };
    });
    await this.#writeNotes(note.scope);
    return note;
  }

  /** Drops a note; `scope` limits it to one coordinator's own. */
  async forget(id: string, scope?: string): Promise<MemoryNote> {
    await this.#readNotes(scope ?? this.#noteScope(id));
    const gone = await this.#change(async (state) => {
      const found = (state.notes ?? []).find(
        (note) =>
          note.id === id && (scope === undefined || note.scope === scope),
      );
      if (found === undefined) throw new WorkspaceError(404, "No such note.");
      const notes = (state.notes ?? []).filter((note) => note.id !== id);
      return {
        state: { ...state, notes: notes.length === 0 ? undefined : notes },
        result: found,
      };
    });
    await this.#writeNotes(gone.scope);
    return gone;
  }

  #noteScope(id: string): string | undefined {
    return (this.#state.notes ?? []).find((note) => note.id === id)?.scope;
  }

  /** The notes file a scope names: a project's, or Athena's own (`global`) at the top of the Workstation folder. */
  #notesOf(
    scope: string | undefined,
  ): { path: string; name: string; about?: string } | undefined {
    if (scope === undefined || this.#workstationFolder === undefined)
      return undefined;
    if (scope === "global")
      return {
        path: athenaNotesFile(this.#root()),
        name: this.#state.profile.name,
        about: `What ${this.#state.profile.name} keeps between conversations, loaded on every turn: one fact per line, details in topics/.`,
      };
    const project = this.#state.projects.find((item) => item.id === scope);
    return project === undefined
      ? undefined
      : { path: notesFile(this.#root(), project.name), name: project.name };
  }

  /**
   * Takes a project's notes from its file, which the owner may have edited, into Core's copy. With no file yet (notes
   * kept before 2026-12-20, or a renamed project) the copy is written out instead. A file that cannot be read leaves
   * the copy as it is.
   */
  async #readNotes(scope: string | undefined): Promise<void> {
    const file = this.#notesOf(scope);
    if (file === undefined || scope === undefined) return;
    let texts: string[] | undefined;
    try {
      texts = await readNotes(file.path);
    } catch (error) {
      this.#log.warn(`could not read ${file.path}`, { error });
      return;
    }
    if (texts === undefined) {
      if ((this.#state.notes ?? []).some((note) => note.scope === scope))
        await this.#writeNotes(scope);
      return;
    }
    const read = texts;
    await this.#change(async (state) => {
      const all = state.notes ?? [];
      const next = notesFrom(
        all.filter((note) => note.scope === scope),
        read,
        scope,
        () => randomUUID().slice(0, 8),
        Date.now(),
      );
      if (next === undefined) return { state, result: undefined };
      const notes = [...all.filter((note) => note.scope !== scope), ...next];
      return {
        state: { ...state, notes: notes.length === 0 ? undefined : notes },
        result: undefined,
      };
    });
  }

  /** Writes a project's notes file from Core's copy. With no notes and no file, none is made. */
  async #writeNotes(scope: string): Promise<void> {
    const file = this.#notesOf(scope);
    if (file === undefined) return;
    const texts = (this.#state.notes ?? [])
      .filter((note) => note.scope === scope)
      .map((note) => note.text);
    try {
      if (texts.length === 0 && (await readNotes(file.path)) === undefined)
        return;
      await writeNotes(file.path, file.name, texts, file.about);
    } catch (error) {
      this.#log.warn(`could not write ${file.path}`, { error });
    }
  }

  /**
   * Changes the coordinator's name, look or instructions; it uses them from its next answer. Her name and instructions
   * are persona.md and how she works is operating.md, in her folder: this writes them.
   */
  async updateCoordinator(
    patch: UpdateCoordinator,
  ): Promise<CoordinatorProfile> {
    if (
      patch.operating !== undefined &&
      parseProfile(patch.operating) === undefined
    )
      throw new WorkspaceError(
        400,
        "operating.md needs its frontmatter, with a name, before the instructions.",
      );
    const profile = await this.#change(async (state) => {
      const profile: CoordinatorProfile = { ...state.profile };
      if (patch.name !== undefined) profile.name = patch.name;
      if (patch.avatar !== undefined) profile.avatar = patch.avatar;
      if (patch.color !== undefined) profile.color = patch.color;
      if (patch.instructions !== undefined) {
        if (patch.instructions.trim() === "") delete profile.instructions;
        else profile.instructions = patch.instructions;
      }
      if (patch.sections !== undefined) {
        if (patch.sections.length === 0) delete profile.sections;
        else profile.sections = patch.sections;
      }
      return {
        state: withProfile(state, profile),
        result: profile,
      };
    });
    if (this.#workstationFolder === undefined) return profile;
    const root = this.#root();
    try {
      await ensureCoordinatorFolder(root, { profile });
      if (
        patch.name !== undefined ||
        patch.instructions !== undefined ||
        patch.sections !== undefined
      )
        await writeText(
          coordinatorFile(root, "persona"),
          renderPersona(profile),
        );
      if (patch.resetOperating === true) await resetOperating(root);
      else if (patch.operating !== undefined)
        await writeText(
          coordinatorFile(root, "operating"),
          patch.operating.endsWith("\n")
            ? patch.operating
            : `${patch.operating}\n`,
        );
    } catch (error) {
      this.#log.warn("could not write the coordinator's files", { error });
    }
    await this.#syncCoordinator();
    return this.#state.profile;
  }

  /**
   * Changes one of the coordinator's own files: `persona`, `operating` or `topics/<name>.md`, whole or one passage.
   * Returns the file's path. Her prompt has the change from her next answer.
   */
  async editCoordinatorFile(file: string, edit: FileEdit): Promise<string> {
    if (this.#workstationFolder === undefined)
      throw new WorkspaceError(409, "There is no Workstation folder here.");
    const root = this.#root();
    const path = editablePath(root, file);
    if (path === undefined)
      throw new WorkspaceError(
        400,
        'Name "persona", "operating" or "topics/<name>.md"; notes change with admin_remember and admin_forget.',
      );
    await ensureCoordinatorFolder(root, { profile: this.#state.profile });
    await editText(path, (text) => {
      let next: string;
      try {
        next = applyFileEdit(text, edit);
      } catch (error) {
        throw new WorkspaceError(400, (error as Error).message);
      }
      if (
        path === coordinatorFile(root, "operating") &&
        parseProfile(next) === undefined
      )
        throw new WorkspaceError(
          400,
          "operating.md needs its frontmatter, with a name, before the instructions.",
        );
      return next;
    });
    if (path === coordinatorFile(root, "operating") && "write" in edit)
      await settleOperating(root);
    await this.#syncCoordinator();
    return path;
  }

  /** The folders Core keeps for the agents in the Workstation folder: the coordinator's, and each project's. */
  ownFolders(): string[] {
    if (this.#workstationFolder === undefined) return [];
    const root = this.#root();
    return [
      coordinatorFolder(root),
      ...this.#state.projects.map((item) => dirname(leadFile(root, item.name))),
    ];
  }

  /** Changes a project Lead's lead.md, whole or one passage; empty removes it. Returns the file's path. */
  async editLead(projectId: string, edit: FileEdit): Promise<string> {
    if (this.#workstationFolder === undefined)
      throw new WorkspaceError(409, "There is no Workstation folder here.");
    const project = this.#project(this.#state, projectId);
    const path = leadFile(this.#root(), project.name);
    let next: string;
    try {
      next = applyFileEdit((await readText(path)) ?? "", edit);
    } catch (error) {
      throw new WorkspaceError(400, (error as Error).message);
    }
    await this.updateProject(projectId, { lead: next });
    return path;
  }

  /**
   * Brings Core's copy of the coordinator in line with her folder, which anyone may have edited: makes the folder the
   * first time (from what Core kept before) and reads persona.md and operating.md.
   */
  async #syncCoordinator(): Promise<void> {
    if (this.#workstationFolder === undefined) return;
    const root = this.#root();
    try {
      await ensureCoordinatorFolder(root, {
        profile: this.#state.profile,
      });
      const persona = await readText(coordinatorFile(root, "persona"));
      const operating = await readText(coordinatorFile(root, "operating"));
      setOperating(operating);
      const outdated = await operatingOutdated(root);
      await this.#change(async (state) => {
        const parsed =
          persona === undefined
            ? undefined
            : parsePersona(persona, state.profile.sections ?? []);
        const next: CoordinatorProfile = {
          ...state.profile,
          folder: coordinatorFolder(root),
        };
        if (parsed !== undefined) {
          if (parsed.name !== undefined) next.name = parsed.name;
          if (parsed.instructions === "") delete next.instructions;
          else next.instructions = parsed.instructions;
          if (parsed.sections.length === 0) delete next.sections;
          else next.sections = parsed.sections;
        }
        if (operating === undefined) delete next.operating;
        else next.operating = operating;
        if (outdated) next.operatingOutdated = true;
        else delete next.operatingOutdated;
        if (JSON.stringify(next) === JSON.stringify(state.profile))
          return { state, result: undefined };
        return { state: withProfile(state, next), result: undefined };
      });
    } catch (error) {
      this.#log.warn("could not read the coordinator's folder", { error });
    }
  }

  /** Takes a project Lead's lead.md, which the owner may have edited, into Core's copy. */
  async #readLead(projectId: string): Promise<void> {
    if (this.#workstationFolder === undefined) return;
    const project = this.#state.projects.find((item) => item.id === projectId);
    if (project === undefined) return;
    let text: string | undefined;
    try {
      text = (await readText(leadFile(this.#root(), project.name)))?.trim();
    } catch (error) {
      this.#log.warn("could not read lead.md", { error });
      return;
    }
    const lead = text === undefined || text === "" ? undefined : text;
    if (lead === project.lead) return;
    await this.#change(async (state) => ({
      state: {
        ...state,
        projects: state.projects.map((item) => {
          if (item.id !== projectId) return item;
          const next = { ...item };
          if (lead === undefined) delete next.lead;
          else next.lead = lead;
          return next;
        }),
      },
      result: undefined,
    }));
  }

  /**
   * Deletes the conversations archived more than `days` days ago (0: never). One archived before archive times were
   * kept counts from now. Returns the ids deleted.
   */
  async deleteExpiredArchives(
    days: number,
    now = Date.now(),
  ): Promise<number[]> {
    if (!(days > 0)) return [];
    const cutoff = now - days * 24 * 60 * 60 * 1000;
    const expired = this.#state.conversations
      .filter(
        (item) =>
          item.archived === true &&
          item.archivedAt !== undefined &&
          item.archivedAt <= cutoff &&
          item.id !== this.coordinatorId,
      )
      .map((item) => item.id);
    // Older archives have no time yet: they start counting now.
    if (
      this.#state.conversations.some(
        (item) => item.archived === true && item.archivedAt === undefined,
      )
    )
      await this.#change(async (state) => ({
        state: {
          ...state,
          conversations: state.conversations.map((item) =>
            item.archived === true && item.archivedAt === undefined
              ? { ...item, archivedAt: now }
              : item,
          ),
        },
        result: undefined,
      }));
    const deleted: number[] = [];
    for (const id of expired) {
      try {
        await this.deleteConversation(id);
        deleted.push(id);
      } catch (error) {
        this.#log.warn(`could not delete archived conversation ${id}`, {
          error: String(error),
        });
      }
    }
    return deleted;
  }

  /** Deletes a conversation; with `files`, its own folder under the Workstation folder too (the owner was asked). */
  deleteConversation(id: number, files = false): Promise<void> {
    return this.#change(async (state) => {
      const stored = this.#stored(state, id);
      if (id === this.coordinatorId)
        throw new WorkspaceError(409, "The coordinator cannot be deleted.");
      await this.#retire([id]);
      const folder = stored.folder;
      if (files && folder !== undefined) {
        const root = this.#root();
        this.#afterPublish.push(() => {
          void removeConversationFolder(root, folder).catch(() => false);
        });
      }
      // A worker's own checkout from before the dev worktree goes with it when nothing in it is uncommitted; the dev
      // worktree and every branch stay.
      const checkout = stored.checkout;
      if (checkout !== undefined)
        this.#afterPublish.push(() => {
          void removeCheckout(checkout);
        });
      this.#log.info(`deleted conversation ${id}`);
      return {
        state: {
          ...state,
          conversations: state.conversations.filter((item) => item.id !== id),
        },
        result: undefined,
      };
    });
  }

  /**
   * Stops deleted conversations and disconnects their viewers. Durable cannot remove a transcript from its store, so
   * the entries stay in the database file, out of every list.
   */
  async #retire(ids: readonly number[]): Promise<void> {
    for (const id of ids) {
      const conversation = await this.#harness.conversation(
        id as ConversationId,
        context,
      );
      await conversation?.abort(context, { background: true });
      const channel = await this.#channels.get(id)?.catch(() => undefined);
      this.#channels.delete(id);
      if (channel !== undefined)
        this.#afterPublish.push(() => {
          channel.gone();
          void channel.close();
        });
    }
  }

  // ---- Models: a default for new conversations, and each conversation's own

  /** The model new conversations start with. */
  async model(): Promise<ModelRef | undefined> {
    return this.#defaults(this.#state).model;
  }

  /**
   * Whether the owner picked a model or a level for the next conversation since the last one started: that pick wins
   * over Preferences' default until a conversation starts with it.
   */
  #picked = { model: false, thinking: false };

  async setModel(model: ModelRef): Promise<void> {
    this.#picked.model = true;
    await this.#change(async (state) => ({
      state: { ...state, model },
      result: undefined,
    }));
  }

  /** The Workstation folder, absolute. */
  #root(): string {
    return workstationRoot(this.#workstationFolder?.());
  }

  /** The project a conversation belongs to, for its secrets. */
  projectIdOf(id: number): string | undefined {
    const stored = this.#state.conversations.find((item) => item.id === id);
    return stored?.coordinatorOf ?? projectOf(this.#state, stored).project?.id;
  }

  /** The Fast switch and the answer length new conversations start with. */
  modelOptions(): ModelOptionValues {
    return this.#state.modelOptions ?? {};
  }

  async setModelOptions(change: ModelOptions): Promise<void> {
    await this.#change(async (state) => {
      const next: ModelOptionValues = { ...state.modelOptions };
      if (change.fast === true) next.fast = true;
      else if (change.fast !== undefined) delete next.fast;
      if (change.answerLength === null) delete next.answerLength;
      else if (change.answerLength !== undefined)
        next.answerLength = change.answerLength;
      return {
        state: {
          ...state,
          modelOptions: Object.keys(next).length === 0 ? undefined : next,
        },
        result: undefined,
      };
    });
  }

  /** A conversation's provider controls, for the request hook; undefined for one Core does not know. */
  providerOptionsOf(id: number): ModelOptionValues | undefined {
    const stored = this.#state.conversations.find((item) => item.id === id);
    if (stored === undefined) return undefined;
    return {
      ...(stored.fast === true ? { fast: true } : {}),
      ...(stored.answerLength === undefined
        ? {}
        : { answerLength: stored.answerLength }),
    };
  }

  /** The thinking level new conversations start with. */
  async thinkingLevel(): Promise<string> {
    return this.#defaults(this.#state).thinkingLevel;
  }

  async setThinkingLevel(level: ModelThinkingLevel): Promise<void> {
    this.#picked.thinking = true;
    await this.#change(async (state) => ({
      state: { ...state, thinkingLevel: level },
      result: undefined,
    }));
  }

  /** What a new conversation starts with: the defaults as they are now. */
  #defaults(state: WorkspaceState): { model: ModelRef; thinkingLevel: string } {
    const chosen = this.#newConversation();
    const ref = chosen.model.trim();
    const slash = ref.indexOf("/");
    const set =
      !this.#picked.model &&
      slash > 0 &&
      this.#models.getModel(ref.slice(0, slash), ref.slice(slash + 1)) !==
        undefined
        ? { provider: ref.slice(0, slash), modelId: ref.slice(slash + 1) }
        : undefined;
    return {
      model: set ?? state.model ?? this.#defaultModel,
      thinkingLevel:
        !this.#picked.thinking &&
        chosen.thinking !== "last" &&
        chosen.thinking !== ""
          ? chosen.thinking
          : (state.thinkingLevel ?? "off"),
    };
  }

  /** What a new conversation in a section's project starts with, where the project sets its own. */
  #projectDefaults(
    state: WorkspaceState,
    sectionId: string | undefined,
  ): { model?: ModelRef; thinkingLevel?: string } {
    const { project } = projectOf(state, {
      sectionId,
    } as StoredConversation);
    return {
      ...(project?.model === undefined ? {} : { model: project.model }),
      ...(project?.thinkingLevel === undefined
        ? {}
        : { thinkingLevel: project.thinkingLevel }),
    };
  }

  /** A model's thinking levels, and `level` clamped to them. */
  #thinking(
    ref: ModelRef,
    level: string,
  ): { level: ModelThinkingLevel; levels: ModelThinkingLevel[] } {
    const model = this.#models.getModel(ref.provider, ref.modelId);
    if (model === undefined) return { level: "off", levels: ["off"] };
    return {
      level: clampThinkingLevel(model, level as ModelThinkingLevel),
      levels: getSupportedThinkingLevels(model),
    };
  }

  /** A conversation as the browser sees it: what is stored, whether it is answering, and its model's levels. */
  #info(state: WorkspaceState, stored: StoredConversation): ConversationInfo {
    const {
      titled: _titled,
      model: own,
      thinkingLevel: _level,
      tools: _tools,
      skills: _skills,
      agents: _agents,
      instructions: _instructions,
      ...rest
    } = stored;
    const defaults = this.#defaults(state);
    const model = own ?? defaults.model;
    const thinking = this.#thinking(
      model,
      stored.thinkingLevel ?? defaults.thinkingLevel,
    );
    const { parked: _parked, ...shown } = rest;
    const run = this.#runState(stored.id);
    // For older clients: parked while every question it waits on is saved for later.
    const waiting = this.#waitingQuestions(state, stored.id);
    const parked =
      run.waiting === true &&
      waiting.length > 0 &&
      waiting.every((item) => item.savedAt !== undefined);
    return {
      ...shown,
      busy: this.#busy.has(stored.id),
      ...run,
      ...(parked ? { parked: true } : {}),
      model,
      thinkingLevel: thinking.level,
      thinkingLevels: thinking.levels,
      controls: controlsFor(
        this.#models.getModel(model.provider, model.modelId),
      ),
    };
  }

  /** What the lists show beside a conversation: how long it has worked, whether it waits on the owner, how it failed. */
  #runState(
    id: number,
  ): Pick<ConversationInfo, "busySince" | "waiting" | "failure" | "stopped"> {
    const activity = this.#busy.has(id) ? this.#activity.get(id) : undefined;
    const ended = this.#busy.has(id) ? undefined : this.#failures.get(id);
    return {
      ...(activity === undefined ? {} : { busySince: activity.since }),
      ...(activity?.waiting === true ? { waiting: true } : {}),
      ...(ended === undefined
        ? {}
        : ended === "aborted"
          ? { stopped: true }
          : { failure: ended }),
    };
  }

  /** Changes one conversation's model, keeping its thinking level one the new model supports. */
  setConversationModel(id: number, model: ModelRef): Promise<ConversationInfo> {
    return this.#change(async (state) => {
      const current = this.#stored(state, id);
      const conversation: StoredConversation = {
        ...current,
        model,
        thinkingLevel: this.#thinking(
          model,
          current.thinkingLevel ?? this.#defaults(state).thinkingLevel,
        ).level,
      };
      const next = {
        ...state,
        conversations: state.conversations.map((item) =>
          item.id === id ? conversation : item,
        ),
      };
      this.#log.info(
        `conversation ${id} model set to ${model.provider}/${model.modelId}`,
      );
      return { state: next, result: this.#info(next, conversation) };
    });
  }

  /** Changes one conversation's thinking level, one its model supports. */
  setConversationThinking(
    id: number,
    level: string,
  ): Promise<ConversationInfo> {
    return this.#change(async (state) => {
      const current = this.#stored(state, id);
      const { levels } = this.#thinking(
        current.model ?? this.#defaults(state).model,
        "off",
      );
      if (!levels.includes(level as ModelThinkingLevel))
        throw new WorkspaceError(
          400,
          `This model's thinking levels are ${levels.join(", ")}.`,
        );
      const conversation = { ...current, thinkingLevel: level };
      const next = {
        ...state,
        conversations: state.conversations.map((item) =>
          item.id === id ? conversation : item,
        ),
      };
      return { state: next, result: this.#info(next, conversation) };
    });
  }

  /**
   * A real provider is connected and new conversations no longer start on the built-in model: conversations and
   * projects still set to it move to the default model, so the built-in one answers nowhere once a sign-in exists.
   */
  leaveBuiltin(): Promise<number> {
    return this.#change(async (state) => {
      const builtin = this.#defaultModel;
      const same = (ref: ModelRef | undefined) =>
        ref?.provider === builtin.provider && ref.modelId === builtin.modelId;
      const defaults = this.#defaults(state);
      const moving = state.conversations.filter((item) => same(item.model));
      const projects = state.projects.filter((item) => same(item.model));
      if (
        same(defaults.model) ||
        (moving.length === 0 && projects.length === 0)
      )
        return { state, result: 0 };
      const level = this.#thinking(
        defaults.model,
        defaults.thinkingLevel,
      ).level;
      const answerLength = state.modelOptions?.answerLength;
      this.#log.info(
        `${moving.length} conversation(s) moved off the built-in model to ${defaults.model.provider}/${defaults.model.modelId}`,
      );
      return {
        state: {
          ...state,
          conversations: state.conversations.map((item) =>
            same(item.model)
              ? {
                  ...item,
                  model: defaults.model,
                  thinkingLevel: level,
                  ...(answerLength === undefined ? {} : { answerLength }),
                }
              : item,
          ),
          projects: state.projects.map((item) => {
            if (!same(item.model)) return item;
            const { model: _model, thinkingLevel: _level, ...rest } = item;
            return rest;
          }),
        },
        result: moving.length,
      };
    });
  }

  /** A provider was disconnected: conversations that used it go back to the built-in model. */
  forgetProvider(providerId: string): Promise<void> {
    return this.#change(async (state) => {
      if (
        !state.conversations.some((item) => item.model?.provider === providerId)
      )
        return { state, result: undefined };
      return {
        state: {
          ...state,
          conversations: state.conversations.map((item) =>
            item.model?.provider === providerId
              ? { ...item, model: this.#defaultModel, thinkingLevel: "off" }
              : item,
          ),
        },
        result: undefined,
      };
    });
  }

  /** A conversation's instructions, with the names of the owner's secrets. */
  #instructions(
    state: WorkspaceState,
    conversation: StoredConversation,
    role?: string,
  ) {
    const text = instructionsFor(
      { ...state, delegationOrder: this.#delegationOrder() },
      conversation,
      this.#folderNote(state, conversation),
      role,
      role === undefined ? this.#briefing(state, conversation) : undefined,
    );
    const secrets = this.#secretsNote(
      projectOf(state, conversation).project?.id,
    );
    return secrets === undefined ? text : `${text}\n\n${secrets}`;
  }

  /** The line on the secrets a conversation's bash has, last in its instructions; undefined when there are none. */
  #secretsNote(projectId: string | undefined): string | undefined {
    const names = this.#secrets?.names(projectId) ?? [];
    if (names.length === 0) return undefined;
    return `Secrets the owner saved, set in bash's environment by name: ${names.map((name) => `$${name}`).join(", ")}. Use them by name in commands (such as \`curl -H "Authorization: Bearer $${names[0]}"\`); never print, echo or write their values. Tool results show any value that slips out as [secret NAME].`;
  }

  /** The work ledger's rows, for the briefing. */
  #workItems(): BriefingWork[] {
    return this.#workShown(this.#state).work ?? [];
  }

  /** Core's briefing for Athena and a project's coordinator; undefined for any other conversation. */
  #briefing(
    state: WorkspaceState,
    conversation: StoredConversation,
  ): string | undefined {
    const profile = profileOf(state, conversation);
    if (profile !== PROFILES.athena && profile !== PROFILES.coordinator)
      return undefined;
    const workspace = { ...this.workspace(), projects: state.projects };
    const setup =
      this.#newComputer &&
      profile === PROFILES.athena &&
      this.#workstationFolder !== undefined
        ? `This computer is new to the owner's folder (${this.#root()}): it was used on another one before. Read setup/README.md there, check each item on this computer, do what you can, and ask the owner for the rest, sign-ins always.`
        : undefined;
    const text =
      briefing(workspace, {
        caller: conversation.id,
        projectId: conversation.coordinatorOf,
        work: this.#workItems(),
        outcomes: rollupLine(
          outcomeRollup(
            (state.work ?? []).filter(
              (row) =>
                conversation.coordinatorOf === undefined ||
                row.projectId === conversation.coordinatorOf,
            ),
            Date.now(),
          ),
        ),
      }) || undefined;
    const clash =
      profile === PROFILES.athena && state.profile.operatingOutdated === true
        ? clashNote(this.#root())
        : undefined;
    return (
      [setup, clash, text, this.#subscriptions()]
        .filter(Boolean)
        .join("\n\n") || undefined
    );
  }

  /** The folder a conversation works in; Athena without folders of her own works in the Workstation folder. */
  #folderOf(
    state: WorkspaceState,
    conversation: StoredConversation,
  ): string | undefined {
    return (
      folderFor(state, conversation) ??
      (conversation.id === state.coordinator &&
      this.#workstationFolder !== undefined
        ? this.#root()
        : undefined)
    );
  }

  /** Where a conversation keeps what it makes: its own folder's outputs/ and scratch/, or its project's scratch folder. */
  #folderNote(
    state: WorkspaceState,
    conversation: StoredConversation,
  ): string | undefined {
    if (conversation.checkout !== undefined) return undefined;
    const project = projectOf(state, conversation).project;
    if (project === undefined) {
      if (
        conversation.folder === undefined ||
        conversation.id === state.coordinator
      )
        return undefined;
      return `Your folder is ${conversation.folder}. Put what you make for the owner in outputs/ and working files in scratch/.`;
    }
    if (this.#workstationFolder === undefined) return undefined;
    const scratch = projectScratch(this.#root(), project.name);
    return `Keep working files (notes, drafts, throwaway scripts) out of the project's folders: put them in ${scratch}, creating it when needed.`;
  }

  /** What a conversation runs with: its own model, and its project's folder and instructions. */
  #agentFor(state: WorkspaceState, conversation: StoredConversation) {
    const defaults = this.#defaults(state);
    const model = conversation.model ?? defaults.model;
    return {
      model,
      thinkingLevel: this.#thinking(
        model,
        conversation.thinkingLevel ?? defaults.thinkingLevel,
      ).level,
      cwd: this.#folderOf(state, conversation) ?? null,
      instructions: this.#instructions(state, conversation),
      tools: this.#toolsFor(state, conversation),
      ...this.#runFor(state, conversation),
    };
  }

  /**
   * Which admin tools are on for a conversation. A profile that switches them on has them by default (Athena, and a
   * project's coordinator, where the project's own setting and then the conversation's can switch them off); a
   * profile that leaves them out never has them (a worker); any other conversation in a project has them only when
   * switched on for that conversation alone; none else is offered them. The machine's and the project's tool switches
   * never turn them on for an ordinary conversation.
   */
  #adminSwitches(
    state: WorkspaceState,
    conversation: StoredConversation,
  ): Record<string, boolean> {
    const own = Object.fromEntries(
      Object.entries(conversation.tools ?? {}).filter(([name]) =>
        isAdminTool(name),
      ),
    );
    const all = (on: boolean) =>
      Object.fromEntries(ADMIN_TOOLS.map((name) => [name, on]));
    const profile = profileOf(state, conversation);
    const project = projectOf(state, conversation).project;
    const off = Object.fromEntries(
      [...this.#profileOff(profile)]
        .filter((name) => isAdminTool(name))
        .map((name) => [name, false]),
    );
    if (this.#profileOn(profile).has(ADMIN_TOOLS[0] as string)) {
      const projects = Object.fromEntries(
        Object.entries(project?.tools ?? {}).filter(([name]) =>
          isAdminTool(name),
        ),
      );
      return { ...all(true), ...off, ...projects, ...own };
    }
    if (project === undefined) return all(false);
    return { ...all(false), ...own };
  }

  /** The tools a profile switches on for itself, by name. */
  #profileOn(profile: Profile | undefined): Set<string> {
    return new Set(
      (profile?.on ?? []).flatMap(
        (name) => this.#tools.groupTools(name) ?? [name],
      ),
    );
  }

  /** A profile's defaults as switches: what it switches on, then what it switches off. */
  #profileDefaults(profile: Profile | undefined): Record<string, boolean> {
    return {
      ...Object.fromEntries(
        [...this.#profileOn(profile)].map((name) => [name, true]),
      ),
      ...Object.fromEntries(
        [...this.#profileOff(profile)].map((name) => [name, false]),
      ),
    };
  }

  /** The tools a profile switches off for itself by default, by name. */
  #profileOff(profile: Profile | undefined): Set<string> {
    return new Set(
      (profile?.off ?? []).flatMap(
        (name) => this.#tools.groupTools(name) ?? [name],
      ),
    );
  }

  /** The switch levels with the admin tools taken out of every level and put back as `#adminSwitches` says. */
  #levelsFor(state: WorkspaceState, conversation: StoredConversation) {
    const strip = (switches: Record<string, boolean> | undefined) =>
      switches === undefined
        ? undefined
        : Object.fromEntries(
            Object.entries(switches).filter(([name]) => !isAdminTool(name)),
          );
    const levels = this.#toolLevels(state, conversation);
    const profile = profileOf(state, conversation);
    return {
      projectId: projectOf(state, conversation).project?.id,
      defaults: strip(levels.defaults),
      project: strip(levels.project),
      profile: strip(this.#profileDefaults(profile)),
      conversation: {
        ...strip(levels.conversation),
        ...this.#adminSwitches(state, conversation),
      },
    };
  }

  /**
   * The tools a conversation's agent gets: what is switched on for it. A profile only sets defaults (a coordinator's
   * delegation tools on, Athena's file tools off), and the conversation's own switches win. A worker starts from the
   * switches of the conversation that started it.
   */
  #toolsFor(state: WorkspaceState, conversation: StoredConversation) {
    const levels = this.#levelsFor(state, conversation);
    const hasFolder = this.#folderOf(state, conversation) !== undefined;
    const profile = profileOf(state, conversation);
    const parent =
      conversation.workerOf === undefined
        ? undefined
        : state.conversations.find((item) => item.id === conversation.workerOf);
    const defaults = this.#profileDefaults(profile);
    // A worker starts with a copy of its parent's switches, except where its profile sets a default.
    const inherited = Object.fromEntries(
      Object.entries(parent?.tools ?? {}).filter(
        ([name]) => !(name in defaults),
      ),
    );
    const own = { ...inherited, ...levels.conversation };
    return (
      this.#tools
        .enabled({ ...levels, conversation: own }, hasFolder)
        // A side chat changes nothing, so the tools that write files are off.
        .filter(
          (tool) =>
            conversation.sideOf === undefined ||
            !SIDE_LACKS.includes(tool.name),
        )
    );
  }

  /**
   * Its turn limit and compaction choice: its own, else its project's, else the defaults (compaction then follows the
   * harness's).
   */
  #runFor(
    state: WorkspaceState,
    conversation: StoredConversation,
  ): {
    maxTurns: number | null;
    compaction: CompactionSettings | null;
  } {
    const defaults = this.#runDefaults();
    const turns = conversation.maxTurns ?? defaults.maxTurns;
    const compaction = compactionFor(
      projectOf(state, conversation).project,
      conversation,
    );
    // The context limit becomes the room kept for the answer, unless the project or the conversation set that room.
    if (
      compaction.reserveTokens === undefined &&
      defaults.context !== undefined
    ) {
      const model = conversation.model ?? this.#defaults(state).model;
      const window = this.#models.getModel(
        model.provider,
        model.modelId,
      )?.contextWindow;
      const reserve = reserveFor(window, defaults.context);
      if (reserve !== undefined) compaction.reserveTokens = reserve;
    }
    return {
      maxTurns: turns > 0 ? turns : null,
      compaction: Object.keys(compaction).length === 0 ? null : compaction,
    };
  }

  // ---- Switches: tools, skills and agents are each switched at the defaults, a project and a conversation alike

  /** Sets one level's switches; `null` removes a switch so the level below decides again. */
  #setDefaultSwitches(
    kind: SwitchKind,
    change: Readonly<Record<string, boolean | null>>,
  ): Promise<void> {
    return this.#change(async (state) => ({
      state: { ...state, [kind]: applySwitches(state[kind], change) },
      result: undefined,
    }));
  }

  #setProjectSwitches(
    id: string,
    kind: SwitchKind,
    change: Readonly<Record<string, boolean | null>>,
  ): Promise<Project> {
    return this.#change(async (state) => {
      const { [kind]: current, ...rest } = this.#project(state, id);
      const switches = applySwitches(current, change);
      const project: Project =
        switches === undefined ? rest : { ...rest, [kind]: switches };
      return {
        state: {
          ...state,
          projects: state.projects.map((item) =>
            item.id === id ? project : item,
          ),
        },
        result: project,
      };
    });
  }

  #setConversationSwitches(
    id: number,
    kind: SwitchKind,
    change: Readonly<Record<string, boolean | null>>,
  ): Promise<void> {
    return this.#change(async (state) => {
      const { [kind]: current, ...rest } = this.#stored(state, id);
      const switches = applySwitches(current, change);
      const conversation: StoredConversation =
        switches === undefined ? rest : { ...rest, [kind]: switches };
      return {
        state: {
          ...state,
          conversations: state.conversations.map((item) =>
            item.id === id ? conversation : item,
          ),
        },
        result: undefined,
      };
    });
  }

  // ---- Tools: switched on or off by the defaults, a project, or one conversation

  #toolLevels(
    state: WorkspaceState,
    conversation: StoredConversation | undefined,
  ): ToolLevels {
    return {
      defaults: state.tools,
      project: projectOf(state, conversation).project?.tools,
      conversation: conversation?.tools,
    };
  }

  #checkTools(change: SetTools): void {
    for (const name of Object.keys(change.tools))
      if (!this.#tools.has(name))
        throw new WorkspaceError(404, `No tool is called ${name}.`);
  }

  /** Every tool group, with the switches for conversations outside projects. */
  toolCatalog(): ToolCatalogInfo {
    return {
      groups: this.#tools.groups.map(
        ({ extension: _extension, registrations, ...group }) => ({
          ...group,
          tools: group.tools.map((tool) => {
            const registration = registrations.find(
              (item) => item.name === tool.name,
            );
            return {
              ...tool,
              ...(registration?.parameters === undefined
                ? {}
                : { parameters: registration.parameters }),
              origin: toolOrigin(group.id, tool.name),
            };
          }),
        }),
      ),
      defaults: this.#state.tools ?? {},
    };
  }

  /** The file a tool's code is in, read-only, for Preferences. */
  async toolSource(name: string): Promise<ToolSourceFile> {
    const group = this.#tools.groups.find((item) =>
      item.tools.some((tool) => tool.name === name),
    );
    if (group === undefined)
      throw new WorkspaceError(404, `No tool is called ${name}.`);
    const file = await readOrigin(toolOrigin(group.id, name));
    if (file === undefined)
      throw new WorkspaceError(404, `Core cannot show ${name}'s code.`);
    return file;
  }

  setDefaultTools(change: SetTools): Promise<ToolCatalogInfo> {
    this.#checkTools(change);
    return this.#setDefaultSwitches("tools", change.tools).then(() =>
      this.toolCatalog(),
    );
  }

  setProjectTools(id: string, change: SetTools): Promise<Project> {
    this.#checkTools(change);
    return this.#setProjectSwitches(id, "tools", change.tools);
  }

  setConversationTools(id: number, change: SetTools): Promise<void> {
    this.#checkTools(change);
    return this.#setConversationSwitches(id, "tools", change.tools);
  }

  // ---- Skills: found on the machine, switched on or off like tools

  #skillLevels(
    state: WorkspaceState,
    conversation: StoredConversation | undefined,
  ): SkillLevels {
    return {
      defaults: state.skills,
      project: projectOf(state, conversation).project?.skills,
      conversation: conversation?.skills,
    };
  }

  /** A conversation's skills, its folder's instruction files and its model's window: for its prompt. */
  async conversationSkills(
    id: number,
  ): Promise<ConversationSkills | undefined> {
    const state = this.#state;
    const stored = state.conversations.find((item) => item.id === id);
    if (stored === undefined) return undefined;
    const folder = folderFor(state, stored);
    const [scan, folderFiles] = await Promise.all([
      this.#skills.scan(folder, rootChoices(state)),
      this.#skills.folderFiles(folder),
    ]);
    const model = stored.model ?? this.#defaults(state).model;
    return {
      skills: resolveSkills(scan.skills, this.#skillLevels(state, stored)),
      folderFiles,
      window: this.#models.getModel(model.provider, model.modelId)
        ?.contextWindow,
    };
  }

  /** `/skill:name [text]`, or `$name` anywhere in the text: what the model gets instead of it, or undefined for any other text. */
  async #expandSkill(
    id: number,
    text: string,
  ): Promise<{ text: string; enable?: string[] } | undefined> {
    if (!text.trimStart().startsWith("/skill:") && !text.includes("$"))
      return undefined;
    const found = await this.conversationSkills(id);
    const expanded =
      (await expandSkillCommand(text, found?.skills ?? [])) ??
      (await expandSkillMentions(text, found?.skills ?? []));
    if (expanded === undefined) return undefined;
    if ("missing" in expanded)
      throw new WorkspaceError(404, `No skill is called ${expanded.missing}.`);
    return expanded;
  }

  // ---- Agents: found on the machine, switched on or off like skills; `#name` makes a conversation one

  #agentLevels(
    state: WorkspaceState,
    conversation: StoredConversation | undefined,
  ): AgentLevels {
    return {
      defaults: state.agents,
      project: projectOf(state, conversation).project?.agents,
      conversation: conversation?.agents,
    };
  }

  /** `#name text`, or a lone `#`: stores the agent the conversation becomes, and says what the model gets instead of the text. */
  async #hashCommand(
    id: number,
    message: SendMessage,
  ): Promise<{ text: string; changed: boolean; ask?: string }> {
    const command: HashCommand | undefined = parseHash(message.text);
    if (command === undefined) return { text: message.text, changed: false };
    const withImages = (message.images?.length ?? 0) > 0;
    if (command.kind === "clear") {
      if (!withImages)
        throw new WorkspaceError(
          400,
          "Nothing to send: a lone # only drops the agent.",
        );
      await this.setActiveAgent(id, { agent: null });
      return { text: "", changed: true };
    }
    const found = findAgent(await agentDefs.lookup(id), command.name);
    if ("error" in found)
      throw new WorkspaceError(404, `No agent is called ${command.name}.`);
    if (found.agent.mode === "ask") {
      const state = this.#state;
      const stored = this.#stored(state, id);
      if (
        !this.#toolsFor(state, stored).some((tool) => tool.name === AGENT_TOOL)
      )
        throw new WorkspaceError(
          409,
          `${command.name} runs as a child agent, and the agent tool is switched off here.`,
        );
      if (command.rest === "" && !withImages)
        throw new WorkspaceError(
          400,
          `Say what ${command.name} should do after #${command.name}.`,
        );
      return { text: command.rest, changed: true, ask: command.name };
    }
    if (command.rest === "" && !withImages)
      throw new WorkspaceError(
        400,
        `Write your message after #${command.name}; to switch without one, use the agent control.`,
      );
    await this.setActiveAgent(id, { agent: command.name });
    return { text: command.rest, changed: true };
  }

  /**
   * What the conversation's active agent is here: the agent if it is found and switched on, the model its file names
   * when the owner can use it, and the tools it lists that this conversation cannot give it.
   */
  async #activeFor(stored: StoredConversation): Promise<
    | {
        def: ReturnType<typeof resolveAgents>[number];
        model: ModelRef | undefined;
        modelMissing: boolean;
        tools: ReturnType<typeof narrowTools<{ name: string }>>;
      }
    | undefined
  > {
    if (stored.agent === undefined) {
      this.#activeLists.delete(stored.id);
      return undefined;
    }
    const state = this.#state;
    const scan = await this.#agents.scan(folderFor(state, stored));
    const def = switchedOn(
      resolveAgents(scan.agents, this.#agentLevels(state, stored)),
    ).find((agent) => agent.name === stored.agent);
    if (def === undefined) return undefined;
    let model: ModelRef | undefined;
    const named = def.model?.trim();
    const wants = named !== undefined && named !== "" && named !== "inherit";
    if (wants) {
      const available = await this.#models.getAvailable().catch(() => []);
      const found = matchModel(named, available);
      if (found !== undefined)
        model = { provider: found.provider, modelId: found.id };
    }
    // Its tools, as a profile's: only those it lists, never those it rules out, and those it switches on are on
    // (where they can run here) whatever the conversation's switches say.
    const narrowed = narrowTools(
      def.tools,
      this.#toolsFor(state, stored),
      (name) => this.#tools.has(name),
    );
    const never = expandTools(def.disallowedTools, this.#tools.groupTools);
    const wanted = expandTools(def.on, this.#tools.groupTools);
    const added =
      wanted.size === 0
        ? []
        : this.#tools
            .enabled(
              {
                conversation: Object.fromEntries(
                  [...wanted].map((name) => [name, true]),
                ),
                projectId: projectOf(state, stored).project?.id,
              },
              folderFor(state, stored) !== undefined,
            )
            .filter(
              (tool) =>
                wanted.has(tool.name) &&
                !narrowed.tools.some((have) => have.name === tool.name),
            );
    this.#activeLists.set(stored.id, startsOf(def.agents));
    return {
      def,
      model,
      modelMissing: wants && model === undefined,
      tools: {
        ...narrowed,
        tools: [...narrowed.tools, ...added].filter(
          (tool) => !never.has(tool.name),
        ),
      },
    };
  }

  /** `base` (what a conversation runs with) with its active agent merged in: instructions added, model replaced, tools narrowed. */
  async #withActiveAgent<
    T extends {
      model: ModelRef;
      thinkingLevel: string;
      instructions: string;
      tools: { name: string }[];
    },
  >(stored: StoredConversation, base: T): Promise<T> {
    const active = await this.#activeFor(stored);
    if (active === undefined) return base;
    const found = await this.conversationSkills(stored.id);
    const skills = await Promise.all(
      (active.def.skills ?? [])
        .map((name) =>
          found?.skills.find(
            (skill) =>
              skill.name === name && skill.enabled && skill.status === "ok",
          ),
        )
        .filter((skill) => skill !== undefined)
        .map((skill) => skillText(skill)),
    );
    const model = active.model ?? base.model;
    return {
      ...base,
      instructions: beInstructions(base.instructions, active.def, skills),
      tools: active.tools.tools as T["tools"],
      ...(active.model === undefined
        ? {}
        : {
            model,
            thinkingLevel: this.#thinking(
              model,
              stored.thinkingLevel ?? this.#defaults(this.#state).thinkingLevel,
            ).level,
          }),
    };
  }

  /** The agent a conversation is, as the header shows it; undefined when it is itself. */
  async activeAgent(id: number): Promise<ActiveAgent | undefined> {
    const stored = this.#stored(this.#state, id);
    if (stored.agent === undefined) return undefined;
    const active = await this.#activeFor(stored);
    if (active === undefined)
      return {
        name: stored.agent,
        description: "",
        mode: "be",
        toolProblems: [],
        missing: true,
      };
    const { def } = active;
    return {
      name: def.name,
      description: def.description,
      mode: def.mode ?? "be",
      ...(def.avatar === undefined ? {} : { avatar: def.avatar }),
      ...(def.color === undefined ? {} : { color: def.color }),
      ...(def.tone === undefined ? {} : { tone: def.tone }),
      ...(def.skills === undefined ? {} : { skills: def.skills }),
      ...(def.model === undefined ? {} : { model: def.model }),
      ...(active.modelMissing ? { modelMissing: true } : {}),
      toolProblems: active.tools.problems,
    };
  }

  /** Makes a conversation the named agent, or with `null` itself again. */
  async setActiveAgent(
    id: number,
    input: { agent: string | null },
  ): Promise<ActiveAgent | undefined> {
    if (input.agent !== null) {
      const found = findAgent(await agentDefs.lookup(id), input.agent);
      if ("error" in found)
        throw new WorkspaceError(404, `No agent is called ${input.agent}.`);
      if (found.agent.mode === "ask")
        throw new WorkspaceError(
          400,
          `${input.agent} runs as a subagent: write what it should do after #${input.agent}.`,
        );
    }
    await this.#change(async (state) => {
      const { agent: _agent, ...rest } = this.#stored(state, id);
      const conversation: StoredConversation =
        input.agent === null ? rest : { ...rest, agent: input.agent };
      return {
        state: {
          ...state,
          conversations: state.conversations.map((item) =>
            item.id === id ? conversation : item,
          ),
        },
        result: undefined,
      };
    });
    return this.activeAgent(id);
  }

  /** The files and folders `@` offers: inside a conversation's folder, or a new conversation's project folder. */
  async projectPaths(
    input: { conversation?: number; project?: string },
    query: string,
  ): Promise<ProjectPaths> {
    const state = this.#state;
    const root =
      input.conversation !== undefined
        ? folderFor(
            state,
            state.conversations.find((item) => item.id === input.conversation),
          )
        : input.project !== undefined
          ? this.#project(state, input.project).folders[0]
          : undefined;
    if (root === undefined) return { root: undefined, entries: [] };
    return {
      root: basename(root),
      entries: await listProjectPaths(root, query.slice(0, 500)),
    };
  }

  /** The folders a conversation's (or a project's) files may be read from: its project's. */
  #fileFolders(input: { conversation?: number; project?: string }): string[] {
    const state = this.#state;
    if (input.conversation !== undefined)
      return [
        ...(projectOf(
          state,
          state.conversations.find((item) => item.id === input.conversation),
        ).project?.folders ?? []),
      ];
    if (input.project !== undefined)
      return [...this.#project(state, input.project).folders];
    return [];
  }

  /** One file of a conversation's project, read-only, for the viewer; anything outside its folders is refused. */
  async projectFile(
    input: { conversation?: number; project?: string },
    path: string,
  ): Promise<SkillFileContent> {
    const content = await readProjectFile(this.#fileFolders(input), path);
    if (content === undefined)
      throw new WorkspaceError(404, "The project has no such file.");
    return content;
  }

  /** The real path of one file of a conversation's project, to send as it is. */
  async projectFileRealPath(
    input: { conversation?: number; project?: string },
    path: string,
  ): Promise<string> {
    const real = await projectFilePath(this.#fileFolders(input), path);
    if (real === undefined)
      throw new WorkspaceError(404, "The project has no such file.");
    return real;
  }

  /**
   * Every agent definition found, with the switches for new conversations; with a project, its folders' and switches
   * too; with a conversation, its own folder's and all three levels of switches.
   */
  async agentCatalog(
    projectId?: string,
    conversationId?: number,
  ): Promise<AgentDefCatalog> {
    const state = this.#state;
    const stored =
      conversationId === undefined
        ? undefined
        : this.#stored(state, conversationId);
    const project =
      projectId === undefined ? undefined : this.#project(state, projectId);
    const scan = await this.#agents.scan(
      stored === undefined ? project?.folders[0] : folderFor(state, stored),
    );
    return {
      agents: resolveAgents(
        scan.agents,
        stored === undefined
          ? { defaults: state.agents, project: project?.agents }
          : this.#agentLevels(state, stored),
      ),
      roots: scan.roots,
      defaults: state.agents ?? {},
      ...(state.startAs === undefined ? {} : { startAs: state.startAs }),
      removedRoots: (state.removedAgentRoots ?? []).length,
    };
  }

  // Delegation order and agent folders live in agents-admin.ts.

  delegationState(): DelegationState {
    return this.#agentsAdmin.delegationState();
  }

  setDelegationOrder(input: SetDelegationOrder): Promise<DelegationState> {
    return this.#agentsAdmin.setDelegationOrder(input);
  }

  async setAgentRoots(change: SetAgentRoots): Promise<AgentDefCatalog> {
    await this.#agentsAdmin.setRoots(change);
    return this.agentCatalog();
  }

  /** Writes one of the owner's own agent definitions. */
  async saveAgentDef(input: SaveAgentDef): Promise<AgentDefCatalog> {
    await this.#agents.save(input);
    return this.agentCatalog();
  }

  async deleteAgentDef(name: string): Promise<AgentDefCatalog> {
    await this.#agents.remove(name);
    return this.agentCatalog();
  }

  /** The folders the global coordinator works in. */
  async workspaceFolders(): Promise<WorkspaceFolders> {
    const folders = await Promise.all(
      (this.#state.workspaceFolders ?? []).map(async (path) => ({
        path,
        exists:
          (await stat(path).catch(() => undefined))?.isDirectory() === true,
      })),
    );
    return { folders };
  }

  /** Adds a folder (it must exist) to the global coordinator's workspace folders, or forgets one. */
  async setWorkspaceFolders(
    change: SetWorkspaceFolders,
  ): Promise<WorkspaceFolders> {
    let added: string | undefined;
    if (change.add !== undefined) {
      if (!isAbsolute(change.add) && !change.add.startsWith("~"))
        throw new WorkspaceError(400, "Give the folder's full path.");
      added = resolve(change.add.replace(/^~(?=$|\/)/, this.#skills.userHome));
      const info = await stat(added).catch(() => undefined);
      if (info?.isDirectory() !== true)
        throw new WorkspaceError(400, `${added} is not a folder.`);
      if ((this.#state.workspaceFolders ?? []).includes(added))
        throw new WorkspaceError(409, `${added} is already in the list.`);
    }
    await this.#change(async (current) => {
      const list = (current.workspaceFolders ?? []).filter(
        (path) => path !== change.remove,
      );
      if (added !== undefined) list.push(added);
      return {
        state: {
          ...current,
          workspaceFolders: list.length === 0 ? undefined : list,
        },
        result: undefined,
      };
    });
    return this.workspaceFolders();
  }

  /** Makes a folder for a new project, only inside one of the workspace folders; returns its full path. */
  async #makeWorkspaceFolder(path: string): Promise<string> {
    const target = resolve(path);
    const inside = (this.#state.workspaceFolders ?? []).some((root) => {
      const rel = relative(root, target);
      return rel !== "" && !rel.startsWith("..") && !isAbsolute(rel);
    });
    if (!inside)
      throw new WorkspaceError(
        403,
        "That is outside the workspace folders the owner gave the coordinator.",
      );
    await mkdir(target, { recursive: true });
    return target;
  }

  /** Forgets every cached agent scan, for the Agents page's refresh. */
  refreshAgents(): void {
    this.#agents.refresh();
  }

  #checkAgents(change: SetAgents): void {
    for (const name of Object.keys(change.agents))
      if (!/^[A-Za-z0-9._-]{1,64}$/.test(name))
        throw new WorkspaceError(400, `"${name}" is not an agent name.`);
  }

  async setDefaultAgents(change: SetAgents): Promise<AgentDefCatalog> {
    this.#checkAgents(change);
    await this.#setDefaultSwitches("agents", change.agents);
    if (change.startAs !== undefined) {
      const startAs = change.startAs ?? undefined;
      await this.#change(async (state) => ({
        state: { ...state, startAs },
        result: undefined,
      }));
    }
    return this.agentCatalog();
  }

  setProjectAgents(id: string, change: SetAgents): Promise<Project> {
    this.#checkAgents(change);
    return this.#setProjectSwitches(id, "agents", change.agents);
  }

  setConversationAgents(id: number, change: SetAgents): Promise<void> {
    this.#checkAgents(change);
    return this.#setConversationSwitches(id, "agents", change.agents);
  }

  // The skill folders' files and choices live in skills-admin.ts.

  skillCatalog(projectId?: string): Promise<SkillCatalog> {
    return this.#skillsAdmin.catalog(projectId);
  }

  async setSkillRoots(change: SetSkillRoots): Promise<SkillCatalog> {
    await this.#skillsAdmin.setRoots(change);
    return this.skillCatalog();
  }

  skillFile(path: string): Promise<SkillFile> {
    return this.#skillsAdmin.file(path);
  }

  skillFileContent(path: string, file: string): Promise<SkillFileContent> {
    return this.#skillsAdmin.fileContent(path, file);
  }

  skillPathToOpen(path: string, file?: string): Promise<string> {
    return this.#skillsAdmin.pathToOpen(path, file);
  }

  /** Forgets cached scans, so the next read looks at the disk again. */
  refreshSkills(): void {
    this.#skills.refresh();
  }

  #checkSkills(change: SetSkills): void {
    for (const name of Object.keys(change.skills))
      if (!/^[A-Za-z0-9._-]{1,64}$/.test(name))
        throw new WorkspaceError(400, `"${name}" is not a skill name.`);
  }

  setDefaultSkills(change: SetSkills): Promise<SkillCatalog> {
    this.#checkSkills(change);
    return this.#setDefaultSwitches("skills", change.skills).then(() =>
      this.skillCatalog(),
    );
  }

  setProjectSkills(id: string, change: SetSkills): Promise<Project> {
    this.#checkSkills(change);
    return this.#setProjectSwitches(id, "skills", change.skills);
  }

  setConversationSkills(id: number, change: SetSkills): Promise<void> {
    this.#checkSkills(change);
    return this.#setConversationSwitches(id, "skills", change.skills);
  }

  /**
   * Switches skill folders on or off, adds a folder by path, or forgets an added one. Only folders Core lists for the
   * machine or a project are accepted; an added folder must exist.
   */
  /** A found skill's `SKILL.md` and files, read-only; a path no scan found is refused. */
  /** One file of a found skill, read-only; a file outside the skill's folder is refused. */
  /** The folder of a found skill, or one file in it, to show in the file manager; anything else is refused. */
  // ---- Instructions: Workstation's fixed layer and the owner's own

  promptList(): PromptList {
    return {
      workstation: BASE,
      everyone: this.#state.instructions ?? "",
    };
  }

  /** The system prompt a conversation was last sent, section by section, and its tools then. */
  async finalPrompt(id: number): Promise<FinalPrompt> {
    const scan = await (await this.#channel(id)).contextScan();
    return {
      sections: scan.sections.map(([key, text]) => ({ key, text })),
      tools: scan.tools,
    };
  }

  /** Each tool's switch for a conversation, and the level that set it, in the Tools page's groups. */
  #toolGroups(state: WorkspaceState, stored: StoredConversation) {
    const folder = this.#folderOf(state, stored);
    return (
      this.#tools
        .resolve(this.#levelsFor(state, stored), folder !== undefined)
        // A studio's tools are listed only in its own project.
        .filter(
          (group) =>
            group.projectId === undefined ||
            group.projectId === projectOf(state, stored).project?.id,
        )
        // The admin tools: switches like any, except that outside a project and for workers they cannot be used.
        .map((group) => {
          if (group.scope === undefined) return group;
          const why =
            stored.workerOf !== undefined
              ? "Not for workers"
              : stored.id !== this.coordinatorId &&
                  projectOf(state, stored).project === undefined
                ? "Needs a project"
                : undefined;
          if (why === undefined) return group;
          return {
            ...group,
            tools: group.tools.map((tool) => ({
              ...tool,
              enabled: false,
              unavailable: why,
            })),
          };
        })
    );
  }

  /**
   * What the coordinator or a project's Lead would be sent now, with `draft`'s unsaved changes applied: every part of
   * the system prompt in order, with where it comes from, and every tool with the switch that decided it. It runs the
   * same functions a real turn does (instructionLayers, the tool switches, the skills, agents and switched-off
   * sections), so what it shows is what the model gets.
   */
  async promptPreview(request: PromptPreviewRequest): Promise<PromptPreview> {
    const draft = request.draft ?? {};
    let state: WorkspaceState = this.#state;
    let stored: StoredConversation;
    if (request.target === "coordinator") {
      stored = this.#stored(state, this.coordinatorId);
    } else {
      const project = this.#project(state, request.target.lead);
      const existing =
        project.coordinator === undefined
          ? undefined
          : state.conversations.find((item) => item.id === project.coordinator);
      const section = state.sections.find(
        (item) => item.projectId === project.id,
      );
      stored = existing ?? {
        id: 0,
        ...(section === undefined ? {} : { sectionId: section.id }),
        coordinatorOf: project.id,
        title: "Coordinator",
        titled: true,
        createdAt: 0,
        updatedAt: 0,
      };
    }
    // The draft, on a copy of the workspace.
    if (draft.instructions !== undefined || draft.sections !== undefined) {
      const profile = { ...state.profile };
      if (draft.instructions !== undefined)
        profile.instructions = draft.instructions;
      if (draft.sections !== undefined) profile.sections = draft.sections;
      state = { ...state, profile };
    }
    const projectId =
      stored.coordinatorOf ?? projectOf(state, stored).project?.id;
    if (
      projectId !== undefined &&
      (draft.projectInstructions !== undefined || draft.lead !== undefined)
    )
      state = {
        ...state,
        projects: state.projects.map((item) => {
          if (item.id !== projectId) return item;
          const next = { ...item };
          if (draft.projectInstructions !== undefined)
            next.instructions = draft.projectInstructions;
          if (draft.lead !== undefined) {
            if (draft.lead.trim() === "") delete next.lead;
            else next.lead = draft.lead.trim();
          }
          return next;
        }),
      };
    if (draft.tools !== undefined)
      stored = { ...stored, tools: { ...stored.tools, ...draft.tools } };
    // operating.md stands in for her profile while the parts are worked out; nothing awaits in between.
    const worked = withOperating(
      request.target === "coordinator" ? draft.operating : undefined,
      () => ({
        layers: instructionLayers(
          { ...state, delegationOrder: this.#delegationOrder() },
          stored,
          this.#folderNote(state, stored),
          undefined,
          this.#briefing(state, stored),
        ),
        groups: this.#toolGroups(state, stored),
        profile: profileOf(state, stored),
      }),
    );
    const offered = new Set(
      worked.groups.flatMap((group) =>
        group.tools
          .filter((tool) => tool.enabled && tool.unavailable === undefined)
          .map((tool) => tool.name),
      ),
    );
    const folder = this.#folderOf(state, stored);
    const agent = this.#agentFor(state, stored);
    const window = this.#models.getModel(
      agent.model.provider,
      agent.model.modelId,
    )?.contextWindow;
    const found =
      stored.id === 0 ? undefined : await this.conversationSkills(stored.id);
    const segment = (
      level: string,
      text: string | undefined,
      source: string,
      extra: { label?: string; path?: string } = {},
    ): PromptSegment[] =>
      text === undefined || text.trim() === ""
        ? []
        : [
            {
              level,
              label: extra.label ?? promptLabel(level),
              source,
              ...(extra.path === undefined ? {} : { path: extra.path }),
              text: text.trim(),
              tokens: tokens(text.trim().length),
            },
          ];
    // The sections Durable sends before the instructions, in the order the extensions add them.
    const listed = worked.profile?.agents ?? "none";
    const agents =
      offered.has(AGENT_TOOL) && listed !== "none"
        ? agentsList(
            switchedOn(
              resolveAgents(
                (await this.#agents.scan(folder)).agents,
                this.#agentLevels(state, stored),
              ),
            ).filter((def) => listed === "all" || listed.includes(def.name)),
          )
        : undefined;
    const sections = [
      ...segment(
        "folder_files",
        folderFilesSection(found?.folderFiles ?? []),
        "The folder's AGENTS.md and CLAUDE.md",
      ),
      ...segment(
        "skills",
        offered.has(READ_TOOL) && found !== undefined
          ? skillsList(found.skills, window).text
          : undefined,
        "The skills folders",
      ),
      ...segment("agents", agents, "The agents folders"),
      ...segment(
        "tools_off",
        this.#tools.switchedOffNote(offered),
        "The tool switches",
      ),
    ];
    const root =
      this.#workstationFolder === undefined ? undefined : this.#root();
    const sourceOf = (
      layer: InstructionLayer,
    ): { source: string; path?: string; label?: string } => {
      switch (layer.level) {
        case "workstation":
          return { source: "code" };
        case "personal":
          return { source: "Personalization" };
        case "everyone":
          return { source: "Preferences, Instructions" };
        case "coordinator":
          return root === undefined
            ? { source: "Her page" }
            : {
                source: coordinatorFile(root, "persona"),
                path: coordinatorFile(root, "persona"),
              };
        case "profile": {
          if (layer.name === "lead" && root !== undefined) {
            const project = state.projects.find(
              (item) => item.id === projectId,
            );
            const path =
              project === undefined ? undefined : leadFile(root, project.name);
            return {
              source: path ?? "lead.md",
              ...(path === undefined ? {} : { path }),
              label: "Lead (lead.md)",
            };
          }
          if (layer.name === "role") return { source: "code", label: "Role" };
          const operating =
            root !== undefined &&
            worked.profile === PROFILES.athena &&
            this.#state.profile.operating !== undefined
              ? coordinatorFile(root, "operating")
              : undefined;
          const builtin =
            layer.name !== undefined && layer.name in PROFILES
              ? profileFile(layer.name as keyof typeof PROFILES)
              : undefined;
          return {
            source: operating ?? builtin ?? "code",
            ...(operating === undefined ? {} : { path: operating }),
            label: `Profile: ${layer.name ?? ""}`,
          };
        }
        case "place":
          return { source: "code" };
        case "project":
          return {
            source: "Project settings",
            label: `Project: ${layer.name ?? ""}`,
          };
        case "section":
          return {
            source: "Section settings",
            label: `Section: ${layer.name ?? ""}`,
          };
        case "conversation":
          return { source: "The conversation's instructions" };
        case "state":
          return { source: "live" };
        default:
          return { source: "code" };
      }
    };
    const layers = worked.layers.flatMap((layer) => {
      const where = sourceOf(layer);
      return segment(layer.level, layer.text, where.source, {
        ...(where.label === undefined ? {} : { label: where.label }),
        ...(where.path === undefined ? {} : { path: where.path }),
      });
    });
    const secrets = segment(
      "secrets",
      this.#secretsNote(projectId),
      "Preferences, Secrets",
    );
    const segments = [...sections, ...layers, ...secrets];
    return {
      segments,
      tools: worked.groups.flatMap((group) =>
        group.tools.map((tool) => ({
          name: tool.name,
          label: tool.label,
          group: group.name,
          enabled: tool.enabled && tool.unavailable === undefined,
          source: tool.source,
          ...(tool.unavailable === undefined
            ? {}
            : { unavailable: tool.unavailable }),
        })),
      ),
      message: envelope(OWNER_MESSAGE, "Where are we on the release?"),
      tokens: segments.reduce((sum, item) => sum + item.tokens, 0),
    };
  }

  /** What a conversation runs with: its tools, its folder, how full its context is, and its instructions. */
  async setup(id: number): Promise<ConversationSetup> {
    const state = this.#state;
    const stored = this.#stored(state, id);
    const folder = this.#folderOf(state, stored);
    const agent = this.#agentFor(state, stored);
    const limit = this.#models.getModel(
      agent.model.provider,
      agent.model.modelId,
    )?.contextWindow;
    const scan = await (await this.#channel(id)).contextScan();
    const used = scan.used;
    const found = await this.conversationSkills(id);
    const listing = skillsList(found?.skills ?? [], limit);
    const skillsShown = agent.tools.some((tool) => tool.name === READ_TOOL);
    const skillTokens = skillsShown ? tokens(listing.text?.length ?? 0) : 0;
    const folderTokens = tokens(
      folderFilesSection(found?.folderFiles ?? [])?.length ?? 0,
    );
    const instructionTokens = tokens(this.#instructions(state, stored).length);
    // The prompt it was last sent, or, before its first answer, the parts it will get.
    const systemTotal = scan.systemChars
      ? tokens(scan.systemChars)
      : instructionTokens + skillTokens + folderTokens;
    const system = Math.max(
      0,
      systemTotal - instructionTokens - skillTokens - folderTokens,
    );
    const tools = tokens(
      agent.tools.reduce(
        (sum, tool) =>
          sum +
          tool.name.length +
          (tool.description?.length ?? 0) +
          JSON.stringify(tool.parameters ?? {}).length,
        0,
      ),
    );
    const messages =
      used === undefined
        ? tokens(scan.messageChars)
        : Math.max(0, used - systemTotal - tools);
    return {
      groups: this.#toolGroups(state, stored),
      ...(folder === undefined ? {} : { folder }),
      context: {
        ...(used === undefined ? {} : { used }),
        ...(limit === undefined || limit <= 0 ? {} : { limit }),
        parts: {
          system,
          tools,
          messages,
          skills: skillTokens,
          instructions: instructionTokens,
          folderFiles: folderTokens,
        },
      },
      skills: (found?.skills ?? []).map(({ dir: _dir, ...skill }) =>
        listing.dropped.includes(skill.name)
          ? { ...skill, dropped: true }
          : skill,
      ),
      agents: resolveAgents(
        (await this.#agents.scan(folder)).agents.filter(
          (agent) => agent.status === "ok",
        ),
        this.#agentLevels(state, stored),
      ),
      folderFiles: found?.folderFiles ?? [],
      instructions: this.#instructions(state, stored),
      layers: instructionLayers(
        { ...state, delegationOrder: this.#delegationOrder() },
        stored,
        this.#folderNote(state, stored),
        undefined,
        this.#briefing(state, stored),
      ),
    };
  }

  /** Changes the owner's personalization, every conversation's base: a field given replaces it, empty text removes it. */
  updatePersonalization(
    patch: UpdatePersonalization,
  ): Promise<Personalization> {
    return this.#change(async (state) => {
      const next: Personalization = { ...state.personalization };
      if (patch.style !== undefined) {
        if (patch.style === "default") delete next.style;
        else next.style = patch.style;
      }
      if (patch.traits !== undefined) {
        const traits = { ...next.traits, ...patch.traits };
        for (const key of Object.keys(traits) as (keyof typeof traits)[])
          if (traits[key] === "default") delete traits[key];
        if (Object.keys(traits).length === 0) delete next.traits;
        else next.traits = traits;
      }
      for (const key of ["nickname", "occupation", "about"] as const) {
        const value = patch[key];
        if (value === undefined) continue;
        if (value.trim() === "") delete next[key];
        else next[key] = value;
      }
      return {
        state: {
          ...state,
          personalization: Object.keys(next).length === 0 ? undefined : next,
        },
        result: next,
      };
    });
  }

  /** Sets the owner's instructions for every conversation; empty removes them. */
  setInstructions(text: string): Promise<void> {
    return this.#change(async (state) => ({
      state: {
        ...state,
        instructions: text.trim() === "" ? undefined : text,
      },
      result: undefined,
    }));
  }

  /** Brings a conversation's stored agent in line with the workspace before it answers. */
  async #prepare(conversation: Conversation): Promise<void> {
    // The notes are a file the owner may have edited since the last answer: the project's, or Athena's own. So are
    // her persona and operating files, and a Lead's lead.md.
    if (conversation.id === this.coordinatorId) await this.#syncCoordinator();
    const leadOf = this.#stored(this.#state, conversation.id)?.coordinatorOf;
    if (leadOf !== undefined) await this.#readLead(leadOf);
    await this.#readNotes(
      conversation.id === this.coordinatorId
        ? "global"
        : projectOf(this.#state, this.#stored(this.#state, conversation.id))
            .project?.id,
    );
    const stored = this.#stored(this.#state, conversation.id);
    const want = await this.#withActiveAgent(
      stored,
      this.#agentFor(this.#state, stored),
    );
    const have = await conversation.agent(context);
    const same =
      have.model?.provider === want.model.provider &&
      have.model?.modelId === want.model.modelId &&
      have.thinkingLevel === want.thinkingLevel &&
      (have.cwd ?? null) === want.cwd &&
      (have.instructions ?? null) === want.instructions &&
      (have.maxTurns ?? null) === want.maxTurns &&
      JSON.stringify(have.compaction ?? null) ===
        JSON.stringify(want.compaction ?? null) &&
      sameNames(have.tools, want.tools);
    if (!same) await conversation.configure(want, context);
  }

  // ---- One conversation

  /** The conversation to stream: the coordinator when none is named, else the one named if it exists. */
  resolve(id: number | undefined): number | undefined {
    if (id === undefined) return this.coordinatorId;
    return this.#state.conversations.some((item) => item.id === id)
      ? id
      : undefined;
  }

  async #channel(id: number): Promise<Channel> {
    this.#stored(this.#state, id);
    let channel = this.#channels.get(id);
    if (channel === undefined) {
      channel = (async () => {
        const conversation = await this.#harness.conversation(
          id as ConversationId,
          context,
        );
        if (conversation === undefined)
          throw new WorkspaceError(404, "No such conversation.");
        const opened = new Channel(conversation, this.#log, (waiting) => {
          void this.#syncQuestions(id, waiting).catch((error: unknown) =>
            this.#log.warn("could not update the questions", { error }),
          );
        });
        await opened.open();
        return opened;
      })();
      this.#channels.set(id, channel);
      channel.catch(() => this.#channels.delete(id));
    }
    return channel;
  }

  /**
   * Streams one conversation to `send`: a snapshot, then every change. `gone` is called if it is deleted meanwhile.
   * Returns the unsubscribe function.
   */
  async subscribe(
    id: number,
    send: Client,
    gone: () => void = () => {},
  ): Promise<() => void> {
    const channel = await this.#channel(id);
    clearTimeout(channel.idleTimer);
    const unsubscribe = await channel.subscribe(send);
    const ungone = channel.onGone(gone);
    return () => {
      unsubscribe();
      ungone();
      this.#releaseChannel(id, channel);
    };
  }

  /** Closes a channel nobody streams after a while, unless it waits on a question, which the index follows. */
  #releaseChannel(id: number, channel: Channel): void {
    if (channel.clientCount > 0 || channel.waitingCount > 0) return;
    clearTimeout(channel.idleTimer);
    channel.idleTimer = setTimeout(() => {
      if (
        channel.clientCount > 0 ||
        channel.waitingCount > 0 ||
        this.#channels.get(id) === undefined
      )
        return;
      this.#channels.delete(id);
      void channel.close();
    }, IDLE_CHANNEL_MS);
    channel.idleTimer.unref?.();
  }

  async page(
    id: number,
    before: number | undefined,
    limit: number,
  ): Promise<Page> {
    return (await this.#channel(id)).page(before, limit);
  }

  async item(id: number, itemId: number): Promise<Item | undefined> {
    return (await this.#channel(id)).item(itemId);
  }

  /** An image sent in a message, as stored after fitting. */
  async image(
    id: number,
    itemId: number,
    n: number,
  ): Promise<{ mimeType: string; bytes: Buffer } | undefined> {
    return (await this.#channel(id)).image(itemId, n);
  }

  // ---- Subagents: child conversations owned by a tool call, read-only and never in the conversation list

  /** The child conversations `id`'s tool calls own, newest first. */
  async agents(id: number): Promise<SubagentList> {
    this.#stored(this.#state, id);
    const records = await this.#harness.commit(
      async (tx) =>
        (
          await tx.scanConversations(
            { ownerConversationId: id as ConversationId, order: "descending" },
            100,
          )
        ).items,
      context,
    );
    const live = new Map(this.#tasks.map((task) => [task.id, task]));
    const agents: SubagentInfo[] = [];
    for (const record of records) {
      if (record.owner === undefined) continue;
      const handle = await this.#harness.conversation(record.id, context);
      const first = (
        await handle?.entries({ order: "ascending" }, 1, undefined, context)
      )?.items[0];
      const content = first?.model?.[0]?.content;
      const text = Array.isArray(content)
        ? content
            .map((block) => (block.type === "text" ? block.text : ""))
            .join("")
        : typeof content === "string"
          ? content
          : "";
      const task = live.get(record.owner.taskId);
      // A background agent's anchor lives until it is stopped, so the agent can be messaged again: it runs only while
      // one of its messages waits for an answer, and dates from the oldest of those.
      const messages =
        task?.kind === ANCHOR_TASK
          ? this.#tasks.filter(
              (item) => item.owner === task.id && item.kind === MESSAGE_TASK,
            )
          : [];
      const running =
        task !== undefined &&
        (task.kind !== ANCHOR_TASK || messages.length > 0);
      const busySince =
        messages.length === 0
          ? undefined
          : Math.min(...messages.map((item) => item.since ?? Date.now()));
      // A worker is filed in the workspace with its start; any other child is dated only while it runs.
      const started =
        busySince ??
        this.#state.conversations.find((item) => item.id === record.id)
          ?.createdAt ??
        task?.since;
      agents.push({
        id: record.id,
        taskId: record.owner.taskId,
        task: text.slice(0, 300),
        running,
        background: task?.background ?? false,
        ...(started === undefined ? {} : { startedAt: started }),
      });
    }
    return { agents };
  }

  /** A page of a child conversation's transcript. Only conversations a task owns are served here. */
  async agentPage(
    id: number,
    before: number | undefined,
    limit: number,
  ): Promise<Page> {
    return (await this.#childChannel(id)).page(before, limit);
  }

  async #childChannel(id: number): Promise<Channel> {
    const record = await this.#harness.commit(
      (tx) => tx.conversation(id as ConversationId),
      context,
    );
    if (record?.owner === undefined)
      throw new WorkspaceError(404, "No such subagent.");
    const open = this.#channels.get(id);
    if (open !== undefined) return open;
    const channel = (async () => {
      const conversation = await this.#harness.conversation(
        id as ConversationId,
        context,
      );
      if (conversation === undefined)
        throw new WorkspaceError(404, "No such subagent.");
      const opened = new Channel(conversation, this.#log);
      await opened.open();
      return opened;
    })();
    this.#channels.set(id, channel);
    channel.catch(() => this.#channels.delete(id));
    return channel;
  }

  /**
   * Who an agent speaking from conversation `id` is, for the messages it sends: the global coordinator by its name, a
   * project's coordinator, or a conversation by its title.
   */
  #senderOf(id: number): Provenance["source"] {
    const name =
      id === this.coordinatorId
        ? this.#state.profile.name
        : this.#state.conversations.find((item) => item.id === id)?.title;
    return {
      kind: "agent",
      conversationId: id,
      ...(name === undefined || name === "" ? {} : { name }),
    };
  }

  /**
   * Sends a message from `from` (the owner, an agent, a schedule): every caller says who is speaking, and the model
   * gets the text in that envelope. The first message titles a conversation that has no title yet.
   */
  async send(
    id: number,
    message: SendMessage,
    from: Provenance,
  ): Promise<SendResult> {
    if (this.#draining)
      throw new WorkspaceError(
        503,
        "Workstation is restarting: send this again in a minute.",
      );
    const channel = await this.#channel(id);
    // `#name text` becomes that agent (Be) or hands the text to it as a child (Ask); the model never sees the `#name`.
    const hash = await this.#hashCommand(id, message);
    const expanded = await this.#expandSkill(id, hash.text);
    const plain = expanded?.text ?? (hash.changed ? hash.text : undefined);
    const modelText =
      hash.ask === undefined ? plain : askMessage(hash.ask, plain ?? hash.text);
    // A skill that names tool groups it needs switches them on for this conversation.
    const wanted = this.#tools.groups
      .filter((group) => expanded?.enable?.includes(group.id))
      .flatMap((group) => group.tools.map((tool) => tool.name));
    if (wanted.length > 0)
      await this.setConversationTools(id, {
        tools: Object.fromEntries(wanted.map((name) => [name, true])),
      });
    await this.#prepare(channel.conversation);
    // The owner's message to a coordinator first goes past the routing model, when one is set.
    const note =
      from.trust === "owner" ? await this.#route(id, message.text) : undefined;
    const result = await channel.send(
      message,
      from,
      this.#images,
      modelText,
      note,
    );
    // The owner wrote in the chat while a question waited: in a conversation of its own, that is their reply. The
    // question steps aside, the agent's turn ends, and it reads the message next. A coordinated question (a project
    // coordinator's, or one a worker waits on) and a saved one stay waiting: only an answer to them settles them.
    if (from.trust === "owner") {
      const stored = this.#state.conversations.find((item) => item.id === id);
      const coordinated =
        stored?.coordinatorOf !== undefined || stored?.workerOf !== undefined;
      for (const ask of channel.waitingAsks()) {
        const key = questionKey({ conversationId: id, callId: ask.callId });
        const record = (this.#state.questions ?? []).find(
          (item) => item.key === key,
        );
        if (
          coordinated ||
          record?.worker !== undefined ||
          record?.savedAt !== undefined ||
          this.#answering.has(key)
        )
          continue;
        this.#questionAnswers.set(key, {
          outcome: "discuss",
          at: Date.now(),
        });
        await this.#harness.signal(
          ask.taskId,
          AskSignal,
          "answer",
          { outcome: "discuss" },
          context,
        );
      }
    }
    const named = await this.#change(async (state) => {
      const stored = state.conversations.find((item) => item.id === id);
      if (stored === undefined) return { state, result: undefined };
      // The title is what was asked, not the `#name` that chose who answers.
      const asked = hash.changed ? hash.text : message.text;
      const title = stored.titled
        ? undefined
        : titleFrom(asked === "" ? "Image" : asked);
      // Another agent handing it work makes it that agent's worker, shown in its tray.
      const by =
        from.wake === "delegation" && from.source.kind === "agent"
          ? from.source.conversationId
          : undefined;
      // New work brings an archived conversation back, and answers what a worker asked.
      const {
        archived: _archived,
        archivedAt: _archivedAt,
        asking: _asking,
        ...current
      } = stored;
      const next: StoredConversation = {
        ...current,
        updatedAt: Date.now(),
        ...(title === undefined ? {} : { title, titled: true }),
        ...(by === undefined || by === id ? {} : { delegatedBy: by }),
      };
      return {
        state: {
          ...state,
          conversations: state.conversations.map((item) =>
            item.id === id ? next : item,
          ),
        },
        result: title,
      };
    });
    if (named !== undefined)
      void this.#nameWithModel(
        id,
        hash.changed ? hash.text : message.text,
        named,
      );
    return result;
  }

  /**
   * Asks the routing model where the owner's message to a coordinator should go, keeps the decision, and returns the
   * note the coordinator gets after the message. Undefined for any other conversation, with no routing model, or when
   * the model fails or takes longer than a few seconds: then the coordinator decides alone.
   */
  async #route(id: number, text: string): Promise<string | undefined> {
    const ref = this.#routingModel().trim();
    const slash = ref.indexOf("/");
    if (slash <= 0 || text.trim() === "") return undefined;
    const stored = this.#state.conversations.find((item) => item.id === id);
    const coordinator =
      id === this.coordinatorId || stored?.coordinatorOf !== undefined;
    if (stored === undefined || !coordinator) return undefined;
    const model = this.#models.getModelOfType(
      "classifier",
      ref.slice(0, slash),
      ref.slice(slash + 1),
    );
    if (model === undefined) {
      this.#log.warn(`no routing model ${ref}; coordinators decide alone`);
      return undefined;
    }
    try {
      const scan = await this.#agents.scan(folderFor(this.#state, stored));
      const agents = switchedOn(
        resolveAgents(scan.agents, this.#agentLevels(this.#state, stored)),
      ).filter((agent) => agent.role !== "coordinator");
      const result = await this.#models.classify(
        model,
        {
          state: { message: text.slice(0, 4000) },
          questions: { route: routingQuestion(agents) },
        },
        { signal: AbortSignal.timeout(8000) },
      );
      const decision = decisionFrom(result, id, Date.now());
      if (decision === undefined) {
        this.#log.warn("the routing model did not answer", {
          error: result.errorMessage,
        });
        return undefined;
      }
      await this.#routingLog?.add(decision).catch(() => {});
      return routingNote(decision);
    } catch (error) {
      this.#log.warn("the routing model failed", { error: String(error) });
      return undefined;
    }
  }

  /** The routing model's decisions kept so far, oldest first. */
  routingDecisions() {
    return this.#routingLog?.list() ?? Promise.resolve([]);
  }

  /**
   * Asks the title model, when one is set, for a better title than the first message's start. It runs after the
   * message is sent and never holds it up; the title changes only if nobody renamed the conversation meanwhile.
   */
  async #nameWithModel(id: number, text: string, first: string): Promise<void> {
    const ref = this.#titleModel().trim();
    const slash = ref.indexOf("/");
    if (slash <= 0) return;
    const model = this.#models.getModel(
      ref.slice(0, slash),
      ref.slice(slash + 1),
    );
    if (model === undefined) {
      this.#log.warn(`no title model ${ref}; titles use the first message`);
      return;
    }
    try {
      const answer = await this.#models.completeSimple(
        model,
        {
          systemPrompt: prompts.text("title.prompt"),
          messages: [
            {
              role: "user",
              content: text.slice(0, TITLE_INPUT_CHARS),
              timestamp: Date.now(),
            },
          ],
        },
        { maxTokens: 40, signal: AbortSignal.timeout(30_000) },
      );
      const said = answer.content
        .map((part) => (part.type === "text" ? part.text : ""))
        .join("")
        .split("\n")
        .find((line) => line.trim() !== "");
      const title =
        said === undefined
          ? undefined
          : titleFrom(said.replace(/^["'“”‘’*#\s]+|["'“”‘’*.\s]+$/g, ""));
      if (
        answer.stopReason === "error" ||
        title === undefined ||
        title === ""
      ) {
        this.#log.warn(`the title model gave no title`, {
          error: answer.errorMessage,
        });
        return;
      }
      this.#log.debug("conversation titled", {
        id,
        tokensIn: answer.usage.input,
        tokensOut: answer.usage.output,
      });
      await this.#change(async (state) => {
        const stored = state.conversations.find((item) => item.id === id);
        if (stored?.title !== first) return { state, result: undefined };
        return {
          state: {
            ...state,
            conversations: state.conversations.map((item) =>
              item.id === id ? { ...item, title } : item,
            ),
          },
          result: undefined,
        };
      });
    } catch (error) {
      this.#log.warn("the title model failed", { error });
    }
  }

  async stop(id: number): Promise<void> {
    await (await this.#channel(id)).stop();
  }

  // ---- More of Durable's controls: withdraw, continue, compact, reset, fork and edit, usage (durable-coverage.md)

  /** Delivers the owner's reply to a question the agent is waiting on; the call wakes and the answer goes on. */
  async answer(id: number, request: AnswerAsk): Promise<void> {
    const key = questionKey({ conversationId: id, callId: request.callId });
    const record = (this.#state.questions ?? []).find(
      (item) => item.key === key,
    );
    // A card left open elsewhere cannot answer again: the record says the question is settled.
    if (record?.resolution !== undefined)
      throw new WorkspaceError(
        409,
        record.resolution.outcome === "answered" ||
          record.resolution.outcome === "declined"
          ? "That question was already answered."
          : "That question is no longer waiting.",
      );
    if (this.#answering.has(key))
      throw new WorkspaceError(409, "That question is being answered now.");
    this.#answering.add(key);
    try {
      if (record?.detached === true) {
        await this.#answerHeld(record, request);
        return;
      }
      const channel = await this.#channel(id);
      const waiting = channel.waitingAsk(request.callId);
      if (waiting === undefined)
        throw new WorkspaceError(
          404,
          "No question is waiting for that answer.",
        );
      const problem = checkAnswer(waiting.question, request.answer);
      if (problem !== undefined) throw new WorkspaceError(400, problem);
      const { outcome, value, note } = request.answer;
      const resolution: NonNullable<QuestionInfo["resolution"]> = {
        outcome,
        label: answerSummary(waiting.question, request.answer).slice(0, 200),
        at: Date.now(),
      };
      this.#questionAnswers.set(key, resolution);
      const result = await this.#harness.signal(
        waiting.taskId,
        AskSignal,
        "answer",
        {
          outcome,
          ...(value === undefined ? {} : { value }),
          ...(note === undefined || note.trim() === "" ? {} : { note }),
        },
        context,
      );
      if (result !== "delivered") {
        this.#questionAnswers.delete(key);
        if (result === "duplicate" || result === "closed")
          throw new WorkspaceError(
            409,
            "That question was already answered or stopped.",
          );
        throw new WorkspaceError(400, `The answer was not taken (${result}).`);
      }
      this.#log.info(
        `answered question ${request.callId} in conversation ${id}: ${outcome}`,
      );
      await this.#resolveQuestion(key, resolution);
    } finally {
      this.#answering.delete(key);
    }
  }

  /** Takes a queued message back before it is placed. False when it was placed or settled meanwhile. */
  async withdraw(id: number, submissionId: number): Promise<boolean> {
    this.#stored(this.#state, id);
    const result = await this.#harness.abortSubmission(
      submissionId as Parameters<Harness["abortSubmission"]>[0],
      context,
      id as ConversationId,
    );
    if (result === "not_found")
      throw new WorkspaceError(404, "No such queued message.");
    return result === "aborted";
  }

  /** Answers again from the context as it is, after a run that ended without an answer. */
  async continue(id: number): Promise<void> {
    const channel = await this.#channel(id);
    await this.#prepare(channel.conversation);
    try {
      await channel.conversation.submit({ type: "continue" }, context);
    } catch (error) {
      if (error instanceof ConversationBusy)
        throw new WorkspaceError(
          409,
          "The agent is still working. Wait for it, or stop it first.",
        );
      throw error;
    }
  }

  /**
   * Summarizes older messages now, and resolves once the summary is written: true if it was, false if there was too
   * little to summarize. The conversation keeps working meanwhile; the summary is placed at its next boundary.
   */
  async compact(id: number, request: CompactRequest): Promise<boolean> {
    const channel = await this.#channel(id);
    await this.#prepare(channel.conversation);
    // The owner's words, else the machine's summary instructions (Preferences › Advanced › Instructions).
    const instructions =
      request.instructions?.trim() ||
      prompts.text("compaction.instructions").trim();
    const task = await channel.conversation.compact(
      instructions === "" ? undefined : instructions,
      context,
    );
    const { outcome } = (await this.#harness.waitForTask(task, context)).state;
    if (outcome.status === "completed")
      return (
        outcome.result.entryId !== undefined ||
        outcome.result.submissionId !== undefined
      );
    if (outcome.status === "aborted")
      throw new WorkspaceError(409, "The summary was stopped.");
    throw new WorkspaceError(
      502,
      `The summary failed: ${outcome.status === "orphaned" ? outcome.reason : outcome.error.message}`,
    );
  }

  /** Starts a new context, from nothing or from a handoff note. Older messages stay in the transcript. */
  async reset(id: number, request: ResetRequest): Promise<void> {
    const channel = await this.#channel(id);
    const handoff =
      request.handoff?.trim() || prompts.text("reset.handoff").trim();
    await channel.conversation.reset(
      handoff === "" ? undefined : handoff,
      context,
    );
  }

  /**
   * A new conversation beside this one with its messages up to item `at`. With a message, it edits user message `at`:
   * the fork stops just before it, and the new text is sent there instead.
   */
  async fork(id: number, input: ForkConversation): Promise<ConversationInfo> {
    // Coordinators only delegate and can be cleared: nothing sensible could open a fork of one.
    if (
      id === this.coordinatorId ||
      this.#state.conversations.find((item) => item.id === id)
        ?.coordinatorOf !== undefined
    )
      throw new WorkspaceError(
        409,
        "A coordinator's messages cannot be edited or forked. Clear it to start over.",
      );
    const channel = await this.#channel(id);
    const source = channel.conversation;
    const found =
      input.at === undefined
        ? await source.entries({ order: "descending" }, 1, undefined, context)
        : await source.entries(
            {
              minEntryId: input.at as EntryId,
              maxEntryId: input.at as EntryId,
            },
            1,
            undefined,
            context,
          );
    const entry = found.items[0];
    if (entry === undefined && input.side === true && input.at === undefined)
      throw new WorkspaceError(
        409,
        "Nothing has been said here yet: start a new conversation instead.",
      );
    if (entry === undefined)
      throw new WorkspaceError(404, "No such message in this conversation.");
    let at: EntryId | undefined = entry.id;
    if (input.message !== undefined) {
      // Messages an agent, a schedule or Core sent are kept as they were; only the owner's own are edited.
      const from = (entry.data as UserEntryData | undefined)?.from;
      if (
        entry.kind !== USER_ENTRY ||
        (from !== undefined && from.trust !== "owner")
      )
        throw new WorkspaceError(400, "Only your own messages can be edited.");
      const earlier = await source.entries(
        { maxEntryId: (entry.id - 1) as EntryId, order: "descending" },
        1,
        undefined,
        context,
      );
      at = earlier.items[0]?.id;
    }
    const created = await this.#change(async (state) => {
      const parent = this.#stored(state, id);
      const conversation =
        at === undefined
          ? await this.#harness.createConversation(
              {
                ownership: { kind: "ownerless" },
                agent: this.#agentFor(state, parent),
              },
              context,
            )
          : await source.fork(
              at,
              { ownership: { kind: "ownerless" } },
              context,
            );
      const now = Date.now();
      const { sideOf: _sideOf, ...rest } = parent;
      const stored: StoredConversation = {
        ...rest,
        id: conversation.id,
        title:
          input.side === true
            ? `Side: ${parent.title}`
            : `${parent.title} (${input.message === undefined ? "fork" : "edit"})`,
        titled: true,
        createdAt: now,
        updatedAt: now,
        ...(input.side === true ? { sideOf: id } : {}),
      };
      this.#log.info(
        `forked conversation ${id} at entry ${at ?? "start"} into ${conversation.id}`,
      );
      const next = {
        ...state,
        conversations: [...state.conversations, stored],
      };
      return { state: next, result: this.#info(next, stored) };
    });
    if (input.message === undefined) return created;
    // Only the owner edits a message, from the transcript.
    await this.send(created.id, input.message, OWNER_MESSAGE);
    return this.#info(this.#state, this.#stored(this.#state, created.id));
  }

  /** Sets this conversation's own turn limit and compaction choice; `null` follows the defaults again. */
  setRun(id: number, overrides: RunOverrides): Promise<ConversationInfo> {
    return this.#change(async (state) => {
      const conversation = { ...this.#stored(state, id) };
      if (overrides.maxTurns === null) delete conversation.maxTurns;
      else if (overrides.maxTurns !== undefined)
        conversation.maxTurns = overrides.maxTurns;
      if (overrides.autoCompaction === null) delete conversation.autoCompaction;
      else if (overrides.autoCompaction !== undefined)
        conversation.autoCompaction = overrides.autoCompaction;
      if (overrides.compaction !== undefined) {
        const thresholds: Record<string, number | undefined> = {
          ...conversation.compaction,
        };
        for (const [key, value] of Object.entries(overrides.compaction)) {
          if (value === null || value === undefined) delete thresholds[key];
          else if (value !== undefined) thresholds[key] = value;
        }
        if (Object.keys(thresholds).length === 0)
          delete conversation.compaction;
        else conversation.compaction = thresholds;
      }
      const next = {
        ...state,
        conversations: state.conversations.map((item) =>
          item.id === id ? conversation : item,
        ),
      };
      return { state: next, result: this.#info(next, conversation) };
    });
  }

  /** Offers a studio's tools from the next turn, or replaces them. */
  addToolGroup(group: ToolGroupEntry): void {
    this.#tools.add(group);
  }

  removeToolGroup(id: string): void {
    this.#tools.remove(id);
  }

  /** The store's spend by project, and the conversations that spent most. */
  async usageBreakdown(): Promise<UsageBreakdown> {
    const state = this.#state;
    const outcomes = outcomeRollup(state.work ?? [], Date.now());
    const summary = await this.usage();
    const projects = new Map<
      string,
      { usage: Usage; conversations: number; name: string }
    >();
    const conversations: UsageBreakdown["conversations"] = [];
    const NONE = "";
    for (const stored of state.conversations) {
      const spent = toUsage(
        await this.#harness.snapshot(
          UsageDoc,
          stored.id as ConversationId,
          context,
        ),
      );
      if (spent === undefined) continue;
      const project = projectOf(state, stored).project;
      const key = project?.id ?? NONE;
      const row = projects.get(key) ?? {
        usage: ZERO_USAGE,
        conversations: 0,
        name: project?.name ?? "No project",
      };
      projects.set(key, {
        ...row,
        usage: addUsage(row.usage, spent.total),
        conversations: row.conversations + 1,
      });
      conversations.push({
        id: stored.id,
        title:
          stored.id === state.coordinator
            ? (state.profile?.name ?? stored.title)
            : stored.title,
        ...(project === undefined ? {} : { projectId: project.id }),
        usage: spent.total,
        models: spent.models,
      });
    }
    const rows: UsageBreakdown["projects"] = [...projects.entries()].map(
      ([id, row]) => ({
        ...(id === NONE ? {} : { projectId: id }),
        name: row.name,
        conversations: row.conversations,
        usage: row.usage,
      }),
    );
    // What the store spent beyond the conversations still here: deleted ones.
    const listed = rows.reduce(
      (sum, row) => addUsage(sum, row.usage),
      ZERO_USAGE,
    );
    const gone = subtractUsage(summary.total, listed);
    if (gone.totalTokens > 0 || gone.cost > 0)
      rows.push({
        name: "Deleted conversations",
        deleted: true,
        conversations: 0,
        usage: gone,
      });
    const weight = (usage: Usage) => usage.cost * 1e9 + usage.totalTokens;
    rows.sort((a, b) => weight(b.usage) - weight(a.usage));
    conversations.sort((a, b) => weight(b.usage) - weight(a.usage));
    return {
      summary,
      ...(outcomes.length === 0 ? {} : { outcomes }),
      projects: rows,
      conversations: conversations.slice(0, 25),
    };
  }

  /** What every conversation in the store has spent, deleted ones included. */
  async usage(): Promise<UsageSummary> {
    return (
      toUsage(await this.#harness.usage(context)) ?? {
        total: {
          input: 0,
          output: 0,
          cacheRead: 0,
          cacheWrite: 0,
          totalTokens: 0,
          cost: 0,
        },
        models: {},
        tools: {},
      }
    );
  }

  /**
   * Stops starting new turns and waits until every turn has ended or waits on the owner, at most `timeoutMs`. A turn
   * still running then is cut off by the close that follows and continues when Core starts again. Returns the
   * conversations that were still running.
   */
  async drain(timeoutMs: number): Promise<number[]> {
    this.#draining = true;
    const deadline = Date.now() + timeoutMs;
    const running = () =>
      [...this.#activity]
        .filter(([, activity]) => !activity.waiting)
        .map(([id]) => id);
    while (running().length > 0 && Date.now() < deadline)
      await new Promise((done) => setTimeout(done, 250));
    return running();
  }

  async close(): Promise<void> {
    clearInterval(this.#nightly);
    if (this.#mergeTimer !== undefined) clearInterval(this.#mergeTimer);
    await this.#mergeScan;
    this.#workspaceClients.clear();
    await this.#graph?.stop();
    for (const channel of this.#channels.values())
      await (await channel.catch(() => undefined))?.close();
    this.#channels.clear();
    await this.#queue;
    this.#search?.close();
    await this.#harness.close(context);
  }

  /**
   * Searches what was said in past conversations: every conversation, or one project's (its coordinator, workers and
   * other conversations). The index catches up on what is new first.
   */
  async searchConversations(
    query: string,
    options: { projectId?: string | undefined; limit?: number } = {},
  ): Promise<(SearchHit & { title: string; project?: string })[]> {
    const index = this.#search;
    if (index === undefined) return [];
    const state = this.#state;
    const inScope = state.conversations.filter(
      (item) =>
        options.projectId === undefined ||
        (item.coordinatorOf ?? projectOf(state, item).project?.id) ===
          options.projectId,
    );
    await index.update(inScope, async (id, after, limit) => {
      const channel = await this.#channel(id);
      try {
        return await channel.transcript(after, limit);
      } finally {
        this.#releaseChannel(id, channel);
      }
    });
    const byId = new Map(inScope.map((item) => [item.id, item]));
    return index
      .search(query, new Set(byId.keys()), options.limit ?? 10)
      .map((hit) => {
        const conversation = byId.get(hit.conversationId);
        const project =
          conversation === undefined
            ? undefined
            : (state.projects.find(
                (item) => item.id === conversation.coordinatorOf,
              ) ?? projectOf(state, conversation).project);
        return {
          ...hit,
          title: conversation?.title ?? `conversation ${hit.conversationId}`,
          ...(project === undefined ? {} : { project: project.name }),
        };
      });
  }
}

const ZERO_USAGE: Usage = {
  input: 0,
  output: 0,
  cacheRead: 0,
  cacheWrite: 0,
  totalTokens: 0,
  cost: 0,
};

function addUsage(a: Usage, b: Usage): Usage {
  return {
    input: a.input + b.input,
    output: a.output + b.output,
    cacheRead: a.cacheRead + b.cacheRead,
    cacheWrite: a.cacheWrite + b.cacheWrite,
    totalTokens: a.totalTokens + b.totalTokens,
    cost: a.cost + b.cost,
  };
}

/** `a` less `b`, never below zero. */
function subtractUsage(a: Usage, b: Usage): Usage {
  const less = (x: number, y: number) => Math.max(0, x - y);
  return {
    input: less(a.input, b.input),
    output: less(a.output, b.output),
    cacheRead: less(a.cacheRead, b.cacheRead),
    cacheWrite: less(a.cacheWrite, b.cacheWrite),
    totalTokens: less(a.totalTokens, b.totalTokens),
    cost: less(a.cost, b.cost),
  };
}

/** The workspace with the coordinator's new profile; her conversation's title follows her name. */
function withProfile(
  state: WorkspaceState,
  profile: CoordinatorProfile,
): WorkspaceState {
  return {
    ...state,
    profile,
    conversations: state.conversations.map((item) =>
      item.id === state.coordinator && item.title !== profile.name
        ? { ...item, title: profile.name }
        : item,
    ),
  };
}
