import { mkdir, stat } from "node:fs/promises";
import { createRequire } from "node:module";
import { basename, dirname, isAbsolute, relative, resolve } from "node:path";
// Durable's conversations, the workspace that files them into projects and sections, and the clients watching them.
//
// Durable replays nothing to a client that joins late: a watch gives the current view, then changes. So Core holds one
// watch per watched conversation and turns each change into protocol events for every open client, and a client that
// connects or reconnects first gets a snapshot (the latest page, the live state and the partial answer).
import {
  BACKGROUND_CONTEXT,
  type Context,
} from "@earendil-works/chord/context";
import {
  clampThinkingLevel,
  getSupportedThinkingLevels,
  type ImageContent,
  type Models,
  type ModelThinkingLevel,
  type TextContent,
} from "@earendil-works/pi-ai";
import { CodemodeSandbox } from "@earendil-works/pi-codemode";
import {
  type CompactionSettings,
  type Conversation,
  ConversationBusy,
  type ConversationId,
  type ConversationView,
  type Cursor,
  createRegistry,
  type EntryId,
  type EntryRecord,
  Harness,
  type InboxState,
  type LiveState,
  type Report,
  type TaskGraph,
  type TaskGraphWatch,
  type TaskId,
  type UsageState,
  type WatchHandle,
} from "@earendil-works/pi-durable";
import { NodeExecutionEnv } from "@earendil-works/pi-durable/env/node";
import { fitImage } from "@earendil-works/pi-durable/images/fit";
import { createNodePiImages } from "@earendil-works/pi-durable/images/pi-images/node";
import { openNodeSqliteStorage } from "@earendil-works/pi-durable/storage/sqlite/node";
import {
  type ImageProcessor,
  imageLimits,
} from "@earendil-works/pi-durable/tools";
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
  DelegationState,
  FinalPrompt,
  ForkConversation,
  ModelRef,
  OpenCoordinator,
  Project,
  ProjectPaths,
  PromptList,
  ResetRequest,
  RunOverrides,
  SaveAgentDef,
  Section,
  SetAgentRoots,
  SetAgents,
  SetDelegationOrder,
  SetPrompts,
  SetSkillRoots,
  SetSkills,
  SetToolDescriptions,
  SetToolRules,
  SetTools,
  SetWorkspaceFolders,
  SkillCatalog,
  SkillFile,
  SkillFileContent,
  SubagentInfo,
  SubagentList,
  TaskInfo,
  ToolCatalog as ToolCatalogInfo,
  ToolRule,
  ToolSourceFile,
  UpdateConversation,
  UpdateCoordinator,
  UpdateProject,
  UpdateSection,
  UsageSummary,
  Workspace,
  WorkspaceFolders,
} from "@workstation/protocol";
import {
  type Item,
  type Live,
  type LiveText,
  type Page,
  PROTOCOL_VERSION,
  type SendMessage,
  type SendResult,
  type ServerEvent,
} from "@workstation/protocol";
import {
  askMessage,
  beInstructions,
  type HashCommand,
  matchModel,
  parseHash,
} from "../agents/be.ts";
import type { AgentSources } from "../agents/scan.ts";
import { AgentService } from "../agents/service.ts";
import {
  type AgentLevels,
  resolveAgents,
  switchedOn,
} from "../agents/switches.ts";
import { narrowTools } from "../agents/tools.ts";
import { agentDefs, findAgent, workers } from "../agents/use.ts";
import { voiceText } from "../agents/voice.ts";
import { adapterFor, findProgram } from "../delegate/discover.ts";
import {
  clearExhausted,
  DEFAULT_ORDER,
  delegation,
  exhaustedInfo,
} from "../delegate/order.ts";
import { projectFilePath, readProjectFile } from "../files/project-files.ts";
import { listProjectPaths } from "../files/project-paths.ts";
import type { Logger } from "../logging/logger.ts";
import {
  hashText,
  type PromptId,
  promptInfos,
  prompts,
} from "../prompts/registry.ts";
import { createStubToolGroup } from "../providers/stub.ts";
import { folderFilesSection } from "../skills/folder-files.ts";
import { fileInSkill, type SkillScan } from "../skills/scan.ts";
import { SkillService } from "../skills/service.ts";
import {
  type ConversationSkills,
  expandSkillCommand,
  expandSkillMentions,
  LOAD_SKILL_TOOL,
  resolveSkills,
  type SkillLevels,
  skillsGroup,
  skillsList,
  skillText,
} from "../skills/skills.ts";
import { ADMIN_TOOLS, admin, isAdminTool } from "../tools/admin.ts";
import {
  ASK_TOOL,
  AskSignal,
  checkAnswer,
  parseQuestion,
} from "../tools/ask.ts";
import { projectFolders } from "../tools/browse.ts";
import {
  applySwitches,
  createToolCatalog,
  rulesOf,
  type ToolCatalog,
  type ToolLevels,
} from "../tools/catalog.ts";
import { readOrigin, toolOrigin } from "../tools/origins.ts";
import type { ExtraSettings } from "./harness-settings.ts";
import {
  liveText,
  toItem,
  toLive,
  toUsage,
  USER_ENTRY,
  type UserEntryData,
} from "./mapping.ts";
import { Reports } from "./reports.ts";
import {
  checkFolders,
  compactionFor,
  folderFor,
  fromStored,
  GENERAL,
  instructionLayers,
  instructionsFor,
  newId,
  PROJECT_COORDINATOR_TOOLS,
  projectOf,
  type StoredConversation,
  titleFrom,
  toStored,
  WORKSTATION,
  WorkspaceDoc,
  WorkspaceError,
  type WorkspaceState,
  workerInstructions,
} from "./workspace.ts";

const context: Context = BACKGROUND_CONTEXT;
const DURABLE_VERSION = (
  createRequire(import.meta.url)("@earendil-works/pi-durable/package.json") as {
    version: string;
  }
).version;

export const DEFAULT_PAGE_SIZE = 30;

/** The storage was written by a newer Pi Durable than this Core runs. Durable cannot read it, so Core stops. */
export class StorageTooNew extends Error {
  constructor(path: string, detail: string) {
    super(
      `${path} was written by a newer Pi Durable than this Core uses (${DURABLE_VERSION}), so Core cannot open it ` +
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
    reserveTokens: number;
    keepRecentTokens: number;
    backgroundTokens: number;
  };
  /** Whether the check-after-edits hook runs; default on. */
  checksAfterEdits?: boolean;
  /** Whether the owner's tool descriptions replace the tools' own; default on. */
  toolDescriptions?: boolean;
  /** Whether a final answer is sent back once for review before it stands; default off. */
  review?: boolean;
};

const DEFAULT_RUN: RunDefaults = {
  autoCompaction: true,
  maxTurns: 0,
  retries: 3,
};

export type ConversationOptions = {
  /** The run settings conversations follow by default; read at every use. */
  runDefaults?: () => RunDefaults;
  /** Which read-only agent folders are scanned (Advanced); read at every use. */
  agentSources?: () => AgentSources;
  /** Durable's stream, retry, queue and recovery settings beyond `runDefaults`; read at every use. */
  harness?: () => ExtraSettings;
  /** Send pi's attribution headers to providers; read once when Core starts. Default on, as in Durable. */
  attribution?: boolean;
  /** Code mode's limits per script, read once when Core starts. Default 256 MB and Durable's 5 minutes. */
  codemode?: { memoryLimitBytes?: number; timeoutMs?: number };
  /** The SQLite file Durable keeps everything in. */
  storagePath: string;
  /** Every provider and its auth; see providers.ts. */
  models: Models;
  /** The model a new conversation starts with. */
  defaultModel: ModelRef;
  /** Pause between the stub tool's output lines. */
  stubToolLineDelayMs: number;
  /** The model that names conversations, as provider/model; empty to name them after their first message. */
  titleModel?: () => string;
  log: Logger;
  /** Workstation's data folder, whose `skills` folder holds the owner's Workstation skills. */
  workstationHome?: string;
  /** The owner's home folder, where skills are looked for; the real one unless given (tests). */
  userHome?: string;
};

/** How much of the first message the title model reads: enough to know the subject, and cheap. */
const TITLE_INPUT_CHARS = 1500;

type Client = (event: ServerEvent) => void;
type WorkspaceClient = (workspace: Workspace) => void;

/** A rough token estimate: four characters a token. */
const tokens = (chars: number) => Math.ceil(chars / 4);

/** The owner's choices about skill folders, as the scanner takes them. */
const rootChoices = (state: WorkspaceState) => ({
  added: state.skillRoots ?? [],
  hidden: state.hiddenSkillRoots,
  custom: state.customSkillRoots,
  removed: state.removedSkillRoots,
});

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

/** How long a conversation nobody watches keeps its watch, in case someone comes back to it. */
const IDLE_CHANNEL_MS = 60_000;

/** One conversation's watch and the clients streaming it. */
class Channel {
  readonly #conversation: Conversation;
  readonly #log: Logger;
  readonly #clients = new Set<Client>();
  #watch: WatchHandle<ConversationView> | undefined;
  #lastEntryId = 0;
  #live: Live = { busy: false, tools: [], queued: [] };
  #liveJson = "";
  #text: { generation: string; text: string } | undefined;
  /** `ask_human` questions by call ID, read from the assistant entries that made them; the newest few. */
  readonly #questions = new Map<string, AskQuestion>();
  /** Tool tasks by call ID in the current round, for delivering answers. */
  #toolTasks = new Map<string, TaskId>();
  /** Clients told when the conversation is deleted. */
  readonly #gone = new Set<() => void>();
  idleTimer: ReturnType<typeof setTimeout> | undefined;

  constructor(conversation: Conversation, log: Logger) {
    this.#conversation = conversation;
    this.#log = log;
  }

  get id(): number {
    return this.#conversation.id;
  }

  get conversation(): Conversation {
    return this.#conversation;
  }

  /** Starts watching; call once, before `subscribe`. */
  async open(): Promise<void> {
    const watch = await this.#conversation.watch(context, {
      min: DEFAULT_PAGE_SIZE,
    });
    this.#watch = watch;
    const value = watch.value;
    this.#lastEntryId = value.entries.at(-1)?.id ?? value.before ?? 0;
    this.#noteQuestions(value.entries);
    this.#updateLive(value, false);
    watch.start(async (call) => {
      if (call.kind === "value") await this.#onView(call.value);
    });
    void watch.closed.then((end) => {
      if (end.kind !== "stopped")
        this.#log.warn(`conversation watch ended: ${end.kind}`);
    });
  }

  async #onView(view: ConversationView): Promise<void> {
    const newest = view.entries.at(-1)?.id ?? view.before ?? 0;
    if (newest > this.#lastEntryId) {
      // A window that starts past what was sent means commits were folded together: read the missed ones from storage.
      const fresh =
        view.before !== undefined && view.before > this.#lastEntryId
          ? await this.#entriesAfter(this.#lastEntryId, newest)
          : view.entries.filter((entry) => entry.id > this.#lastEntryId);
      this.#lastEntryId = newest;
      this.#noteQuestions(fresh);
      const items = fresh
        .map((entry) => toItem(entry))
        .filter((item) => item !== undefined);
      if (items.length > 0) this.#broadcast({ type: "items", items });
    }
    this.#updateLive(view, true);
  }

  #noteQuestions(entries: readonly EntryRecord[]): void {
    for (const entry of entries) {
      const message = entry.model?.[0];
      if (entry.kind !== "pi.assistant" || message?.role !== "assistant")
        continue;
      for (const block of message.content) {
        if (block.type !== "toolCall" || block.name !== ASK_TOOL) continue;
        const question = parseQuestion(block.arguments);
        if (typeof question === "string") continue;
        this.#questions.set(block.id, question);
        if (this.#questions.size > 20)
          this.#questions.delete(this.#questions.keys().next().value ?? "");
      }
    }
  }

  /** The question a parked `ask_human` call is waiting on, with its task. */
  waitingAsk(
    callId: string,
  ): { question: AskQuestion; taskId: TaskId } | undefined {
    const parked = this.#live.asks?.find((ask) => ask.callId === callId);
    const question = this.#questions.get(callId) ?? parked?.question;
    const taskId = this.#toolTasks.get(callId);
    return parked !== undefined &&
      question !== undefined &&
      taskId !== undefined
      ? { question, taskId }
      : undefined;
  }

  #updateLive(view: ConversationView, broadcast: boolean): void {
    const liveDoc = view.docs["pi.live"] as LiveState | undefined;
    // Model-issued calls and the calls a script made through code mode (`<parent>/<key>`) are both answerable.
    this.#toolTasks = new Map(
      [...(liveDoc?.tools ?? []), ...(liveDoc?.nestedTools ?? [])].flatMap(
        (tool) =>
          tool.taskId === undefined ? [] : [[tool.callId, tool.taskId]],
      ),
    );
    const live = toLive(
      liveDoc,
      view.docs["pi.inbox"] as InboxState | undefined,
      view.docs["pi.usage"] as UsageState | undefined,
    );
    const asks = live.tools.flatMap((tool) => {
      const question = this.#questions.get(tool.callId);
      return tool.name === ASK_TOOL &&
        tool.status === "sleeping" &&
        question !== undefined
        ? [{ callId: tool.callId, question }]
        : [];
    });
    // A script's `tools.ask_human(...)` has no assistant entry: its question is the call's own arguments.
    for (const nested of liveDoc?.nestedTools ?? []) {
      if (nested.name !== ASK_TOOL || nested.status !== "sleeping") continue;
      const question = parseQuestion(nested.arguments);
      if (typeof question !== "string")
        asks.push({ callId: nested.callId, question });
    }
    if (asks.length > 0) live.asks = asks;
    const json = JSON.stringify(live);
    if (json !== this.#liveJson) {
      this.#live = live;
      this.#liveJson = json;
      if (broadcast) this.#broadcast({ type: "live", live });
    }
    const next = liveText(liveDoc);
    const previous = this.#text;
    this.#text = next;
    if (!broadcast || next === undefined) return;
    if (
      previous?.generation === next.generation &&
      next.text.startsWith(previous.text)
    ) {
      if (next.text.length > previous.text.length) {
        const text = {
          generation: next.generation,
          offset: previous.text.length,
          text: next.text.slice(previous.text.length),
        };
        this.#broadcast({ type: "text", text });
      }
    } else if (
      next.text.length > 0 ||
      previous?.generation !== next.generation
    ) {
      this.#broadcast({
        type: "text",
        text: { generation: next.generation, offset: 0, text: next.text },
      });
    }
  }

  async #entriesAfter(after: number, through: number): Promise<EntryRecord[]> {
    const entries: EntryRecord[] = [];
    let cursor: Cursor | undefined;
    do {
      const page = await this.#conversation.entries(
        {
          minEntryId: (after + 1) as EntryId,
          maxEntryId: through as EntryId,
          order: "ascending",
        },
        200,
        cursor,
        context,
      );
      entries.push(...page.items);
      cursor = page.next;
    } while (cursor !== undefined);
    return entries;
  }

  #broadcast(event: ServerEvent): void {
    for (const client of this.#clients) client(event);
  }

  /** `notify` is called if the conversation is deleted while the client streams it. */
  onGone(notify: () => void): () => void {
    this.#gone.add(notify);
    return () => this.#gone.delete(notify);
  }

  /** The conversation was deleted: tell its clients, which then reconnect elsewhere. */
  gone(): void {
    for (const notify of [...this.#gone]) notify();
  }

  /**
   * Starts sending events to `send`: a snapshot first, then every change. Items committed while the snapshot is read
   * are sent after it; a client keys items by ID, so one it already has is harmless. Returns the unsubscribe function.
   */
  async subscribe(send: Client): Promise<() => void> {
    const early: ServerEvent[] = [];
    let ready = false;
    const client: Client = (event) => {
      if (ready) send(event);
      else if (event.type === "items") early.push(event);
    };
    this.#clients.add(client);
    try {
      const page = await this.page(undefined, DEFAULT_PAGE_SIZE);
      const text: LiveText | undefined =
        this.#text === undefined
          ? undefined
          : {
              generation: this.#text.generation,
              offset: 0,
              text: this.#text.text,
            };
      ready = true;
      send({
        type: "snapshot",
        protocol: PROTOCOL_VERSION,
        conversationId: this.#conversation.id,
        page,
        live: this.#live,
        ...(text === undefined ? {} : { text }),
      });
      for (const event of early) send(event);
    } catch (error) {
      this.#clients.delete(client);
      throw error;
    }
    return () => this.#clients.delete(client);
  }

  get clientCount(): number {
    return this.#clients.size;
  }

  /** Up to `limit` items older than entry `before` (the newest when absent), oldest first. */
  async page(before: number | undefined, limit: number): Promise<Page> {
    const newestFirst: Item[] = [];
    let lowest: number | undefined;
    let cursor: Cursor | undefined;
    let exhausted = false;
    if (before !== undefined && before <= 1) return { items: [] };
    scan: do {
      const page = await this.#conversation.entries(
        before === undefined
          ? { order: "descending" }
          : { maxEntryId: (before - 1) as EntryId, order: "descending" },
        limit,
        cursor,
        context,
      );
      for (const entry of page.items) {
        lowest = entry.id;
        const item = toItem(entry);
        if (item !== undefined) newestFirst.push(item);
        if (newestFirst.length >= limit) break scan;
      }
      cursor = page.next;
      exhausted = cursor === undefined;
    } while (cursor !== undefined);
    const items = newestFirst.reverse();
    if (exhausted || lowest === undefined || lowest <= 1) return { items };
    const older = await this.#conversation.entries(
      { maxEntryId: (lowest - 1) as EntryId, order: "descending" },
      1,
      undefined,
      context,
    );
    return older.items.length > 0 ? { items, before: lowest } : { items };
  }

  /**
   * What its context holds, read oldest first: the system prompt as the model sees it (its system messages' sections
   * replayed), the characters of everything else, and the token count of the newest answer that reports usage.
   */
  async contextScan(): Promise<{
    systemChars: number;
    messageChars: number;
    used: number | undefined;
    /** The system prompt's sections as last sent, in order, and the tools offered then. */
    sections: [string, string][];
    tools: string[];
  }> {
    const sections = new Map<string, string>();
    const tools = new Set<string>();
    let messageChars = 0;
    let used: number | undefined;
    let cursor: Cursor | undefined;
    let scanned = 0;
    do {
      const page = await this.#conversation.entries(
        { order: "ascending" },
        200,
        cursor,
        context,
      );
      for (const entry of page.items)
        for (const message of entry.model ?? []) {
          if (message.role === "system") {
            for (const [key, value] of Object.entries(message.sections ?? {}))
              if (value === null) sections.delete(key);
              else sections.set(key, value);
            for (const removed of message.toolsRemoved ?? [])
              tools.delete(removed.name);
            for (const added of message.toolsAdded ?? []) tools.add(added.name);
            continue;
          }
          messageChars += JSON.stringify(message.content).length;
          if (message.role === "assistant") {
            const usage = message.usage;
            const total =
              usage.totalTokens ||
              usage.input + usage.output + usage.cacheRead + usage.cacheWrite;
            if (total > 0) used = total;
          }
        }
      scanned += page.items.length;
      cursor = page.next;
    } while (cursor !== undefined && scanned < 5_000);
    let systemChars = 0;
    for (const value of sections.values()) systemChars += value.length;
    return {
      systemChars,
      messageChars,
      used,
      sections: [...sections.entries()],
      tools: [...tools],
    };
  }

  /** One item with its texts whole, for "show full output". */
  async item(id: number): Promise<Item | undefined> {
    const page = await this.#conversation.entries(
      { minEntryId: id as EntryId, maxEntryId: id as EntryId },
      1,
      undefined,
      context,
    );
    const entry = page.items[0];
    return entry === undefined ? undefined : toItem(entry, true);
  }

  /**
   * Sends a user message. The client ID is Durable's request ID, so a retried send finds the first one. Images are
   * fitted to the model's limits first, with notes for the model on what changed or was left out.
   */
  async send(
    message: SendMessage,
    images?: ImageProcessor,
    /** What the model gets instead of the text, such as a skill put in by `/skill:name`; the owner still sees the text. */
    modelText?: string,
  ): Promise<SendResult> {
    const data: UserEntryData = {
      text: message.text,
      clientId: message.clientId,
    };
    let content: string | (TextContent | ImageContent)[] =
      modelText ?? message.text;
    if ((message.images?.length ?? 0) > 0) {
      const blocks: ImageContent[] = [];
      const notes: string[] = [];
      for (const image of message.images ?? []) {
        const bytes = Buffer.from(image.data, "base64");
        if (images === undefined) {
          blocks.push({
            type: "image",
            data: image.data,
            mimeType: image.mimeType,
          });
          continue;
        }
        const fitted = await fitImage(
          bytes,
          image.mimeType,
          imageLimits(undefined),
          images,
        );
        if (fitted.kind === "fitted") {
          blocks.push(fitted.image);
          notes.push(...fitted.notes);
        } else notes.push(fitted.note);
      }
      const text = [
        modelText ?? message.text,
        ...notes.map((note) => `(${note})`),
      ]
        .filter((part) => part !== "")
        .join("\n\n");
      content = [
        ...(text === "" ? [] : [{ type: "text" as const, text }]),
        ...blocks,
      ];
    }
    const submission = await this.#conversation.submit(
      {
        type: "input",
        content,
        requestId: message.clientId,
        entry: { kind: USER_ENTRY, data },
        whenBusy: message.mode === "steer" ? "steer" : "followUp",
      },
      context,
    );
    const record = await submission.status(context);
    return { submissionId: submission.id, status: record.status };
  }

  /** Image `n` of user message `entryId`, or undefined. */
  async image(
    entryId: number,
    n: number,
  ): Promise<{ mimeType: string; bytes: Buffer } | undefined> {
    const page = await this.#conversation.entries(
      { minEntryId: entryId as EntryId, maxEntryId: entryId as EntryId },
      1,
      undefined,
      context,
    );
    const content = page.items[0]?.model?.[0]?.content;
    if (!Array.isArray(content)) return undefined;
    const image = content.filter(
      (block): block is ImageContent => block.type === "image",
    )[n];
    return image === undefined
      ? undefined
      : { mimeType: image.mimeType, bytes: Buffer.from(image.data, "base64") };
  }

  /** Stops the answer being written and withdraws queued messages; resolves once the conversation is idle. */
  async stop(): Promise<void> {
    await this.#conversation.abort(context);
  }

  async close(): Promise<void> {
    clearTimeout(this.idleTimer);
    this.#clients.clear();
    await this.#watch?.stop();
  }
}

/**
 * Durable's one store: the coordinator, every project's conversations, and the workspace document that files them.
 * Workspace changes run one at a time, so each reads what the last one wrote.
 */
function toTaskInfo(node: TaskGraph["tasks"][string]): TaskInfo {
  const { state } = node;
  return {
    id: Number(node.id),
    kind: node.kind,
    status: state.status,
    ...("phase" in state ? { phase: state.phase } : {}),
    conversationId: Number(node.conversationId),
    ...(node.owner === undefined ? {} : { owner: Number(node.owner) }),
    background: node.background,
    stopping: node.abortRequested,
    conversations: node.conversations.map(Number),
    ...(state.status === "sleeping" && state.until !== undefined
      ? { until: state.until }
      : {}),
    ...(state.status === "sleeping" && (state.signals?.length ?? 0) > 0
      ? { signals: (state.signals ?? []).map((signal) => signal.signal) }
      : {}),
  };
}

export class ConversationHost {
  readonly #harness: Harness;
  readonly #log: Logger;
  readonly #defaultModel: ModelRef;
  readonly #models: Models;
  readonly #titleModel: () => string;
  readonly #runDefaults: () => RunDefaults;
  readonly #tools: ToolCatalog;
  readonly #skills: SkillService;
  readonly #agents: AgentService;
  #state: WorkspaceState;
  readonly #channels = new Map<number, Promise<Channel>>();
  readonly #workspaceClients = new Set<WorkspaceClient>();
  #busy = new Set<number>();
  #reports = new Reports();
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

  private constructor(
    harness: Harness,
    state: WorkspaceState,
    options: ConversationOptions,
    tools: ToolCatalog,
  ) {
    this.#harness = harness;
    this.#tools = tools;
    this.#state = state;
    tools.descriptions = state.toolDescriptions ?? {};
    tools.rules = state.toolRules ?? {};
    prompts.overrides = state.prompts ?? {};
    this.#skills = new SkillService({
      ...(options.userHome === undefined ? {} : { userHome: options.userHome }),
      workstationHome:
        options.workstationHome ?? dirname(dirname(options.storagePath)),
    });
    this.#agents = new AgentService({
      ...(options.userHome === undefined ? {} : { userHome: options.userHome }),
      ...(options.agentSources === undefined
        ? {}
        : { sources: options.agentSources }),
      folders: () => ({
        custom: this.#state.customAgentRoots ?? [],
        hidden: this.#state.hiddenAgentRoots ?? [],
        removed: this.#state.removedAgentRoots ?? [],
      }),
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
      updateConversation: (id, patch) => this.updateConversation(id, patch),
      deleteConversation: (id) => this.deleteConversation(id),
      createProject: (input) => this.createProject(input),
      updateProject: (id, patch) => this.updateProject(id, patch),
      deleteProject: (id) => this.deleteProject(id),
      createSection: (projectId, input) => this.createSection(projectId, input),
      updateSection: (id, patch) => this.updateSection(id, patch),
      deleteSection: (id) => this.deleteSection(id),
      makeFolder: (path) => this.#makeWorkspaceFolder(path),
    };
    workers.register = (parentId, childId, task) =>
      this.#registerWorker(parentId, childId, task);
    delegation.order = () => this.#state.delegationOrder ?? DEFAULT_ORDER;
    agentDefs.worker = (id) => {
      const stored = this.#state.conversations.find((item) => item.id === id);
      if (stored?.coordinatorOf === undefined) return undefined;
      return {
        tools: this.#tools
          .enabled(
            {
              defaults: this.#state.tools,
              project: projectOf(this.#state, stored).project?.tools,
              // The switches set on the coordinator are for its workers: its own tools are fixed.
              conversation: stored.tools,
            },
            folderFor(this.#state, stored) !== undefined,
          )
          .filter((tool) => !isAdminTool(tool.name)),
        instructions: workerInstructions(this.#state, stored),
      };
    };
    projectFolders.lookup = (id) => {
      const stored = this.#state.conversations.find((item) => item.id === id);
      return stored === undefined
        ? []
        : (projectOf(this.#state, stored).project?.folders ?? []);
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
      [
        skillsGroup(async (id) => created?.conversationSkills(id) ?? undefined),
        createStubToolGroup({ lineDelayMs: options.stubToolLineDelayMs }),
      ],
      {
        images,
        codemode,
        // Read when a run ends, so a changed command applies from the next answer.
        checks: (id) =>
          run().checksAfterEdits === false ? undefined : created?.checkFor(id),
        review: (id) =>
          created?.reviewFor(id, run().review === true) ??
          run().review === true,
      },
    );
    tools.descriptionsOn = () => run().toolDescriptions !== false;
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
          ...(options.attribution === false
            ? { identity: { attribution: null } }
            : {}),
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
      await host.#watchBusy();
      // Continue whatever the last process left unfinished, such as an answer a crash cut off.
      harness.resume();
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
    };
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

  /** Busy conversations are the ones with live work: Durable's task graph says which. */
  async #watchBusy(): Promise<void> {
    const watch = await this.#harness.watchTaskGraph(context);
    this.#graph = watch;
    const update = (graph: TaskGraph) => {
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
      const tasksJson = JSON.stringify(tasks);
      const same =
        busy.size === this.#busy.size &&
        [...busy].every((id) => this.#busy.has(id));
      if (same && tasksJson === this.#tasksJson) return;
      this.#busy = busy;
      this.#tasks = tasks;
      this.#tasksJson = tasksJson;
      this.#publish();
    };
    update(watch.value);
    watch.start(async (call) => {
      if (call.kind === "value") update(call.value);
    });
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
        this.#tools.descriptions = state.toolDescriptions ?? {};
        this.#tools.rules = state.toolRules ?? {};
        prompts.overrides = state.prompts ?? {};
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
  createProject(input: CreateProject): Promise<Project> {
    return this.#change(async (state) => {
      const folders = await checkFolders(input.folders);
      const now = Date.now();
      const project: Project = {
        id: newId(),
        name: input.name,
        icon: input.icon ?? "folder",
        color: input.color ?? "default",
        folders,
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
      if (patch.checkCommand !== undefined) {
        if (patch.checkCommand.trim() === "") delete project.checkCommand;
        else project.checkCommand = patch.checkCommand.trim();
      }
      // The project's own run choices: `null` goes back to the machine's.
      for (const key of [
        "model",
        "thinkingLevel",
        "autoCompaction",
        "review",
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
   * sent as its first, and titles it.
   */
  async createConversation(
    input: CreateConversation,
  ): Promise<ConversationInfo> {
    const created = await this.#create(input);
    if (input.message === undefined) return created;
    await this.send(created.id, input.message);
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
      };
      const conversation = await this.#harness.createConversation(
        {
          ownership: { kind: "ownerless" },
          agent: this.#agentFor(state, draft),
        },
        context,
      );
      const stored = { ...draft, id: conversation.id };
      this.#log.info(`created conversation ${conversation.id}`);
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

  /** Files a coordinator's child as a worker conversation under it. Idempotent; other parents are ignored. */
  #registerWorker(
    parentId: number,
    childId: number,
    task: string,
  ): Promise<void> {
    return this.#change(async (state) => {
      const parent = state.conversations.find((item) => item.id === parentId);
      const isCoordinator =
        parent !== undefined &&
        (parent.id === this.coordinatorId ||
          parent.coordinatorOf !== undefined);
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
      this.#log.info(`worker ${childId} under ${parent.id}`);
      return {
        state: { ...state, conversations: [...state.conversations, worker] },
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

  /** Changes the coordinator's name, look or instructions; it uses them from its next answer. */
  updateCoordinator(patch: UpdateCoordinator): Promise<CoordinatorProfile> {
    return this.#change(async (state) => {
      const profile: CoordinatorProfile = { ...state.profile };
      if (patch.name !== undefined) profile.name = patch.name;
      if (patch.avatar !== undefined) profile.avatar = patch.avatar;
      if (patch.color !== undefined) profile.color = patch.color;
      if (patch.tone !== undefined) {
        if (patch.tone === "default") delete profile.tone;
        else profile.tone = patch.tone;
      }
      if (patch.instructions !== undefined) {
        if (patch.instructions.trim() === "") delete profile.instructions;
        else profile.instructions = patch.instructions;
      }
      return {
        state: {
          ...state,
          profile,
          // The coordinator's title follows its name.
          conversations: state.conversations.map((item) =>
            item.id === state.coordinator
              ? { ...item, title: profile.name }
              : item,
          ),
        },
        result: profile,
      };
    });
  }

  deleteConversation(id: number): Promise<void> {
    return this.#change(async (state) => {
      this.#stored(state, id);
      if (id === this.coordinatorId)
        throw new WorkspaceError(409, "The coordinator cannot be deleted.");
      await this.#retire([id]);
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
    return this.#state.model;
  }

  async setModel(model: ModelRef): Promise<void> {
    await this.#change(async (state) => ({
      state: { ...state, model },
      result: undefined,
    }));
  }

  /** The thinking level new conversations start with. */
  async thinkingLevel(): Promise<string> {
    return this.#state.thinkingLevel ?? "off";
  }

  async setThinkingLevel(level: ModelThinkingLevel): Promise<void> {
    await this.#change(async (state) => ({
      state: { ...state, thinkingLevel: level },
      result: undefined,
    }));
  }

  /** What a new conversation starts with: the defaults as they are now. */
  #defaults(state: WorkspaceState): { model: ModelRef; thinkingLevel: string } {
    return {
      model: state.model ?? this.#defaultModel,
      thinkingLevel: state.thinkingLevel ?? "off",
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
    return {
      ...rest,
      busy: this.#busy.has(stored.id),
      model,
      thinkingLevel: thinking.level,
      thinkingLevels: thinking.levels,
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
      cwd: folderFor(state, conversation) ?? null,
      instructions: instructionsFor(state, conversation),
      tools: this.#toolsFor(state, conversation),
      ...this.#runFor(state, conversation),
    };
  }

  /**
   * Which admin tools are on for a conversation. The coordinators have them by default (the project's own setting for
   * its coordinator, then the conversation's, can switch them off); any other conversation in a project has them only
   * when switched on for that conversation alone; none else is offered them. The machine's and the project's tool
   * switches never turn them on for an ordinary conversation.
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
    if (conversation.workerOf !== undefined) return all(false);
    if (conversation.id === this.coordinatorId) return { ...all(true), ...own };
    if (conversation.coordinatorOf !== undefined) {
      const project = Object.fromEntries(
        Object.entries(
          projectOf(state, conversation).project?.tools ?? {},
        ).filter(([name]) => isAdminTool(name)),
      );
      return { ...all(true), ...project, ...own };
    }
    if (projectOf(state, conversation).project === undefined) return all(false);
    return { ...all(false), ...own };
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
    return {
      defaults: strip(levels.defaults),
      project: strip(levels.project),
      conversation: {
        ...strip(levels.conversation),
        ...this.#adminSwitches(state, conversation),
      },
    };
  }

  /** The tools a conversation's agent gets. A project coordinator gets only the delegation tools, whatever the switches say. */
  #toolsFor(state: WorkspaceState, conversation: StoredConversation) {
    const levels = this.#levelsFor(state, conversation);
    const hasFolder = folderFor(state, conversation) !== undefined;
    // A worker has what the coordinator that started it has switched on for workers, and neither admin nor delegation
    // tools of its own: its answer goes back to the coordinator.
    if (conversation.workerOf !== undefined) {
      const parent = state.conversations.find(
        (item) => item.id === conversation.workerOf,
      );
      return this.#tools
        .enabled(
          {
            ...levels,
            conversation: { ...parent?.tools, ...conversation.tools },
          },
          hasFolder,
        )
        .filter(
          (tool) =>
            !isAdminTool(tool.name) &&
            !["subagent", "background_agent", "ask_human"].includes(tool.name),
        );
    }
    if (conversation.coordinatorOf === undefined)
      return this.#tools.enabled(levels, hasFolder);
    const forced: Record<string, boolean> = Object.fromEntries(
      PROJECT_COORDINATOR_TOOLS.map((name) => [name, true]),
    );
    return this.#tools
      .enabled(
        { ...levels, conversation: { ...levels.conversation, ...forced } },
        hasFolder,
      )
      .filter((tool) =>
        [...PROJECT_COORDINATOR_TOOLS, ...ADMIN_TOOLS].some(
          (name) => name === tool.name,
        ),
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
    const turns = conversation.maxTurns ?? this.#runDefaults().maxTurns;
    const compaction = compactionFor(
      projectOf(state, conversation).project,
      conversation,
    );
    return {
      maxTurns: turns > 0 ? turns : null,
      compaction: Object.keys(compaction).length === 0 ? null : compaction,
    };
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
            const own = this.#tools.originalDescription(tool.name);
            const registration = registrations.find(
              (item) => item.name === tool.name,
            );
            return {
              ...tool,
              ...(own === undefined ? {} : { modelDescription: own }),
              ...(registration?.parameters === undefined
                ? {}
                : { parameters: registration.parameters }),
              origin: toolOrigin(group.id, tool.name),
              ...(registration === undefined
                ? {}
                : { rules: rulesOf(registration) }),
            };
          }),
        }),
      ),
      defaults: this.#state.tools ?? {},
      descriptions: this.#state.toolDescriptions ?? {},
      rules: this.#state.toolRules ?? {},
    };
  }

  /** Sets tools' rules for the whole machine; `null` goes back to a tool's own. Applies from the next call. */
  async setToolRules(change: SetToolRules): Promise<ToolCatalogInfo> {
    for (const name of Object.keys(change.rules))
      if (!this.#tools.has(name))
        throw new WorkspaceError(404, `No tool is called ${name}.`);
    await this.#change(async (state) => {
      const next: Record<string, ToolRule> = { ...state.toolRules };
      for (const [name, rule] of Object.entries(change.rules))
        if (rule === null || Object.keys(rule).length === 0) delete next[name];
        else next[name] = rule;
      return {
        state: {
          ...state,
          toolRules: Object.keys(next).length === 0 ? undefined : next,
        },
        result: undefined,
      };
    });
    return this.toolCatalog();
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

  /** Replaces tool descriptions the model gets with the owner's own, or, with `null`, goes back to the tool's. */
  async setToolDescriptions(
    change: SetToolDescriptions,
  ): Promise<ToolCatalogInfo> {
    for (const name of Object.keys(change.descriptions))
      if (!this.#tools.has(name))
        throw new WorkspaceError(404, `No tool is called ${name}.`);
    await this.#change(async (state) => {
      const next: Record<string, string> = { ...state.toolDescriptions };
      for (const [name, text] of Object.entries(change.descriptions))
        if (text === null) delete next[name];
        else next[name] = text;
      return {
        state: {
          ...state,
          toolDescriptions: Object.keys(next).length === 0 ? undefined : next,
        },
        result: undefined,
      };
    });
    return this.toolCatalog();
  }

  setDefaultTools(change: SetTools): Promise<ToolCatalogInfo> {
    this.#checkTools(change);
    return this.#change(async (state) => {
      const next = {
        ...state,
        tools: applySwitches(state.tools, change.tools),
      };
      return { state: next, result: undefined };
    }).then(() => this.toolCatalog());
  }

  setProjectTools(id: string, change: SetTools): Promise<Project> {
    this.#checkTools(change);
    return this.#change(async (state) => {
      const { tools: current, ...rest } = this.#project(state, id);
      const tools = applySwitches(current, change.tools);
      const project: Project = tools === undefined ? rest : { ...rest, tools };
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

  setConversationTools(id: number, change: SetTools): Promise<void> {
    this.#checkTools(change);
    return this.#change(async (state) => {
      const { tools: current, ...rest } = this.#stored(state, id);
      const tools = applySwitches(current, change.tools);
      const conversation: StoredConversation =
        tools === undefined ? rest : { ...rest, tools };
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

  /** A conversation's skills, its folder's instruction files and its model's window: for its prompt and `load_skill`. */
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
        !this.#toolsFor(state, stored).some((tool) => tool.name === "subagent")
      )
        throw new WorkspaceError(
          409,
          `${command.name} runs as a subagent, and subagents are switched off here.`,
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
    if (stored.agent === undefined) return undefined;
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
    return {
      def,
      model,
      modelMissing: wants && model === undefined,
      tools: narrowTools(def.tools, this.#toolsFor(state, stored), (name) =>
        this.#tools.has(name),
      ),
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

  /** Every skill found, with the switches for new conversations; with a project, its folders' skills and switches too. */
  async skillCatalog(projectId?: string): Promise<SkillCatalog> {
    const state = this.#state;
    const project =
      projectId === undefined ? undefined : this.#project(state, projectId);
    const scan = await this.#skills.scan(
      project?.folders[0],
      rootChoices(state),
    );
    return {
      skills: resolveSkills(scan.skills, {
        defaults: state.skills,
        project: project?.skills,
      }).map(({ dir: _dir, ...skill }) => skill),
      roots: scan.roots,
      defaults: state.skills ?? {},
      removedRoots: (state.removedSkillRoots ?? []).length,
    };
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
      removedRoots: (state.removedAgentRoots ?? []).length,
    };
  }

  /** The delegation order and what Core knows of each backend now. */
  delegationState(): DelegationState {
    const order = this.#state.delegationOrder ?? DEFAULT_ORDER;
    return {
      order,
      backends: DEFAULT_ORDER.map(({ backend }) => {
        const adapter = adapterFor(backend);
        const out = exhaustedInfo(backend);
        return {
          backend,
          label:
            backend === "workstation"
              ? "Built-in sub-agent"
              : (adapter?.label ?? backend),
          found:
            backend === "workstation" ||
            (adapter !== undefined &&
              findProgram(adapter.binaries) !== undefined),
          ...(out === undefined
            ? {}
            : { exhaustedUntil: out.until, reason: out.reason }),
        };
      }),
    };
  }

  async setDelegationOrder(
    input: SetDelegationOrder,
  ): Promise<DelegationState> {
    const names = input.order.map((item) => item.backend);
    if (
      names.length !== DEFAULT_ORDER.length ||
      new Set(names).size !== names.length
    )
      throw new WorkspaceError(400, "List every backend exactly once.");
    await this.#change(async (state) => ({
      state: { ...state, delegationOrder: input.order },
      result: undefined,
    }));
    clearExhausted();
    return this.delegationState();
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

  /**
   * Switches agent folders on or off, adds a read-only folder by path, or forgets an added one, as for skills. Only
   * folders Core lists are switched; an added folder must exist.
   */
  async setAgentRoots(change: SetAgentRoots): Promise<AgentDefCatalog> {
    const listed = (await this.#agents.scan(undefined)).roots;
    const known = (path: string) => listed.find((root) => root.path === path);
    for (const path of Object.keys(change.roots ?? {}))
      if (known(path) === undefined)
        throw new WorkspaceError(
          404,
          `${path} is not an agent folder Core lists.`,
        );
    let added: string | undefined;
    if (change.add !== undefined) {
      if (!isAbsolute(change.add) && !change.add.startsWith("~"))
        throw new WorkspaceError(400, "Give the folder's full path.");
      added = resolve(change.add.replace(/^~(?=$|\/)/, this.#agents.userHome));
      const info = await stat(added).catch(() => undefined);
      if (info?.isDirectory() !== true)
        throw new WorkspaceError(400, `${added} is not a folder.`);
      if (known(added) !== undefined)
        throw new WorkspaceError(409, `${added} is already an agent folder.`);
    }
    if (
      change.remove !== undefined &&
      !(this.#state.customAgentRoots ?? []).includes(change.remove) &&
      known(change.remove) === undefined
    )
      throw new WorkspaceError(404, `${change.remove} is not in the list.`);
    await this.#change(async (current) => {
      const hidden = new Set(current.hiddenAgentRoots ?? []);
      const custom = new Set(current.customAgentRoots ?? []);
      const removed = new Set(current.removedAgentRoots ?? []);
      if (change.restore === true) removed.clear();
      for (const [path, on] of Object.entries(change.roots ?? {}))
        if (on) hidden.delete(path);
        else hidden.add(path);
      if (added !== undefined) {
        custom.add(added);
        removed.delete(added);
      }
      if (change.remove !== undefined) {
        if (custom.has(change.remove)) custom.delete(change.remove);
        else removed.add(change.remove);
        hidden.delete(change.remove);
      }
      return {
        state: {
          ...current,
          hiddenAgentRoots: hidden.size === 0 ? undefined : [...hidden].sort(),
          customAgentRoots: custom.size === 0 ? undefined : [...custom],
          removedAgentRoots:
            removed.size === 0 ? undefined : [...removed].sort(),
        },
        result: undefined,
      };
    });
    this.#agents.refresh();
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

  setDefaultAgents(change: SetAgents): Promise<AgentDefCatalog> {
    this.#checkAgents(change);
    return this.#change(async (state) => ({
      state: { ...state, agents: applySwitches(state.agents, change.agents) },
      result: undefined,
    })).then(() => this.agentCatalog());
  }

  setProjectAgents(id: string, change: SetAgents): Promise<Project> {
    this.#checkAgents(change);
    return this.#change(async (state) => {
      const { agents: current, ...rest } = this.#project(state, id);
      const agents = applySwitches(current, change.agents);
      const project: Project =
        agents === undefined ? rest : { ...rest, agents };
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

  setConversationAgents(id: number, change: SetAgents): Promise<void> {
    this.#checkAgents(change);
    return this.#change(async (state) => {
      const { agents: current, ...rest } = this.#stored(state, id);
      const agents = applySwitches(current, change.agents);
      const conversation: StoredConversation =
        agents === undefined ? rest : { ...rest, agents };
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
    return this.#change(async (state) => ({
      state: { ...state, skills: applySwitches(state.skills, change.skills) },
      result: undefined,
    })).then(() => this.skillCatalog());
  }

  setProjectSkills(id: string, change: SetSkills): Promise<Project> {
    this.#checkSkills(change);
    return this.#change(async (state) => {
      const { skills: current, ...rest } = this.#project(state, id);
      const skills = applySwitches(current, change.skills);
      const project: Project =
        skills === undefined ? rest : { ...rest, skills };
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

  setConversationSkills(id: number, change: SetSkills): Promise<void> {
    this.#checkSkills(change);
    return this.#change(async (state) => {
      const { skills: current, ...rest } = this.#stored(state, id);
      const skills = applySwitches(current, change.skills);
      const conversation: StoredConversation =
        skills === undefined ? rest : { ...rest, skills };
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

  /** Every scan Core knows of: the machine's and each project folder's. Only skills these found are shown or opened. */
  #allScans(): Promise<SkillScan[]> {
    const state = this.#state;
    const folders = [
      undefined,
      ...new Set(state.projects.flatMap((project) => project.folders)),
    ];
    return Promise.all(
      folders.map((folder) => this.#skills.scan(folder, rootChoices(state))),
    );
  }

  /**
   * Switches skill folders on or off, adds a folder by path, or forgets an added one. Only folders Core lists for the
   * machine or a project are accepted; an added folder must exist.
   */
  async setSkillRoots(change: SetSkillRoots): Promise<SkillCatalog> {
    const state = this.#state;
    const listed = (await this.#allScans()).flatMap((scan) => scan.roots);
    const known = (path: string) => listed.find((root) => root.path === path);
    for (const path of Object.keys(change.roots ?? {}))
      if (known(path) === undefined)
        throw new WorkspaceError(
          404,
          `${path} is not a skill folder Core lists.`,
        );
    let added: string | undefined;
    if (change.add !== undefined) {
      added = resolve(change.add.replace(/^~(?=$|\/)/, this.#skills.userHome));
      if (!isAbsolute(change.add) && !change.add.startsWith("~"))
        throw new WorkspaceError(400, "Give the folder's full path.");
      const info = await stat(added).catch(() => undefined);
      if (info?.isDirectory() !== true)
        throw new WorkspaceError(400, `${added} is not a folder.`);
      if (known(added) !== undefined)
        throw new WorkspaceError(409, `${added} is already a skill folder.`);
    }
    if (
      change.remove !== undefined &&
      !(state.customSkillRoots ?? []).includes(change.remove) &&
      known(change.remove) === undefined
    )
      throw new WorkspaceError(404, `${change.remove} is not in the list.`);
    await this.#change(async (current) => {
      const vendors = new Set(current.skillRoots ?? []);
      const hidden = new Set(current.hiddenSkillRoots ?? []);
      const custom = new Set(current.customSkillRoots ?? []);
      const removed = new Set(current.removedSkillRoots ?? []);
      if (change.restore === true) removed.clear();
      for (const [path, on] of Object.entries(change.roots ?? {})) {
        if (known(path)?.scope === "other") {
          if (on) vendors.add(path);
          else vendors.delete(path);
        } else if (on) hidden.delete(path);
        else hidden.add(path);
      }
      if (added !== undefined) {
        custom.add(added);
        removed.delete(added);
      }
      if (change.remove !== undefined) {
        if (custom.has(change.remove)) custom.delete(change.remove);
        else removed.add(change.remove);
        hidden.delete(change.remove);
        vendors.delete(change.remove);
      }
      const list = (set: Set<string>) =>
        set.size === 0 ? undefined : [...set].sort();
      return {
        state: {
          ...current,
          skillRoots: list(vendors),
          hiddenSkillRoots: list(hidden),
          customSkillRoots: custom.size === 0 ? undefined : [...custom],
          removedSkillRoots: list(removed),
        },
        result: undefined,
      };
    });
    return this.skillCatalog();
  }

  /** A found skill's `SKILL.md` and files, read-only; a path no scan found is refused. */
  async skillFile(path: string): Promise<SkillFile> {
    const file = await this.#skills.file(path, await this.#allScans());
    if (file === undefined)
      throw new WorkspaceError(404, "No skill Core found has that file.");
    return file;
  }

  /** One file of a found skill, read-only; a file outside the skill's folder is refused. */
  async skillFileContent(
    path: string,
    file: string,
  ): Promise<SkillFileContent> {
    const content = await this.#skills.view(path, file, await this.#allScans());
    if (content === undefined)
      throw new WorkspaceError(404, "That skill has no such file.");
    return content;
  }

  /** The folder of a found skill, or one file in it, to show in the file manager; anything else is refused. */
  async skillPathToOpen(path: string, file?: string): Promise<string> {
    const skill = SkillService.found(path, await this.#allScans());
    if (skill === undefined)
      throw new WorkspaceError(404, "No skill Core found has that file.");
    if (file === undefined) return skill.dir;
    const real = await fileInSkill(skill.dir, file);
    if (real === undefined)
      throw new WorkspaceError(404, "That skill has no such file.");
    return real;
  }

  // ---- Named texts: the owner's replacements of Workstation's own prompts

  promptList(): PromptList {
    return {
      prompts: promptInfos(this.#state.prompts ?? {}),
      workstation: WORKSTATION,
      everyone: this.#state.instructions ?? "",
    };
  }

  async setPrompts(change: SetPrompts): Promise<PromptList> {
    for (const id of Object.keys(change.prompts))
      if (!prompts.isPrompt(id))
        throw new WorkspaceError(404, `No text is called ${id}.`);
    await this.#change(async (state) => {
      const next = { ...state.prompts };
      for (const [id, text] of Object.entries(change.prompts))
        if (text === null) delete next[id];
        else
          next[id] = {
            text,
            base: hashText(prompts.defaultOf(id as PromptId)),
          };
      return {
        state: {
          ...state,
          prompts: Object.keys(next).length === 0 ? undefined : next,
        },
        result: undefined,
      };
    });
    return this.promptList();
  }

  /** The system prompt a conversation was last sent, section by section, and its tools then. */
  async finalPrompt(id: number): Promise<FinalPrompt> {
    const scan = await (await this.#channel(id)).contextScan();
    return {
      sections: scan.sections.map(([key, text]) => ({ key, text })),
      tools: scan.tools,
    };
  }

  /** What a conversation runs with: its tools, its folder, how full its context is, and its instructions. */
  async setup(id: number): Promise<ConversationSetup> {
    const state = this.#state;
    const stored = this.#stored(state, id);
    const folder = folderFor(state, stored);
    const agent = this.#agentFor(state, stored);
    const limit = this.#models.getModel(
      agent.model.provider,
      agent.model.modelId,
    )?.contextWindow;
    const scan = await (await this.#channel(id)).contextScan();
    const used = scan.used;
    const found = await this.conversationSkills(id);
    const listing = skillsList(found?.skills ?? [], limit);
    const skillsShown = agent.tools.some(
      (tool) => tool.name === LOAD_SKILL_TOOL,
    );
    const skillTokens = skillsShown ? tokens(listing.text?.length ?? 0) : 0;
    const folderTokens = tokens(
      folderFilesSection(found?.folderFiles ?? [])?.length ?? 0,
    );
    const instructionTokens = tokens(instructionsFor(state, stored).length);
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
      // The admin tools: switches like any, except that outside a project and for workers they cannot be used.
      groups: this.#tools
        .resolve(this.#levelsFor(state, stored), folder !== undefined)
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
        }),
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
      instructions: instructionsFor(state, stored),
      layers: instructionLayers(state, stored),
    };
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
        const opened = new Channel(conversation, this.#log);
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
      if (channel.clientCount > 0) return;
      clearTimeout(channel.idleTimer);
      channel.idleTimer = setTimeout(() => {
        if (channel.clientCount > 0 || this.#channels.get(id) === undefined)
          return;
        this.#channels.delete(id);
        void channel.close();
      }, IDLE_CHANNEL_MS);
      channel.idleTimer.unref?.();
    };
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
      // A worker is filed in the workspace with its start; any other child is dated only while it runs.
      const started =
        this.#state.conversations.find((item) => item.id === record.id)
          ?.createdAt ?? task?.since;
      agents.push({
        id: record.id,
        taskId: record.owner.taskId,
        task: text.slice(0, 300),
        running: task !== undefined,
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

  /** Sends a message. The first one titles a conversation that has no title yet. */
  async send(id: number, message: SendMessage): Promise<SendResult> {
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
    const result = await channel.send(message, this.#images, modelText);
    const named = await this.#change(async (state) => {
      const stored = state.conversations.find((item) => item.id === id);
      if (stored === undefined) return { state, result: undefined };
      // The title is what was asked, not the `#name` that chose who answers.
      const asked = hash.changed ? hash.text : message.text;
      const title = stored.titled
        ? undefined
        : titleFrom(asked === "" ? "Image" : asked);
      const next: StoredConversation = {
        ...stored,
        updatedAt: Date.now(),
        ...(title === undefined ? {} : { title, titled: true }),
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

  /** Whether a conversation's answers are reviewed: its project's choice, else `fallback` (the machine's). */
  reviewFor(id: number, fallback: boolean): boolean {
    const conversation = this.#state.conversations.find(
      (item) => item.id === id,
    );
    return projectOf(this.#state, conversation).project?.review ?? fallback;
  }

  /** The check command a conversation's project runs after edits, with the folder it runs in. */
  checkFor(id: number): { command: string; cwd: string } | undefined {
    const conversation = this.#state.conversations.find(
      (item) => item.id === id,
    );
    const command = projectOf(this.#state, conversation).project?.checkCommand;
    const cwd = folderFor(this.#state, conversation);
    return command === undefined || cwd === undefined
      ? undefined
      : { command, cwd };
  }

  /** Delivers the owner's reply to a question the agent is waiting on; the call wakes and the answer goes on. */
  async answer(id: number, request: AnswerAsk): Promise<void> {
    const channel = await this.#channel(id);
    const waiting = channel.waitingAsk(request.callId);
    if (waiting === undefined)
      throw new WorkspaceError(404, "No question is waiting for that answer.");
    const problem = checkAnswer(waiting.question, request.answer);
    if (problem !== undefined) throw new WorkspaceError(400, problem);
    const { outcome, value, note } = request.answer;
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
    if (result === "duplicate" || result === "closed")
      throw new WorkspaceError(
        409,
        "That question was already answered or stopped.",
      );
    if (result !== "delivered")
      throw new WorkspaceError(400, `The answer was not taken (${result}).`);
    this.#log.info(
      `answered question ${request.callId} in conversation ${id}: ${outcome}`,
    );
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
    const found = await source.entries(
      { minEntryId: input.at as EntryId, maxEntryId: input.at as EntryId },
      1,
      undefined,
      context,
    );
    const entry = found.items[0];
    if (entry === undefined)
      throw new WorkspaceError(404, "No such message in this conversation.");
    let at: EntryId | undefined = entry.id;
    if (input.message !== undefined) {
      if (entry.kind !== USER_ENTRY && entry.kind !== "pi.user")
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
      const stored: StoredConversation = {
        ...parent,
        id: conversation.id,
        title: `${parent.title} (${input.message === undefined ? "fork" : "edit"})`,
        titled: true,
        createdAt: now,
        updatedAt: now,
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
    await this.send(created.id, input.message);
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

  async close(): Promise<void> {
    this.#workspaceClients.clear();
    await this.#graph?.stop();
    for (const channel of this.#channels.values())
      await (await channel.catch(() => undefined))?.close();
    this.#channels.clear();
    await this.#queue;
    await this.#harness.close(context);
  }
}
