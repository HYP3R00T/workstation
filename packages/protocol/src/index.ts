// Messages between Core and its clients. Core validates what it receives with these schemas; the web app imports the
// types only. The design note is docs/discovery/first-slice-protocol.md.
import { z } from "zod";
import { AgentState } from "./agent-defs.ts";
import { Provenance } from "./provenance.ts";
import { FolderFile, SkillState } from "./skills.ts";

export * from "./agent-defs.ts";
export * from "./agents.ts";
export * from "./prompts.ts";
export * from "./provenance.ts";
export * from "./repository.ts";
export * from "./skills.ts";

/** Protocol version, sent in every snapshot. A client that sees another major version reloads. */
export const PROTOCOL_VERSION = 1;

/** Entry numbers are Durable's entry IDs: positive integers that only grow. */
export const EntryNumber = z.number().int().positive();

/** A piece of text that may have been cut for transfer. `length` is the full length in characters. */
export const Text = z.object({
  text: z.string(),
  truncated: z.boolean(),
  length: z.number().int().nonnegative(),
});
export type Text = z.infer<typeof Text>;

export const AssistantBlock = z.discriminatedUnion("type", [
  z.object({ type: z.literal("text"), text: Text }),
  z.object({ type: z.literal("thinking"), text: Text }),
  z.object({
    type: z.literal("toolCall"),
    callId: z.string(),
    name: z.string(),
    arguments: Text,
  }),
]);
export type AssistantBlock = z.infer<typeof AssistantBlock>;

/** One transcript item, mapped from one Durable entry. Entries that clients do not show (system prompts) are left out. */
export const Item = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("user"),
    id: EntryNumber,
    text: Text,
    /** The client ID the message was sent with, so a client can match its pending copy. */
    clientId: z.string().optional(),
    /** How many images it carries: `GET /api/conversations/:id/messages/:itemId/images/:n` serves each. */
    images: z.number().int().positive().optional(),
    /** Who sent it, how far it is trusted and why it woke the agent. Absent on messages stored before Core kept it: those were the owner's. */
    from: Provenance.optional(),
  }),
  z.object({
    kind: z.literal("assistant"),
    id: EntryNumber,
    blocks: z.array(AssistantBlock),
    /** `stop`, `toolUse`, `length`, `error` or `aborted`, as the provider reported it. */
    stopReason: z.string(),
    error: z.string().optional(),
    /** Wall-clock bounds of the Durable run that wrote this entry, when recorded. */
    workStartedAt: z.number().optional(),
    workFinishedAt: z.number().optional(),
  }),
  z.object({
    kind: z.literal("toolResult"),
    id: EntryNumber,
    callId: z.string(),
    name: z.string(),
    isError: z.boolean(),
    output: Text,
    /** Durable's remarks about the call, such as a cut output or a crash, apart from the output. */
    diagnostics: z
      .array(
        z.object({
          severity: z.enum(["info", "warn", "error"]),
          message: z.string(),
          code: z.string().optional(),
        }),
      )
      .optional(),
    /** How long it ran. */
    durationMs: z.number().nonnegative().optional(),
    /** The child conversation a subagent call ran in, when it recorded one. */
    conversationId: z.number().int().optional(),
    /** How many images it returned, served as a message's are. */
    images: z.number().int().positive().optional(),
  }),
  z.object({
    kind: z.literal("note"),
    id: EntryNumber,
    /** The Durable entry kind, such as `pi.reset` or `pi.compaction`. */
    entryKind: z.string(),
    /** A short milestone posted by a project coordinator to Athena. */
    projectUpdate: z
      .object({
        project: z.string(),
        conversationId: z.number().int().positive(),
        outcome: z.enum(["done", "blocked"]),
        task: z.string(),
        summary: z.string(),
        /** The Athena handoff it reports on, when there was one. */
        handoff: z.string().optional(),
      })
      .optional(),
    text: z.string(),
    /** What the model sees from here on: a compaction's summary, or a reset's handoff note. */
    detail: Text.optional(),
  }),
]);
export type Item = z.infer<typeof Item>;

/** One choice in a question, with the agent's argument for it. */

export const AskOption = z.object({
  id: z.string(),
  label: z.string(),
  reason: z.string().optional(),
  /**
   * What choosing it does to the action the question is about: `approve` allows it, `hold` keeps it from running until
   * a later, explicit approval, `decline` refuses it. Absent: an ordinary choice. A hold or a decline is a real answer,
   * not the same as setting the question aside.
   */
  effect: z.enum(["approve", "hold", "decline"]).optional(),
});
export type AskOption = z.infer<typeof AskOption>;

/** A question the agent asks the owner with the `ask_human` tool. */
export const AskQuestion = z.object({
  title: z.string(),
  message: z.string().optional(),
  /** `text` a written answer, `single` one option, `multi` any number, `confirm` yes or no. */
  kind: z.enum(["text", "single", "multi", "confirm"]),
  options: z.array(AskOption).optional(),
  /** The owner may write an answer of their own instead of picking. */
  allowOther: z.boolean().optional(),
  /** The artifact revision an approval is bound to, echoed in the answer so it never covers a later revision. */
  revision: z.string().optional(),
  /** Where the owner can look before answering: a conversation, a file, or both. Set by Core where it can. */
  link: z
    .object({
      conversationId: z.number().int().positive().optional(),
      label: z.string().optional(),
      path: z.string().optional(),
    })
    .optional(),
});
export type AskQuestion = z.infer<typeof AskQuestion>;

/** One waiting question: the conversation whose call asks it, and that call. */
export const QuestionRef = z.object({
  conversationId: z.number().int().positive(),
  callId: z.string(),
});
export type QuestionRef = z.infer<typeof QuestionRef>;

/** A question's stable key, `<conversationId>:<callId>`: the same in every view that shows it. */
export function questionKey(ref: QuestionRef): string {
  return `${ref.conversationId}:${ref.callId}`;
}

/** `POST /api/conversations/:id/asks/:callId/save`: set the question aside for later (true), or reopen it (false). */
export const SaveQuestion = z.object({ saved: z.boolean() });
export type SaveQuestion = z.infer<typeof SaveQuestion>;

/**
 * The owner's reply: an answer (text, an option id, option ids, or yes or no), a decline, or `discuss`: what they
 * wrote in the message box instead of answering, carried in `note`.
 * Sent to `POST /api/conversations/:id/answer` with the call's ID.
 */
export const AskAnswer = z.object({
  outcome: z.enum(["answered", "declined", "discuss"]),
  value: z
    .union([
      z.string().max(20_000),
      z.array(z.string().max(2000)).max(100),
      z.boolean(),
    ])
    .optional(),
  note: z.string().max(20_000).optional(),
});
export type AskAnswer = z.infer<typeof AskAnswer>;

export const AnswerAsk = z.object({ callId: z.string(), answer: AskAnswer });
export type AnswerAsk = z.infer<typeof AnswerAsk>;

export const LiveTool = z.object({
  callId: z.string(),
  name: z.string(),
  status: z.enum(["pending", "running", "sleeping", "waiting", "done"]),
  /** The tail of the running output. */
  output: Text.optional(),
});
export type LiveTool = z.infer<typeof LiveTool>;

/**
 * How a message sent while the agent works is placed: `followUp` (the default) waits for the answer and starts the next
 * one; `steer` joins the work after the current tool round. Either one starts an answer when the agent is idle.
 */
export const SendMode = z.enum(["followUp", "steer"]);
export type SendMode = z.infer<typeof SendMode>;

export const QueuedMessage = z.object({
  submissionId: z.number().int().positive(),
  text: z.string(),
  clientId: z.string().optional(),
  mode: SendMode.optional(),
  /** Who sent it; absent means the owner. */
  from: Provenance.optional(),
});
export type QueuedMessage = z.infer<typeof QueuedMessage>;

/** Tokens and cost, as the providers report them. Cost is in US dollars, from the model catalogue's prices. */
export const Usage = z.object({
  input: z.number(),
  output: z.number(),
  cacheRead: z.number(),
  cacheWrite: z.number(),
  totalTokens: z.number(),
  cost: z.number(),
});
export type Usage = z.infer<typeof Usage>;

/** Spend in total and per `provider/model` (models) or tool name (tools). `GET /api/usage` gives the whole store's. */
export const UsageSummary = z.object({
  total: Usage,
  models: z.record(z.string(), Usage),
  tools: z.record(z.string(), Usage),
});
export type UsageSummary = z.infer<typeof UsageSummary>;

/**
 * `GET /api/usage/breakdown`: the store's spend, split by project (conversations in none, and deleted ones, apart) and
 * the conversations that spent most.
 */
/** What sort of work a ledger row is. */
export const WorkKind = z.enum(["build", "bug", "research", "other"]);
export type WorkKind = z.infer<typeof WorkKind>;
/** How a ledger row's work went. */
export const WorkOutcome = z.enum(["good", "ok", "redo", "failed"]);
export type WorkOutcome = z.infer<typeof WorkOutcome>;

/** One line of the outcome rollup: a kind of work done on one model, and how it went. */
export const OutcomeRow = z.object({
  kind: WorkKind,
  model: z.string(),
  count: z.number().int().nonnegative(),
  good: z.number().int().nonnegative(),
  ok: z.number().int().nonnegative(),
  redo: z.number().int().nonnegative(),
  failed: z.number().int().nonnegative(),
  tokens: z.number().int().nonnegative(),
});
export type OutcomeRow = z.infer<typeof OutcomeRow>;

export const UsageBreakdown = z.object({
  summary: UsageSummary,
  /** The work ledger's last seven days, by kind of work and model. */
  outcomes: z.array(OutcomeRow).optional(),
  projects: z.array(
    z.object({
      /** Absent for conversations in no project, and for deleted conversations (`deleted`). */
      projectId: z.string().optional(),
      name: z.string(),
      deleted: z.boolean().optional(),
      conversations: z.number().int().nonnegative(),
      usage: Usage,
    }),
  ),
  conversations: z.array(
    z.object({
      id: z.number().int().positive(),
      title: z.string(),
      projectId: z.string().optional(),
      usage: Usage,
      /** Its spend per `provider/model`. */
      models: z.record(z.string(), Usage),
    }),
  ),
});
export type UsageBreakdown = z.infer<typeof UsageBreakdown>;

/** One day's spend; no numbers for a day before Core first counted. `GET /api/usage/days?count=N`. */
export const UsageDay = z.object({
  /** The local date, YYYY-MM-DD. */
  date: z.string(),
  tokens: z.number().optional(),
  cost: z.number().optional(),
  /** What each `provider/model` spent that day; days counted before Core split them have none. */
  models: z.record(z.string(), Usage).optional(),
});
export type UsageDay = z.infer<typeof UsageDay>;

/** What Core knows of one subscription (usage/subscriptions.ts). `GET /api/usage/subscriptions`. */
export const SubscriptionUsage = z.object({
  provider: z.string(),
  name: z.string(),
  windows: z.array(
    z.object({
      /** The window's length; 5 and 168 (a week) are always listed. */
      hours: z.number(),
      /** Tokens Workstation itself spent in it; other apps on the same plan are not in this count. */
      tokens: z.number().optional(),
      /** The share of the plan used, by every app, when the provider said so. */
      usedPercent: z.number().optional(),
      resetsAt: z.number().optional(),
    }),
  ),
  /** The limit was reached. `known` is false when the provider gave no reset time and `until` is Core's next try. */
  out: z.object({ until: z.number(), known: z.boolean() }).optional(),
  /** Where its work goes meanwhile, as "provider/model". */
  standIn: z.string().optional(),
});
export type SubscriptionUsage = z.infer<typeof SubscriptionUsage>;

/** What is happening now. The answer being written comes separately, in `text` events. */
export const Live = z.object({
  busy: z.boolean(),
  /** Present while the model is being asked. */
  generation: z
    .object({
      /** Opaque identity of this attempt. `text` events name it. */
      id: z.string(),
      attempt: z.number().int(),
      /** When a retry after a failure is due, in milliseconds since the epoch. */
      retryAt: z.number().optional(),
      retryError: z.string().optional(),
    })
    .optional(),
  tools: z.array(LiveTool),
  queued: z.array(QueuedMessage),
  /** Why the last run ended without an answer, until the next run starts. */
  failure: z
    .object({ reason: z.string(), detail: z.string().optional() })
    .optional(),
  /** Tool rounds the current answer has taken. */
  turns: z.number().int().nonnegative().optional(),
  /** Summaries of older messages being written; the conversation keeps working meanwhile. */
  compactions: z
    .array(
      z.object({
        /** `manual`, `threshold` (the context is filling up) or `overflow` (the provider refused a long context). */
        trigger: z.string(),
        /** The next request waits for it. */
        blocking: z.boolean(),
        attempt: z.number().int(),
        retryAt: z.number().optional(),
        retryError: z.string().optional(),
      }),
    )
    .optional(),
  /** The newest summary that failed, until one succeeds. */
  compactionFailure: z
    .object({ trigger: z.string(), error: z.string() })
    .optional(),
  /** What this conversation has spent so far, failed and stopped attempts included. */
  usage: UsageSummary.optional(),
  /** Questions waiting for the owner's answer; the answer waits with them. */
  asks: z
    .array(
      z.object({
        callId: z.string(),
        question: AskQuestion,
        /** Its `questionKey`, the same as in `Workspace.questions`. */
        key: z.string().optional(),
        /** The owner set it aside with Answer later: it still waits, unanswered. */
        saved: z.boolean().optional(),
      }),
    )
    .optional(),
});
export type Live = z.infer<typeof Live>;

/** The partial answer: `text` goes at `offset` of the generation's text. `offset` 0 replaces it. */
export const LiveText = z.object({
  generation: z.string(),
  offset: z.number().int().nonnegative(),
  text: z.string(),
});
export type LiveText = z.infer<typeof LiveText>;

/** A page of the transcript, oldest first. `before` is the cursor for the next older page; absent at the start. */
export const Page = z.object({
  items: z.array(Item),
  before: EntryNumber.optional(),
});
export type Page = z.infer<typeof Page>;

/** A way to connect a provider, as Pi's provider layer offers it. */
export const AuthMethod = z.object({
  type: z.enum(["oauth", "api_key"]),
  /** Such as "Sign in with ChatGPT" or "OpenAI API key". */
  label: z.string(),
  /** True when the sign-in uses a paid subscription rather than metered API use. */
  subscription: z.boolean(),
});
export type AuthMethod = z.infer<typeof AuthMethod>;

/** A model provider Core knows. Credentials never leave Core; `connected` says only which kind is stored. */
export const ProviderInfo = z.object({
  id: z.string(),
  name: z.string(),
  methods: z.array(AuthMethod),
  connected: z.enum(["oauth", "api_key"]).optional(),
  models: z.number().int().nonnegative(),
  /** How many of those models draw pictures and how many make decisions; the rest chat. */
  imageModels: z.number().int().nonnegative(),
  decisionModels: z.number().int().nonnegative(),
  /** How many of those models cost nothing to use (see Core's free-models list). */
  freeModels: z.number().int().nonnegative(),
  /** A page where a person gets an API key for this provider, when Core knows one. */
  keyUrl: z.string().optional(),
  /** The built-in echo model, which needs no connection. */
  builtin: z.boolean(),
});
export type ProviderInfo = z.infer<typeof ProviderInfo>;

export const ModelRef = z.object({
  provider: z.string().min(1),
  modelId: z.string().min(1),
});
export type ModelRef = z.infer<typeof ModelRef>;

/** What a model does: answers in a conversation, draws a picture, or answers typed questions about data with odds. */
export const ModelKind = z.enum(["chat", "image", "decision"]);
export type ModelKind = z.infer<typeof ModelKind>;

/** `GET /api/providers/:id/models`. */
export const ModelInfo = z.object({
  id: z.string(),
  name: z.string(),
  kind: ModelKind,
  /** The provider to connect to use it, when the sign-in in use here does not reach it. */
  connectAt: z.string().optional(),
  reasoning: z.boolean(),
  contextWindow: z.number().optional(),
  images: z.boolean(),
  /** Costs nothing to use, though the provider may rate limit it. */
  free: z.boolean(),
});
export type ModelInfo = z.infer<typeof ModelInfo>;

/** A question a sign-in asks. The answer goes to `POST /api/logins/:id/answer`; a `secret` answer is never shown back. */
export const LoginPrompt = z.object({
  id: z.string(),
  kind: z.enum(["text", "secret", "select", "manual_code"]),
  message: z.string(),
  placeholder: z.string().optional(),
  options: z
    .array(
      z.object({
        id: z.string(),
        label: z.string(),
        description: z.string().optional(),
      }),
    )
    .optional(),
});
export type LoginPrompt = z.infer<typeof LoginPrompt>;

/** The one sign-in to a provider in progress, or how the last one ended. */
export const LoginState = z.object({
  id: z.string(),
  provider: z.string(),
  method: z.enum(["oauth", "api_key"]),
  status: z.enum(["running", "done", "failed", "cancelled"]),
  /** A page to open in the browser to sign in. */
  authUrl: z
    .object({ url: z.string(), instructions: z.string().optional() })
    .optional(),
  /** A code to type at a provider's page. */
  deviceCode: z
    .object({
      userCode: z.string(),
      verificationUri: z.string(),
      expiresAt: z.number().optional(),
    })
    .optional(),
  /** The latest progress or info line. */
  message: z.string().optional(),
  links: z
    .array(z.object({ url: z.string(), label: z.string().optional() }))
    .optional(),
  prompt: LoginPrompt.optional(),
  error: z.string().optional(),
});
export type LoginState = z.infer<typeof LoginState>;

/** `GET /api/providers`, and the `providers` event whenever it changes. */
/** A ChatGPT (Codex) sign-in's text verbosity, as the model picker's Answer length. */
export const AnswerLength = z.enum(["low", "medium", "high"]);
export type AnswerLength = z.infer<typeof AnswerLength>;

/** The model picker's provider controls a model really has: Fast (OpenAI and ChatGPT) and Answer length (ChatGPT). */
export const ModelControls = z.object({
  fast: z.boolean(),
  answerLength: z.boolean(),
});
export type ModelControls = z.infer<typeof ModelControls>;

export const ProviderState = z.object({
  providers: z.array(ProviderInfo),
  /** The model new conversations start with. Each conversation then keeps its own (`ConversationInfo.model`). */
  model: ModelRef,
  /** The built-in model, which needs no connection and is always in the model picker. */
  defaultModel: ModelRef,
  /** How hard new conversations' model thinks before answering, as Pi names it ("off", "low", "high", …). */
  thinkingLevel: z.string(),
  /** The thinking levels that model supports, least first; just "off" for a model that does not think. */
  thinkingLevels: z.array(z.string()),
  /** The Fast switch and the answer length new conversations start with (`PUT /api/model-options`). */
  fast: z.boolean().optional(),
  answerLength: AnswerLength.optional(),
  /** Which of those the model new conversations start with has. */
  controls: ModelControls.optional(),
  login: LoginState.optional(),
});
export type ProviderState = z.infer<typeof ProviderState>;

/** `PUT /api/model-options`: the Fast switch and the answer length new conversations start with; null clears one. */
export const ModelOptions = z.object({
  fast: z.boolean().nullable().optional(),
  answerLength: AnswerLength.nullable().optional(),
});
export type ModelOptions = z.infer<typeof ModelOptions>;

/**
 * `PUT /api/thinking`: the thinking level for new conversations, one of `ProviderState.thinkingLevels`; and
 * `PUT /api/conversations/:id/thinking`: one conversation's, one of its `thinkingLevels`.
 */
export const ThinkingChoice = z.object({ level: z.string().min(1).max(20) });
export type ThinkingChoice = z.infer<typeof ThinkingChoice>;

/** `POST /api/providers/:id/login`. */
export const StartLogin = z.object({ method: z.enum(["oauth", "api_key"]) });
export type StartLogin = z.infer<typeof StartLogin>;

/** `POST /api/logins/:id/answer`. */
export const LoginAnswer = z.object({
  promptId: z.string(),
  value: z.string().max(20_000),
});
export type LoginAnswer = z.infer<typeof LoginAnswer>;

/** A user key rule, as in VS Code's keybindings.json. A command starting with "-" removes earlier rules for it. */
export const KeyRule = z.object({
  key: z.string().min(1).max(64),
  command: z.string().min(1).max(200),
  when: z.string().max(500).optional(),
});
export type KeyRule = z.infer<typeof KeyRule>;

/**
 * `GET /api/preferences`, and the `preferences` event whenever they change: this machine's settings (place
 * `machine`). Only set values are listed. Client settings and key rules live in each client, not here.
 */
export const Preferences = z.object({
  /** Changes with every write; a write must name the revision it was based on. */
  revision: z.string(),
  values: z.record(z.string(), z.unknown()),
  /**
   * Client settings and key rules this Core kept before they moved to the clients (2026-12-10). Read-only: a
   * client with none of its own starts from these once, so nothing set earlier is lost.
   */
  earlierClient: z
    .object({
      values: z.record(z.string(), z.unknown()),
      keybindings: z.array(KeyRule),
    })
    .optional(),
});
export type Preferences = z.infer<typeof Preferences>;

/** `PATCH /api/preferences`. A value of null resets that setting. A stale revision gets 409 and the current state. */
export const PreferencesPatch = z.object({
  revision: z.string(),
  set: z.record(z.string(), z.unknown()).optional(),
});
export type PreferencesPatch = z.infer<typeof PreferencesPatch>;

/** Durable's conversation IDs: positive integers. */
export const ConversationId = z.number().int().positive();

/** The icons a project can wear. The web app draws each with the lucide icon of that name. */
export const PROJECT_ICONS = [
  "folder",
  "code",
  "terminal",
  "globe",
  "smartphone",
  "server",
  "database",
  "cpu",
  "book",
  "pen",
  "palette",
  "camera",
  "film",
  "music",
  "mic",
  "briefcase",
  "chart",
  "calculator",
  "flask",
  "graduation",
  "heart",
  "home",
  "plane",
  "rocket",
  "sparkles",
  "star",
  "bot",
  "gamepad",
  "cloud",
  "shield",
  "wrench",
  "package",
  "layers",
  "bug",
  "zap",
  "lightbulb",
] as const;
export const ProjectIconName = z.enum(PROJECT_ICONS);
export type ProjectIconName = z.infer<typeof ProjectIconName>;
/** A project's icon: one of those, or an emoji written `emoji:🚀`. */
export const ProjectIcon = z.union([
  ProjectIconName,
  z.custom<`emoji:${string}`>(
    (value) => typeof value === "string" && /^emoji:.{1,16}$/u.test(value),
  ),
]);
export type ProjectIcon = z.infer<typeof ProjectIcon>;

/** A project's colour: an accent ID from themes.ts, shaded to suit the theme, or "default" for the text colour. */
export const ProjectColor = z.enum([
  "default",
  "blue",
  "violet",
  "pink",
  "red",
  "orange",
  "amber",
  "green",
  "teal",
]);
export type ProjectColor = z.infer<typeof ProjectColor>;

/** A project: a name, an icon and the folders its conversations work in. */
/** A shell command saved with a name, such as "Tests": `pnpm test`. */
export const SavedCommand = z.object({
  name: z.string().trim().min(1).max(60),
  command: z.string().trim().min(1).max(2000),
});
export type SavedCommand = z.infer<typeof SavedCommand>;

export const Project = z.object({
  id: z.string(),
  name: z.string(),
  icon: ProjectIcon,
  color: ProjectColor,
  /** Absolute paths on Core's machine, at least one. The first is where its agents start. */
  folders: z.array(z.string()).min(1),
  /** Added to every conversation's instructions in this project. */
  instructions: z.string().optional(),
  /** Tools switched on or off for this project's conversations, by tool name, over the defaults. */
  tools: z.record(z.string(), z.boolean()).optional(),
  /** Skills switched on or off for this project's conversations, by skill name, over the defaults. */
  skills: z.record(z.string(), z.boolean()).optional(),
  /** Agents switched on or off for this project's conversations, by agent name, over the defaults. */
  agents: z.record(z.string(), z.boolean()).optional(),
  /** The model and thinking level its new conversations start with, over the machine's. */
  model: ModelRef.optional(),
  thinkingLevel: z.string().optional(),
  /** Summarizing older messages when the context fills, over the machine's; a conversation's own choice wins. */
  autoCompaction: z.boolean().optional(),
  /** Compaction thresholds in tokens, each over the machine's; a conversation's own win. */
  compaction: z
    .object({
      reserveTokens: z.number().int().positive().optional(),
      keepRecentTokens: z.number().int().positive().optional(),
      backgroundTokens: z.number().int().nonnegative().optional(),
    })
    .optional(),
  /** Its coordinator conversation, made the first time it is opened. It only delegates. */
  coordinator: z.number().int().optional(),
  /** A worker's changes are reviewed by a second worker before the coordinator reports them. */
  review: z.boolean().optional(),
  /** Workers change code in one dev worktree beside the project's folder (branch dev), taking turns there. */
  isolation: z.boolean().optional(),
  /** The agent its new conversations start as, by name; absent follows the machine's. `none` starts them as none. */
  startAs: z.string().optional(),
  /** Commands the owner saved for this project, run in the terminal with one click. */
  commands: z.array(SavedCommand).optional(),
  /** The coordinator's note of where the project stands: done, in progress, blocked. New workers read it. */
  status: z.object({ text: z.string(), at: z.number() }).optional(),
  /** The Lead's own operating instructions: lead.md beside the project's notes, read after its profile. */
  lead: z.string().optional(),
  /** The studio this project belongs to: its folder comes first, and the studio's conversations are here. */
  studio: z.string().optional(),
  createdAt: z.number(),
});
export type Project = z.infer<typeof Project>;

/**
 * A part of a project with its own memory: a conversation remembers its own section by default. Every project has at
 * least one; the first is "General".
 */
export const Section = z.object({
  id: z.string(),
  projectId: z.string(),
  name: z.string(),
  /** Added after the project's instructions in this section's conversations. */
  instructions: z.string().optional(),
  createdAt: z.number(),
});
export type Section = z.infer<typeof Section>;

/** A conversation: in a section of a project, or on its own. The coordinator is on its own too. */
export const ConversationInfo = z.object({
  id: ConversationId,
  /** Absent for a conversation outside every project, and for the coordinator. */
  sectionId: z.string().optional(),
  /** The project this conversation coordinates: it only delegates to workers. */
  coordinatorOf: z.string().optional(),
  /** The coordinator conversation that delegated this one: a worker, listed in its project among the ordinary conversations. */
  workerOf: z.number().int().optional(),
  /** The conversation whose agent last handed it work (the coordinator's `admin_delegate`), for that one's worker tray. */
  delegatedBy: z.number().int().optional(),
  /** Pinned by the owner: listed under Pinned above the projects. */
  pinned: z.boolean().optional(),
  /** A side chat beside this conversation: it answers about the work there and changes nothing. */
  sideOf: z.number().int().positive().optional(),
  /** Archived by the owner: left out of the lists and the Board until restored, or until new work is sent to it. */
  archived: z.boolean().optional(),
  /** When it was archived, in milliseconds since the epoch: archived conversations are deleted after Preferences' days. */
  archivedAt: z.number().optional(),
  title: z.string(),
  createdAt: z.number(),
  /** The last time a message was sent in it. */
  updatedAt: z.number(),
  /** It is answering now. */
  busy: z.boolean(),
  /** While busy: when its current work started, in milliseconds since the epoch (since Core started, for older work). */
  busySince: z.number().optional(),
  /** While busy: it is parked on a question for the owner (`ask_human`, or an admin step waiting for approval). */
  waiting: z.boolean().optional(),
  /**
   * While waiting: the owner set the question aside for later. It still waits, but no longer counts as needing them.
   * @deprecated Questions are saved one at a time (`Workspace.questions`); this reads true when every question
   * waiting here is saved, for clients that predate that.
   */
  parked: z.boolean().optional(),
  /** Why its last run ended without an answer, until the next run starts. A stop is `stopped` instead. */
  failure: z.string().optional(),
  /** Its last run was stopped before it answered, until the next run starts. */
  stopped: z.boolean().optional(),
  /** A worker whose last report left questions for the agent that started it, until it is sent more work. */
  asking: z.boolean().optional(),
  /** The dev worktree and branch a worker works in, when its project has Dev worktree on. */
  checkout: z.object({ path: z.string(), branch: z.string() }).optional(),
  /**
   * A conversation outside every project: its own folder under the Workstation folder, with `outputs/` and `scratch/`.
   * `DELETE /api/conversations/:id?files=1` removes it with the conversation.
   */
  folder: z.string().optional(),
  /** The model this conversation answers with: its own, set when it was created from the default for new ones. */
  model: ModelRef,
  /** How hard its model thinks, clamped to `thinkingLevels`. */
  thinkingLevel: z.string(),
  /** The thinking levels its model supports, least first; just "off" for a model that does not think. */
  thinkingLevels: z.array(z.string()),
  /** OpenAI's priority processing (the model picker's Fast switch), on OpenAI and ChatGPT sign-ins: faster, uses more of the plan. */
  fast: z.boolean().optional(),
  /** How long the answers of a ChatGPT (Codex) sign-in's models are: its text verbosity. Absent: the provider's own. */
  answerLength: AnswerLength.optional(),
  /** Which of those its model has. */
  controls: ModelControls.optional(),
  /** The agent it became with `#name`, by name; `GET /api/conversations/:id/agent` says how it looks. */
  agent: z.string().optional(),
  /** Its own limit on tool steps per answer, over the default; 0 is no limit. */
  maxTurns: z.number().int().nonnegative().optional(),
  /** Its own choice to summarize older messages when the context fills up, over the default. */
  autoCompaction: z.boolean().optional(),
  /** Its own compaction thresholds in tokens, each over the machine's (Advanced › Context). */
  compaction: z
    .object({
      reserveTokens: z.number().int().positive().optional(),
      keepRecentTokens: z.number().int().positive().optional(),
      backgroundTokens: z.number().int().nonnegative().optional(),
    })
    .optional(),
});
export type ConversationInfo = z.infer<typeof ConversationInfo>;

/** The coordinator's avatar: the seed of a DiceBear "gaze" face, which the web app draws. The same seed is always the same face. */
export const CoordinatorAvatar = z.string().trim().min(1).max(40);
export type CoordinatorAvatar = z.infer<typeof CoordinatorAvatar>;

/** How every agent talks, like ChatGPT's base styles. "default" adds nothing. */
export const PersonalStyle = z.enum([
  "default",
  "efficient",
  "friendly",
  "professional",
  "candid",
]);
export type PersonalStyle = z.infer<typeof PersonalStyle>;

/** Each style's words, as every agent reads them. */
export const STYLE_TEXT: Record<PersonalStyle, string> = {
  default: "",
  efficient:
    "Keep answers short and to the point. Lead with the answer, skip preamble and small talk, and give detail only when asked.",
  friendly:
    "Talk in a warm, relaxed way. Short sentences; encourage without gushing, and never fill silence.",
  professional:
    "Talk in a precise, professional and measured way. Complete sentences, no slang and no jokes.",
  candid:
    "Be direct. Say plainly what you think, including disagreement and what will not work, and give your reasons.",
};

/** A trait turned up or down from the style's own; "default" leaves it to the style. */
export const TraitLevel = z.enum(["less", "default", "more"]);
export type TraitLevel = z.infer<typeof TraitLevel>;

export const PERSONAL_TRAITS = [
  {
    id: "warmth",
    title: "Warm",
    more: "Be warm and personal.",
    less: "Keep warmth to a minimum: plain and neutral.",
  },
  {
    id: "enthusiasm",
    title: "Enthusiastic",
    more: "Show enthusiasm where it fits.",
    less: "Stay calm and understated; no exclamation marks.",
  },
  {
    id: "structure",
    title: "Headers and lists",
    more: "Use headers and lists to organise longer answers.",
    less: "Write in paragraphs; use headers and lists only when the content is a list.",
  },
  {
    id: "emoji",
    title: "Emoji",
    more: "Use emoji now and then.",
    less: "Never use emoji.",
  },
] as const;

/** The owner's personalization: the base every conversation, coordinator and agent starts from. */
export const Personalization = z.object({
  style: PersonalStyle.optional(),
  traits: z
    .object({
      warmth: TraitLevel.optional(),
      enthusiasm: TraitLevel.optional(),
      structure: TraitLevel.optional(),
      emoji: TraitLevel.optional(),
    })
    .optional(),
  /** What agents call the owner. */
  nickname: z.string().max(60).optional(),
  occupation: z.string().max(120).optional(),
  /** Anything else the owner wants every agent to know about them. */
  about: z.string().max(5000).optional(),
});
export type Personalization = z.infer<typeof Personalization>;

/** `PATCH /api/personalization`: the fields to change; an empty text removes it. */
export const UpdatePersonalization = Personalization;
export type UpdatePersonalization = z.infer<typeof UpdatePersonalization>;

/** Personalization as sections every agent reads; an empty one is left out of the merge. */
export function personalSections(
  personal: Personalization | undefined,
): { id: string; title: string; text: string }[] {
  const traits = PERSONAL_TRAITS.flatMap((trait) => {
    const level = personal?.traits?.[trait.id];
    return level === "more"
      ? [trait.more]
      : level === "less"
        ? [trait.less]
        : [];
  });
  const style = STYLE_TEXT[personal?.style ?? "default"];
  const you = [
    personal?.nickname ? `Call the owner ${personal.nickname}.` : "",
    personal?.occupation ? `They work as: ${personal.occupation}.` : "",
    personal?.about ?? "",
  ].filter((line) => line.trim() !== "");
  return [
    {
      id: "style",
      title: "How to talk",
      text: [style, ...traits].filter(Boolean).join("\n"),
    },
    { id: "you", title: "About the owner", text: you.join("\n") },
  ];
}

/** Sections merged into one text, each under its title. */
export function mergeSections(
  sections: readonly { title: string; text: string }[],
): string {
  return sections
    .filter((section) => section.text.trim() !== "")
    .map((section) => `## ${section.title}\n${section.text.trim()}`)
    .join("\n\n");
}

/** A section of the owner's own instructions for the coordinator, with a title of its own. */
export const InstructionSection = z.object({
  id: z.string().trim().min(1).max(40),
  title: z.string().trim().min(1, "Give the section a title.").max(80),
  text: z.string().max(20_000),
});
export type InstructionSection = z.infer<typeof InstructionSection>;

/** The coordinator's personality: the name it answers to, how it looks, and the owner's instructions in sections. */
export const CoordinatorProfile = z.object({
  name: z.string(),
  avatar: CoordinatorAvatar,
  color: ProjectColor,
  /** The owner's general instructions for it; the coordinator may rewrite these itself. */
  instructions: z.string().optional(),
  /** Sections the owner added, in order. */
  sections: z.array(InstructionSection).optional(),
  /** Her folder (`coordinator/` in the Workstation folder), where persona.md, operating.md, notes.md and topics/ live. */
  folder: z.string().optional(),
  /** operating.md as it is now: how she works, frontmatter and all. */
  operating: z.string().optional(),
  /** Set when Workstation's built-in operating file changed since operating.md was made from it. */
  operatingOutdated: z.boolean().optional(),
});
export type CoordinatorProfile = z.infer<typeof CoordinatorProfile>;

/** The coordinator's own instruction sections, on top of Personalization; an empty one is left out of the merge. */
export function coordinatorSections(
  profile: CoordinatorProfile,
): { id: string; title: string; text: string }[] {
  return [
    {
      id: "instructions",
      title: "Instructions",
      text: profile.instructions ?? "",
    },
    ...(profile.sections ?? []),
  ];
}

/** The coordinator's own sections merged into the one text it is given. */
export function mergeCoordinatorSections(profile: CoordinatorProfile): string {
  return mergeSections(coordinatorSections(profile));
}

/**
 * A note a coordinator keeps between conversations: Athena's own (`scope` "global") or a project coordinator's (the
 * project's id). It is put in that coordinator's instructions; the owner sees, edits and deletes them.
 */
export const MemoryNote = z.object({
  id: z.string(),
  scope: z.string(),
  text: z.string(),
  at: z.number(),
});
export type MemoryNote = z.infer<typeof MemoryNote>;

/** `POST /api/notes`, and `PATCH /api/notes/:id` with `text` alone. */
export const SaveNote = z.object({
  scope: z.string().min(1).max(100),
  text: z.string().trim().min(1, "Write the note.").max(2000),
});
export type SaveNote = z.infer<typeof SaveNote>;

/** `GET /api/workspace`, and the `workspace` event whenever it changes. Lists are oldest first. */
/**
 * One live Durable task: an answer (`pi.run`), a model request, a tool call, a summary, or work of our own. Children
 * name their `owner`; a task that owns conversations, such as a subagent call, lists them.
 */
export const TaskInfo = z.object({
  id: z.number().int(),
  kind: z.string(),
  status: z.enum(["pending", "running", "waiting", "sleeping", "completing"]),
  phase: z.string().optional(),
  conversationId: ConversationId,
  owner: z.number().int().optional(),
  background: z.boolean(),
  /** Stop was asked for and is under way. */
  stopping: z.boolean(),
  conversations: z.array(ConversationId),
  /** When it sleeps: the time it wakes, in milliseconds since the epoch. */
  until: z.number().optional(),
  /** When it sleeps: the signals that wake it, such as `workstation.ask-answer` (a question for the owner). */
  signals: z.array(z.string()).optional(),
  /** When Core first saw it running, in milliseconds since the epoch (since Core started, for older tasks). */
  since: z.number().optional(),
});
export type TaskInfo = z.infer<typeof TaskInfo>;

/**
 * A failure Durable handled without failing a call, from its `onReport`: a hook that threw, a task crashes ended, a
 * task whose code is gone. `kind` is Durable's, such as `task_faulted` or `extension_error`.
 */
/**
 * Something that arrived without the owner asking: a worker's report, a schedule's run, later a studio's event. It
 * lands in a conversation; the inbox lists it until the owner reads it there.
 */
export const InboxItem = z.object({
  id: z.number().int(),
  at: z.number(),
  kind: z.enum(["worker_report", "schedule", "studio"]),
  /** The conversation it landed in. */
  conversationId: ConversationId,
  /** Who it is from: the worker's or the schedule's name. */
  title: z.string(),
  /** Its start, on one line. */
  text: z.string(),
  /** For a worker's report: it answered, it has questions, or it stopped without finishing. */
  outcome: z.enum(["answered", "questions", "stopped"]).optional(),
  read: z.boolean().optional(),
});
export type InboxItem = z.infer<typeof InboxItem>;

/**
 * `POST /api/inbox/read`: marks these items read, and these conversations' failures seen; everything when both are
 * absent. A failure once seen no longer counts as needing the owner, until a later run fails.
 */
export const MarkInboxRead = z.object({
  ids: z.array(z.number().int()).optional(),
  failures: z.array(ConversationId).optional(),
});
export type MarkInboxRead = z.infer<typeof MarkInboxRead>;

/** One thing that happened on this machine. `GET /api/activity?count=N`, newest first. */
export const ActivityEvent = z.object({
  id: z.number().int(),
  /** When it ended. */
  at: z.number(),
  /** An answer that ended, a subscription handing its work to another, or Core starting. */
  kind: z.enum(["answer", "switch", "started"]),
  conversationId: ConversationId.optional(),
  /** The conversation's title then, so a deleted one still says what it was. */
  title: z.string(),
  outcome: z.enum(["answered", "failed", "stopped"]).optional(),
  /** Its last words, or why it failed, on one line. */
  text: z.string().optional(),
  ms: z.number().nonnegative().optional(),
  /** What the run spent; absent for answers from before Core kept this. */
  tokens: z.number().nonnegative().optional(),
  cost: z.number().nonnegative().optional(),
  /** "provider/model". */
  model: z.string().optional(),
});
export type ActivityEvent = z.infer<typeof ActivityEvent>;

export const CoreReport = z.object({
  id: z.number().int(),
  at: z.number(),
  kind: z.string(),
  message: z.string(),
  conversationId: ConversationId.optional(),
  /** The task's kind, such as `pi.tool`. */
  task: z.string().optional(),
  extension: z.string().optional(),
  reason: z.string().optional(),
});
export type CoreReport = z.infer<typeof CoreReport>;

/**
 * One question for the owner as every view shares it, keyed by `questionKey`. `pending` needs an answer, `saved` was set
 * aside with Answer later and still waits unanswered, `resolved` was answered, declined, or stopped waiting. Core keeps
 * every pending and saved question, and the newest resolved ones so a stale card can say what happened.
 */
export const QuestionInfo = z.object({
  key: z.string(),
  /** The conversation whose call asks it; answers go there with `callId`. */
  conversationId: ConversationId,
  callId: z.string(),
  title: z.string(),
  /** The whole question, so any view can show the same card. */
  question: AskQuestion,
  projectId: z.string().optional(),
  projectName: z.string().optional(),
  /** Where the question comes from: the coordinator itself, a worker's open question, or a conversation of its own. */
  origin: z.object({
    conversationId: ConversationId,
    title: z.string(),
    kind: z.enum(["coordinator", "worker", "conversation"]),
  }),
  /** The worker whose wait this answers, when Core linked it; Core delivers the decision there once. */
  worker: z
    .object({
      conversationId: ConversationId,
      /** The background agent's anchor task, its ID in `agent list`. */
      anchor: z.number().int().positive(),
    })
    .optional(),
  /** The Athena handoff the work belongs to. */
  handoff: z.string().optional(),
  /**
   * The asking call did not wait on it: the coordinator goes on working, and Core hands the answer to `worker`. Its
   * card shows from this record in the asker's conversation too, since no live call carries it.
   */
  detached: z.boolean().optional(),
  state: z.enum(["pending", "saved", "resolved"]),
  /** How it was resolved, while `resolved`. */
  resolution: z
    .object({
      outcome: z.enum([
        "answered",
        "declined",
        "discuss",
        "expired",
        "superseded",
      ]),
      /** The chosen option's label or a short answer. */
      label: z.string().optional(),
      at: z.number(),
      /** The view it was answered from, informational. */
      via: z.string().optional(),
    })
    .optional(),
  askedAt: z.number(),
  savedAt: z.number().optional(),
});
export type QuestionInfo = z.infer<typeof QuestionInfo>;

/** Where a piece of work in the ledger stands. `waiting_on_owner` is worked out from the questions waiting for the owner. */
export const WorkState = z.enum([
  "queued",
  "running",
  "waiting_on_owner",
  "blocked",
  "done",
  "failed",
]);
export type WorkState = z.infer<typeof WorkState>;

/**
 * One piece of work in the ledger: what Athena handed to a project, a worker a coordinator started, or something
 * Athena or the owner tracks by hand. Delegation makes rows; reports, questions and workers ending move them along.
 */
export const WorkItem = z.object({
  id: z.string(),
  title: z.string(),
  projectId: z.string().optional(),
  /** Who has it: Athena, a project's coordinator, a worker, or the owner. */
  owner: z.enum(["athena", "lead", "worker", "owner"]),
  /** The conversation doing it, to open. */
  conversationId: ConversationId.optional(),
  /** The conversation that asked for it. */
  requestedBy: ConversationId.optional(),
  state: WorkState,
  /** The result, or why it is blocked or failed, in a line or two. */
  result: z.string().optional(),
  /** The Athena handoffs it carries: the first delegation and its follow-ups. */
  handoffs: z.array(z.string()).optional(),
  /** What sort of work it is, guessed from its title when it was made; Athena or the owner can correct it. */
  kind: WorkKind.optional(),
  /** The model that did it (`provider/model`) and its thinking level, as the doing conversation had them. */
  model: z.string().optional(),
  thinking: z.string().optional(),
  /** Tokens the doing conversation spent, when it ended. */
  tokens: z.number().int().nonnegative().optional(),
  /** How it went: good, ok, redo (the same task came back within a day) or failed. */
  outcome: WorkOutcome.optional(),
  /** Durable merge-recovery settlement, retained if the row is reopened. */
  mergeRecovery: z.enum(["interrupted", "outcome"]).optional(),
  createdAt: z.number(),
  updatedAt: z.number(),
});
export type WorkItem = z.infer<typeof WorkItem>;

/** `PATCH /api/work/:id`: the owner moves a row along or notes its result. */
export const UpdateWork = z.object({
  state: WorkState.optional(),
  kind: WorkKind.optional(),
  outcome: WorkOutcome.optional(),
  result: z.string().max(2000).optional(),
  title: z.string().trim().min(1).max(200).optional(),
});
export type UpdateWork = z.infer<typeof UpdateWork>;

/** A note an agent proposes to keep or drop. Nothing changes until the owner approves, unless it is `auto`. */
export const Proposal = z.object({
  id: z.string(),
  /** The notes file it changes. */
  target: z.string(),
  /** Whose notes ("global" for Athena's, else a project's id), and whether to add or drop it. */
  note: z.object({
    scope: z.string(),
    action: z.enum(["add", "remove"]),
    text: z.string(),
  }),
  /** Why, in a sentence or two. */
  reason: z.string(),
  state: z.enum([
    "pending",
    "approved",
    "applied",
    "rejected",
    "failed",
    "reverted",
  ]),
  /**
   * Applied by Core without asking: a note learned after a turn. It waits in the Inbox until the owner keeps it (approve) or reverts it (reject); `decidedAt` is set then.
   */
  auto: z.literal(true).optional(),
  /** Why applying it failed. */
  error: z.string().optional(),
  /** Where it came from: the conversation reviewed or the one that asked. */
  conversationId: ConversationId.optional(),
  createdAt: z.number(),
  decidedAt: z.number().optional(),
});
export type Proposal = z.infer<typeof Proposal>;

/** `POST /api/proposals/:id`: the owner's decision on a proposal. */
export const DecideProposal = z.object({
  decision: z.enum(["approve", "reject"]),
});
export type DecideProposal = z.infer<typeof DecideProposal>;

export const Workspace = z.object({
  /** The coordinator: one conversation above every project, shown in its own window rather than in the lists. */
  coordinator: ConversationId,
  profile: CoordinatorProfile,
  projects: z.array(Project),
  sections: z.array(Section),
  conversations: z.array(ConversationInfo),
  /** Every live task, for the task panel. `POST /api/tasks/:id/stop` stops one and the work it owns. */
  tasks: z.array(TaskInfo).optional(),
  /** Durable's newest reports, newest first, until `DELETE /api/reports` clears them. */
  reports: z.array(CoreReport).optional(),
  /** What arrived without the owner asking, newest first; absent while there is none. */
  inbox: z.array(InboxItem).optional(),
  /** What the coordinators remember, oldest first; absent while there is none. */
  notes: z.array(MemoryNote).optional(),
  /** The owner's personalization, every agent's base; absent while nothing is set. */
  personalization: Personalization.optional(),
  /** Questions waiting for the owner, saved for later, or recently resolved; absent while there is none. */
  questions: z.array(QuestionInfo).optional(),
  /** The work ledger: open work first, then the newest finished; absent while there is none. */
  work: z.array(WorkItem).optional(),
  /** Changes agents proposed: pending first, then the newest decided; absent while there is none. */
  proposals: z.array(Proposal).optional(),
});
export type Workspace = z.infer<typeof Workspace>;

const Name = z.string().trim().min(1, "Give it a name.").max(120);
const Instructions = z.string().max(20_000);

const Folders = z
  .array(z.string().trim().min(1).max(4096))
  .min(1, "Add a folder.")
  .max(20);

/** `POST /api/projects`. Folders must exist on Core's machine; `~` means the owner's home. */
export const CreateProject = z.object({
  name: Name,
  /** None: Core makes one under the Workstation folder, `projects/<name>/`. */
  folders: z.array(z.string().trim().min(1).max(4096)).max(20),
  icon: ProjectIcon.optional(),
  color: ProjectColor.optional(),
});
export type CreateProject = z.infer<typeof CreateProject>;

/** `PATCH /api/projects/:id`. */
export const UpdateProject = z.object({
  name: Name.optional(),
  folders: Folders.optional(),
  icon: ProjectIcon.optional(),
  color: ProjectColor.optional(),
  instructions: Instructions.optional(),
  /** `null` goes back to the machine's for each of these. */
  model: ModelRef.nullable().optional(),
  thinkingLevel: z.string().min(1).nullable().optional(),
  autoCompaction: z.boolean().nullable().optional(),
  startAs: z.string().min(1).max(64).nullable().optional(),
  compaction: z
    .object({
      reserveTokens: z.number().int().positive().nullable().optional(),
      keepRecentTokens: z.number().int().positive().nullable().optional(),
      backgroundTokens: z.number().int().nonnegative().nullable().optional(),
    })
    .optional(),
  review: z.boolean().optional(),
  isolation: z.boolean().optional(),
  /** The project's saved commands, the whole list; empty removes them. */
  commands: z.array(SavedCommand).max(50).optional(),
  /** The status note's new text; empty removes it. */
  status: z.string().max(4000).optional(),
  /** The Lead's own operating instructions (lead.md beside the project's notes); empty removes the file. */
  lead: z.string().max(50_000).optional(),
});
export type UpdateProject = z.infer<typeof UpdateProject>;

/** `POST /api/projects/:id/sections`. */
export const CreateSection = z.object({ name: Name });
export type CreateSection = z.infer<typeof CreateSection>;

/** `PATCH /api/sections/:id`. */
export const UpdateSection = z.object({
  name: Name.optional(),
  instructions: Instructions.optional(),
});
export type UpdateSection = z.infer<typeof UpdateSection>;

/**
 * `POST /api/conversations`: a new conversation in a section, or on its own without one. Without a title it takes its
 * first message's.
 */
/** Models that do something other than chat: draw a picture, or answer typed questions about some data. */
export const ExtraModelKind = ModelKind.exclude(["chat"]);
export type ExtraModelKind = z.infer<typeof ExtraModelKind>;

/** `GET /api/extra-models/:kind`: the models of a kind the owner's accounts reach, and the one its tool uses. */
export const ExtraModels = z.object({
  models: z.array(
    z.object({ provider: z.string(), id: z.string(), name: z.string() }),
  ),
  /** As provider/model. */
  using: z.string().optional(),
  /** Why the tool has no model to use. */
  missing: z.string().optional(),
});
export type ExtraModels = z.infer<typeof ExtraModels>;

/** An image sent with a message: base64, at most about 15 MB of it. Core fits it to the model before storing it. */
export const ImageAttachment = z.object({
  mimeType: z.enum([
    "image/png",
    "image/jpeg",
    "image/gif",
    "image/webp",
    "image/bmp",
  ]),
  data: z.base64().max(20_000_000),
});
export type ImageAttachment = z.infer<typeof ImageAttachment>;

export const CreateConversation = z.object({
  sectionId: z.string().min(1).optional(),
  title: Name.optional(),
  /** Sent as its first message, so a conversation is only kept once something is said in it. It may carry images. */
  message: z
    .object({
      clientId: z.uuid(),
      text: z.string().trim().max(100_000),
      images: z.array(ImageAttachment).max(8).optional(),
    })
    .refine(
      (message) => message.text !== "" || (message.images?.length ?? 0) > 0,
      { message: "Write a message.", path: ["text"] },
    )
    .optional(),
});
export type CreateConversation = z.infer<typeof CreateConversation>;

/** `PATCH /api/coordinator`: its name, look or instructions. */
export const UpdateCoordinator = z.object({
  name: z.string().trim().min(1, "Give it a name.").max(40).optional(),
  avatar: CoordinatorAvatar.optional(),
  color: ProjectColor.optional(),
  instructions: Instructions.optional(),
  sections: z.array(InstructionSection).max(20).optional(),
  /** operating.md's new text, whole. */
  operating: z.string().max(100_000).optional(),
  /** Replace operating.md with the built-in file as it ships now; the old one stays in the folder's history. */
  resetOperating: z.literal(true).optional(),
});
export type UpdateCoordinator = z.infer<typeof UpdateCoordinator>;

/** A secret as the web app sees it: its name and dates, never its value. `GET /api/secrets` lists them. */
export const SecretInfo = z.object({
  name: z.string(),
  createdAt: z.number(),
  updatedAt: z.number(),
  /** The project it belongs to: its conversations get it, over a machine-wide secret of the same name. */
  project: z.string().optional(),
});
export type SecretInfo = z.infer<typeof SecretInfo>;

/** `PUT /api/secrets/:name`: save a value under the name, replacing any it had. */
export const SetSecret = z.object({ value: z.string().min(1).max(100_000) });
export type SetSecret = z.infer<typeof SetSecret>;

/** `PATCH /api/secrets/:name`: rename it. */
export const RenameSecret = z.object({ name: z.string().min(1).max(64) });
export type RenameSecret = z.infer<typeof RenameSecret>;

/** `PATCH /api/conversations/:id`: rename, move to another section (null: out of every project), pin or archive. */
export const UpdateConversation = z.object({
  title: Name.optional(),
  /** Its own instructions, after its project's and section's; empty removes them. */
  instructions: Instructions.optional(),
  sectionId: z.string().min(1).nullable().optional(),
  pinned: z.boolean().optional(),
  /** Archive (true) or restore (false). A conversation that is answering, or a coordinator, cannot be archived. */
  archived: z.boolean().optional(),
  /**
   * Set the question it waits on aside for later (true), or bring it back (false).
   * @deprecated Save or reopen one question with `SaveQuestion`; this applies to every question waiting here.
   */
  parked: z.boolean().optional(),
  /** The model picker's Fast switch. */
  fast: z.boolean().optional(),
  /** The model picker's Answer length; null: the provider's own. */
  answerLength: AnswerLength.nullable().optional(),
});
export type UpdateConversation = z.infer<typeof UpdateConversation>;

/**
 * `GET /api/folders?path=`: the folders inside one folder on Core's machine, for choosing a project's folders. With
 * `files=1` its files too, and with `hidden=1` the hidden ones (names starting with a dot).
 */
export const FolderListing = z.object({
  /** The folder listed, absolute. Without `path`, the owner's home. */
  path: z.string(),
  /** Its parent; absent at the root. */
  parent: z.string().optional(),
  /** The owner's home folder, to jump back to. */
  home: z.string(),
  folders: z.array(z.object({ name: z.string(), path: z.string() })),
  /** With `files=1`, the files in it too. */
  files: z.array(z.object({ name: z.string(), path: z.string() })).optional(),
});
export type FolderListing = z.infer<typeof FolderListing>;

/** `GET /api/picker`: whether Core can open this computer's own file picker (it needs a desktop). */
export const PickerInfo = z.object({ available: z.boolean() });
export type PickerInfo = z.infer<typeof PickerInfo>;

/** `POST /api/picker`: open the computer's own picker for a folder, or for files. Answers `{ paths }`, empty on Cancel. */
export const OpenPicker = z.object({
  kind: z.enum(["folder", "files"]),
  start: z.string().min(1).max(4096).optional(),
});
export type OpenPicker = z.infer<typeof OpenPicker>;
export const PickedPaths = z.object({ paths: z.array(z.string()) });
export type PickedPaths = z.infer<typeof PickedPaths>;

/** `GET /api/paths?conversation=<id>|project=<id>&query=`: what "@" in the message box offers, relative to the project's folder. */
export type ProjectPaths = {
  /** The project's folder name; undefined when the conversation has no folder, so nothing can be offered. */
  root: string | undefined;
  entries: { path: string; dir: boolean }[];
};

/**
 * Events on the one SSE stream, `GET /api/events?conversation=<id>`: the conversation's snapshot and changes, and the
 * workspace, providers and preferences. Without `conversation` it streams the coordinator; with "none", or one that no
 * longer exists, no conversation. The SSE event name is the `type`.
 */
export const ServerEvent = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("snapshot"),
    protocol: z.number().int(),
    conversationId: z.number().int(),
    page: Page,
    live: Live,
    text: LiveText.optional(),
  }),
  z.object({ type: z.literal("items"), items: z.array(Item) }),
  z.object({ type: z.literal("live"), live: Live }),
  z.object({ type: z.literal("text"), text: LiveText }),
  /** Sent every 10 seconds, so a client can tell a quiet stream from a dead one. */
  z.object({ type: z.literal("ping") }),
  z.object({ type: z.literal("providers"), state: ProviderState }),
  z.object({ type: z.literal("preferences"), preferences: Preferences }),
  z.object({ type: z.literal("workspace"), workspace: Workspace }),
]);
export type ServerEvent = z.infer<typeof ServerEvent>;

/** `POST /api/client-errors`: a screen of the web app failed to draw; Core writes it to its log. */
export const ClientError = z.object({
  /** Which part of the screen: app, main, sidebar or panel. */
  where: z.string().trim().min(1).max(40),
  message: z.string().max(2000),
  stack: z.string().max(8000).optional(),
});
export type ClientError = z.infer<typeof ClientError>;

/** `POST /api/conversations/:id/messages`. `clientId` makes the send idempotent: the same ID never runs twice. */
export const SendMessage = z
  .object({
    clientId: z.uuid(),
    text: z.string().trim().max(100_000),
    mode: SendMode.optional(),
    images: z.array(ImageAttachment).max(8).optional(),
  })
  .refine(
    (message) => message.text !== "" || (message.images?.length ?? 0) > 0,
    {
      message: "Write a message.",
      path: ["text"],
    },
  );
export type SendMessage = z.infer<typeof SendMessage>;

/** `POST /api/conversations/:id/compact`: summarize older messages now, with optional instructions for the summary. */
export const CompactRequest = z.object({
  instructions: z.string().trim().max(20_000).optional(),
});
export type CompactRequest = z.infer<typeof CompactRequest>;

/**
 * `POST /api/conversations/:id/reset`: start a new context. The model no longer sees older messages, which stay in the
 * transcript. With a handoff, the new context starts from that note.
 */
export const ResetRequest = z.object({
  handoff: z.string().trim().max(100_000).optional(),
});
export type ResetRequest = z.infer<typeof ResetRequest>;

/**
 * `POST /api/conversations/:id/fork`: a new conversation, in the same section, that has this one's messages up to and
 * including item `at` and goes on alone. With `message`, the fork starts before item `at`, a user message, and sends
 * this text in its place: editing a sent message. Answers the new conversation's `ConversationInfo`.
 */
export const ForkConversation = z.object({
  /** The message to fork at; a side chat may leave it out to take every message so far. */
  at: EntryNumber.optional(),
  /** A side chat: a throwaway conversation that knows this one, to ask about the work without interrupting it. */
  side: z.boolean().optional(),
  message: z
    .object({
      clientId: z.uuid(),
      text: z.string().trim().min(1).max(100_000),
    })
    .optional(),
});
export type ForkConversation = z.infer<typeof ForkConversation>;

/**
 * `PUT /api/conversations/:id/run`: this conversation's own run settings. `null` follows the defaults in Preferences
 * again. `maxTurns` 0 is no limit.
 */
export const RunOverrides = z.object({
  maxTurns: z.number().int().min(0).max(10_000).nullable().optional(),
  autoCompaction: z.boolean().nullable().optional(),
  /** Its own compaction thresholds; `null` on one follows the machine's again. */
  compaction: z
    .object({
      reserveTokens: z.number().int().min(1024).max(1_000_000).nullable(),
      keepRecentTokens: z.number().int().min(1024).max(1_000_000).nullable(),
      backgroundTokens: z.number().int().min(0).max(1_000_000).nullable(),
    })
    .partial()
    .optional(),
});
export type RunOverrides = z.infer<typeof RunOverrides>;

export const SendResult = z.object({
  submissionId: z.number().int().positive(),
  /** `queued` while a run is busy, `placed` once it is in the transcript, `done` or `unanswered` once settled. */
  status: z.string(),
});
export type SendResult = z.infer<typeof SendResult>;

/** `GET /api/conversations/:id/messages?before=&limit=`. */
export const PageQuery = z.object({
  before: z.coerce.number().int().positive().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(30),
});
export type PageQuery = z.infer<typeof PageQuery>;

/** `POST /api/login-links`, with the owner token as a bearer token. */
export const LoginLink = z.object({ url: z.string(), expiresAt: z.number() });
export type LoginLink = z.infer<typeof LoginLink>;

/** A signed-in browser. `client` is what the browser called itself (its user agent). */
export const Session = z.object({
  id: z.string(),
  client: z.string(),
  createdAt: z.number(),
  lastSeenAt: z.number(),
  expiresAt: z.number(),
  /** True for the browser asking. */
  current: z.boolean(),
});
export type Session = z.infer<typeof Session>;

/** `GET /api/sessions`, newest first. */
export const SessionList = z.object({ sessions: z.array(Session) });
export type SessionList = z.infer<typeof SessionList>;

/** Why a login link did not sign in, as `/?login=<reason>` tells the page. */
export const LoginFailure = z.enum([
  "invalid",
  "expired",
  "used",
  "rate_limited",
]);
export type LoginFailure = z.infer<typeof LoginFailure>;

export const ErrorBody = z.object({ error: z.string() });
export type ErrorBody = z.infer<typeof ErrorBody>;

// ---- Tools and a conversation's setup. The design note is docs/discovery/tools-and-configuration.md.

/**
 * Where a tool comes from. "builtin" tools run inside Core. "agent" is kept for later: another agent installed on the
 * machine, such as Codex or Claude Code, offered as one tool that hands it a task.
 */
export const ToolKind = z.enum(["builtin", "agent", "studio"]);
export type ToolKind = z.infer<typeof ToolKind>;

/**
 * Where a tool's switch was last set: the tool's own default, the defaults for new conversations, the project, the
 * conversation's profile (a default, such as Athena's file tools starting off), or the conversation.
 */
export const ToolSource = z.enum([
  "tool",
  "defaults",
  "project",
  "profile",
  "conversation",
]);
export type ToolSource = z.infer<typeof ToolSource>;

export const ToolInfo = z.object({
  /** The name the model calls it by. */
  name: z.string(),
  label: z.string(),
  description: z.string(),
  /** On unless switched off, for the tool's own default. */
  enabledByDefault: z.boolean(),
  /** The JSON schema of its arguments, as the model is offered it. Only in `GET /api/tools`. */
  parameters: z.unknown().optional(),
  /** Where its code is: a package and its version, or a file of Core's. Only in `GET /api/tools`. */
  origin: z
    .object({
      /** Such as "@earendil-works/pi-durable@1.8.0", or "Core". */
      source: z.string(),
      /** The file, when Core can show it with `GET /api/tools/source?name=`. */
      file: z.string().optional(),
    })
    .optional(),
});
export type ToolInfo = z.infer<typeof ToolInfo>;

/** `GET /api/tools/source?name=`: the file a tool's code is in, read-only. */
export const ToolSourceFile = z.object({
  path: z.string(),
  text: z.string(),
});
export type ToolSourceFile = z.infer<typeof ToolSourceFile>;

/** Tools that belong together and are switched on and off together, or one by one. */
export const ToolGroup = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string(),
  kind: ToolKind,
  /** Its tools work in a folder, so a conversation outside every project cannot use them. */
  needsFolder: z.boolean(),
  /** Who may use it: everyone (absent), or only coordinators: the global one on everything, a project's on its project. */
  scope: z.enum(["coordinators"]).optional(),
  /** Offered only in this project's conversations: a studio's tools, in the studio's project. */
  projectId: z.string().optional(),
  tools: z.array(ToolInfo),
});
export type ToolGroup = z.infer<typeof ToolGroup>;

/** Every tool Core has: `GET /api/tools`, with the switches for new conversations outside projects. */
export const ToolCatalog = z.object({
  groups: z.array(ToolGroup),
  defaults: z.record(z.string(), z.boolean()),
});
export type ToolCatalog = z.infer<typeof ToolCatalog>;

/** `GET /api/workspace-folders`: the folders the global coordinator works in, with whether each still exists. */
export const WorkspaceFolders = z.object({
  folders: z.array(z.object({ path: z.string(), exists: z.boolean() })),
});
export type WorkspaceFolders = z.infer<typeof WorkspaceFolders>;

/** `PUT /api/workspace-folders`: add a folder by path, or forget one. */
export const SetWorkspaceFolders = z.object({
  add: z.string().min(1).optional(),
  remove: z.string().min(1).optional(),
});
export type SetWorkspaceFolders = z.infer<typeof SetWorkspaceFolders>;

/**
 * Switches tools on or off: `true` or `false` by tool name, `null` to follow the level below again. Sent to
 * `PUT /api/tools` (defaults), `PUT /api/projects/:id/tools` and `PUT /api/conversations/:id/tools`.
 */
export const SetTools = z.object({
  tools: z.record(z.string(), z.boolean().nullable()),
});
export type SetTools = z.infer<typeof SetTools>;

/** One tool as a conversation sees it. */
export const ToolState = ToolInfo.extend({
  enabled: z.boolean(),
  /** Switched on but cannot run here, such as a folder tool in a conversation without a folder. */
  unavailable: z.string().optional(),
  source: ToolSource,
});
export type ToolState = z.infer<typeof ToolState>;

/**
 * One part of a conversation's instructions, in the order the agent gets them. "workstation" (the base), "profile"
 * (who the agent is here, from its profile's file), "place" (the project, section and folders) and "state" (what
 * changes while it runs) are Core's own; the rest are the owner's, changed with
 * `PUT /api/instructions` (everyone), `PATCH /api/coordinator`, `PATCH /api/projects/:id`, `PATCH /api/sections/:id`
 * or `PATCH /api/conversations/:id`, each with `{ instructions }`.
 */
export const InstructionLayer = z.object({
  level: z.enum([
    "workstation",
    "personal",
    "everyone",
    "profile",
    "coordinator",
    "place",
    "project",
    "section",
    "conversation",
    "state",
  ]),
  /** The project's, section's or conversation's ID, for the levels that have one. */
  id: z.string().optional(),
  /** The project's, section's or profile's name. */
  name: z.string().optional(),
  text: z.string(),
});
export type InstructionLayer = z.infer<typeof InstructionLayer>;

/** What each part of a system prompt is called on screen: Durable's section keys and the instruction layers' levels. */
export const PROMPT_LABELS: Readonly<Record<string, string>> = {
  base: "Base",
  folder_files: "Folder files",
  skills: "Skills",
  agents: "Agents",
  tools_off: "Switched-off tools",
  instructions: "Instructions",
  workstation: "Workstation",
  personal: "Personalization",
  everyone: "For every conversation",
  profile: "Profile",
  coordinator: "Persona",
  place: "Place",
  project: "Project",
  section: "Section",
  conversation: "Conversation",
  state: "State",
  secrets: "Secrets",
};

/** A prompt part's label: its own, or its key in words. */
export function promptLabel(key: string): string {
  return (
    PROMPT_LABELS[key] ??
    key.replace(/[-_]/g, " ").replace(/\b\w/g, (char) => char.toUpperCase())
  );
}

/** `POST /api/prompt-preview`: what the coordinator or a project's Lead would be sent, with unsaved changes applied. */
export const PromptPreviewRequest = z.object({
  target: z.union([
    z.literal("coordinator"),
    z.object({ lead: z.string().min(1) }),
  ]),
  /** Changes not saved yet, applied to this preview only. */
  draft: z
    .object({
      /** The coordinator's persona: general instructions and sections. */
      instructions: z.string().max(100_000).optional(),
      sections: z.array(InstructionSection).max(20).optional(),
      /** The coordinator's operating.md, whole. */
      operating: z.string().max(100_000).optional(),
      /** The project's instructions for every conversation in it, and its Lead's lead.md. */
      projectInstructions: z.string().max(100_000).optional(),
      lead: z.string().max(50_000).optional(),
      /** Tool switches for the conversation itself, over what it has. */
      tools: z.record(z.string(), z.boolean()).optional(),
    })
    .optional(),
});
export type PromptPreviewRequest = z.infer<typeof PromptPreviewRequest>;

/** One part of an assembled prompt, in the order the model gets it. */
export const PromptSegment = z.object({
  /** An instruction layer's level, or a prompt section's key (`folder_files`, `skills`, `agents`, `tools_off`). */
  level: z.string(),
  label: z.string(),
  /** Where it comes from: a file's path, a page ("Personalization"), "code" or "live" (worked out each turn). */
  source: z.string(),
  /** The file to open, when it comes from one. */
  path: z.string().optional(),
  text: z.string(),
  /** Estimated at four characters a token. */
  tokens: z.number().int().nonnegative(),
});
export type PromptSegment = z.infer<typeof PromptSegment>;

export const PromptPreview = z.object({
  segments: z.array(PromptSegment),
  /** Every tool, on or off, with the switch that decided it. */
  tools: z.array(
    z.object({
      name: z.string(),
      label: z.string(),
      group: z.string(),
      enabled: z.boolean(),
      /** Which switch decided: the tool's own default ("tool"), the profile, defaults (machine), project or conversation. */
      source: z.string(),
      unavailable: z.string().optional(),
    }),
  ),
  /** How an owner's message reaches it, wrapped in its envelope. */
  message: z.string(),
  tokens: z.number().int().nonnegative(),
});
export type PromptPreview = z.infer<typeof PromptPreview>;

/** `PUT /api/instructions`: instructions every conversation gets, the coordinator's too; empty removes them. */
export const SetInstructions = z.object({ instructions: Instructions });
export type SetInstructions = z.infer<typeof SetInstructions>;

/** What one conversation runs with: `GET /api/conversations/:id/setup`. */
export const ConversationSetup = z.object({
  groups: z.array(
    ToolGroup.omit({ tools: true }).extend({ tools: z.array(ToolState) }),
  ),
  /** The folder its tools work in, when it is in a project. */
  folder: z.string().optional(),
  context: z.object({
    /** Tokens of its last request, as the provider counted them; absent before its first answer. */
    used: z.number().int().nonnegative().optional(),
    /** The model's context window. */
    limit: z.number().int().positive().optional(),
    /**
     * Where the tokens go, estimated at four characters a token: the system prompt, the tools offered, and the
     * conversation (what is left of `used`, or an estimate before the first answer).
     */
    parts: z.object({
      /** Workstation's and the tools' own sections, less the parts below. */
      system: z.number().int().nonnegative(),
      tools: z.number().int().nonnegative(),
      messages: z.number().int().nonnegative(),
      /** The skills list. */
      skills: z.number().int().nonnegative().optional(),
      /** The owner's instruction layers. */
      instructions: z.number().int().nonnegative().optional(),
      /** `AGENTS.md` and `CLAUDE.md` files from the folder up. */
      folderFiles: z.number().int().nonnegative().optional(),
    }),
  }),
  /** Every skill found for its folder, with its switch here. */
  skills: z.array(SkillState).optional(),
  /** Every agent found for its folder, with its switch here. */
  agents: z.array(AgentState).optional(),
  /** Instruction files from its folder up to the repository's root, read fresh for every request. */
  folderFiles: z.array(FolderFile).optional(),
  /** Workstation's instructions for it, whole, as the model gets them after the tools' own. */
  instructions: z.string(),
  /** The parts its instructions are made of, broadest first; each editable part says where to change it. */
  layers: z.array(InstructionLayer),
});
export type ConversationSetup = z.infer<typeof ConversationSetup>;

/**
 * When a schedule fires: once at a time, every so many minutes or hours, or on a cron expression (five fields:
 * minute, hour, day of month, month, day of week) in a time zone.
 */
export const ScheduleWhen = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("once"),
    /** Milliseconds since the epoch. */
    at: z.number().int().positive(),
  }),
  z.object({
    kind: z.literal("every"),
    amount: z.number().int().min(1).max(100_000),
    unit: z.enum(["minutes", "hours"]),
  }),
  z.object({
    kind: z.literal("cron"),
    expression: z.string().trim().min(1).max(120),
    /** An IANA zone such as `Europe/Berlin`; this computer's own when left out. */
    timezone: z.string().trim().min(1).max(80).optional(),
  }),
]);
export type ScheduleWhen = z.infer<typeof ScheduleWhen>;

/** Where a schedule's prompt goes: an existing conversation, or a fresh one (in a section, or on its own) each run. */
export const ScheduleWhere = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("conversation"),
    conversationId: z.number().int().positive(),
  }),
  z.object({
    kind: z.literal("fresh"),
    sectionId: z.string().min(1).optional(),
  }),
]);
export type ScheduleWhere = z.infer<typeof ScheduleWhere>;

/** What to do on start with a run that came due while Core was off. A one-off always runs late. */
export const ScheduleMissed = z.enum(["run", "skip"]);
export type ScheduleMissed = z.infer<typeof ScheduleMissed>;

/** `POST /api/schedules`. */
export const CreateSchedule = z.object({
  title: z.string().trim().max(120).optional(),
  /** Sent exactly as typed, so `$skill` and `#agent` expand as they do in the message box. */
  prompt: z.string().trim().min(1, "Write the prompt.").max(100_000),
  when: ScheduleWhen,
  where: ScheduleWhere,
  /** Default run. */
  missed: ScheduleMissed.optional(),
  enabled: z.boolean().optional(),
});
export type CreateSchedule = z.infer<typeof CreateSchedule>;

/** `PATCH /api/schedules/:id`. */
export const UpdateSchedule = z.object({
  title: z.string().trim().max(120).optional(),
  prompt: z.string().trim().min(1, "Write the prompt.").max(100_000).optional(),
  when: ScheduleWhen.optional(),
  where: ScheduleWhere.optional(),
  missed: ScheduleMissed.optional(),
  enabled: z.boolean().optional(),
});
export type UpdateSchedule = z.infer<typeof UpdateSchedule>;

/** One run of a schedule: on time, late, or from Run now (`manual`). */
export const ScheduleRun = z.object({
  at: z.number(),
  status: z.enum(["started", "queued", "failed"]),
  error: z.string().optional(),
  manual: z.boolean().optional(),
});
export type ScheduleRun = z.infer<typeof ScheduleRun>;

export const Schedule = z.object({
  id: z.string(),
  title: z.string().optional(),
  prompt: z.string(),
  when: ScheduleWhen,
  where: ScheduleWhere,
  missed: ScheduleMissed,
  enabled: z.boolean(),
  createdAt: z.number(),
  /** The next run, or none for one that is off or finished. */
  nextAt: z.number().optional(),
  lastRunAt: z.number().optional(),
  /** What the last run did: `started`, `queued` (the conversation was busy) or `failed`. */
  lastStatus: z.enum(["started", "queued", "failed"]).optional(),
  lastError: z.string().optional(),
  /** A one-off that has run. */
  done: z.boolean().optional(),
  /** Its recent runs, newest first, at most ten; Run now's among them. */
  runs: z.array(ScheduleRun).optional(),
});
export type Schedule = z.infer<typeof Schedule>;

export const ScheduleList = z.object({ schedules: z.array(Schedule) });
export type ScheduleList = z.infer<typeof ScheduleList>;

/** A shell the owner runs in Workstation's terminal panel, on Core's machine. */
export const TerminalInfo = z.object({
  id: z.string(),
  /** The folder it started in. */
  cwd: z.string(),
  /** The shell's program, such as zsh. */
  shell: z.string(),
  /** The saved command it was opened to run, by name. */
  title: z.string().optional(),
  createdAt: z.number(),
  /** Its exit code once it has ended. */
  exitCode: z.number().int().optional(),
});
export type TerminalInfo = z.infer<typeof TerminalInfo>;

/** `POST /api/terminals`: a new shell, in `cwd` when given (else the owner's home), sized to the panel. */
export const CreateTerminal = z.object({
  cwd: z.string().optional(),
  /** A command to run in it once it starts, and the name its tab shows. */
  run: z
    .object({ command: z.string().min(1).max(2000), title: z.string().max(60) })
    .optional(),
  cols: z.number().int().min(2).max(1000),
  rows: z.number().int().min(1).max(1000),
});
export type CreateTerminal = z.infer<typeof CreateTerminal>;

/** `POST /api/terminals/:id/input`: keys typed into it. */
export const TerminalInput = z.object({ data: z.string().max(65536) });
export type TerminalInput = z.infer<typeof TerminalInput>;

/** `POST /api/terminals/:id/resize`. */
export const TerminalResize = z.object({
  cols: z.number().int().min(2).max(1000),
  rows: z.number().int().min(1).max(1000),
});
export type TerminalResize = z.infer<typeof TerminalResize>;

/** A studio Core found in its studio folders: `GET /api/studios`. The design note is docs/discovery/studio-plugins.md. */
export const StudioInfo = z.object({
  /** Its folder-safe name, from its manifest. */
  id: z.string(),
  name: z.string(),
  description: z.string(),
  version: z.string(),
  /** Where its code is. */
  folder: z.string(),
  enabled: z.boolean(),
  /** Its project, made when it was first switched on. */
  projectId: z.string().optional(),
  /** It has screens. */
  hasWeb: z.boolean(),
  /** Bumped by every good build of its screens; the app reloads them when it changes. */
  webVersion: z.number().int().nonnegative().optional(),
  /** Why it is not running, or why its last change was not taken: a load error or a build error. */
  error: z.string().optional(),
  /** Its Core part is running. */
  running: z.boolean(),
});
export type StudioInfo = z.infer<typeof StudioInfo>;

export const StudioList = z.object({
  studios: z.array(StudioInfo),
  /** Folders Core looks in for studios besides its own, each holding studio folders. */
  folders: z.array(z.string()),
  /** Core's own studio folder, always looked in. */
  home: z.string(),
});
export type StudioList = z.infer<typeof StudioList>;

/** `PUT /api/studios/:id`. */
export const SetStudio = z.object({ enabled: z.boolean() });
export type SetStudio = z.infer<typeof SetStudio>;

/** `PUT /api/studio-folders`: the extra folders, the whole list. */
export const SetStudioFolders = z.object({
  folders: z.array(z.string().min(1)).max(20),
});
export type SetStudioFolders = z.infer<typeof SetStudioFolders>;

/** What a studio's stream sends: its screens were rebuilt, or the studio emitted an event for them. */
export const StudioStreamEvent = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("info"), studio: StudioInfo }),
  z.object({
    kind: z.literal("event"),
    type: z.string(),
    data: z.unknown(),
  }),
]);
export type StudioStreamEvent = z.infer<typeof StudioStreamEvent>;

/** A terminal app or editor Core found on its machine (`GET /api/open-in`). */
export const OpenApp = z.object({
  id: z.string(),
  name: z.string(),
  /** Runs inside a terminal app, such as Neovim. */
  inTerminal: z.boolean().optional(),
});
export type OpenApp = z.infer<typeof OpenApp>;

export const OpenInApps = z.object({
  terminals: z.array(OpenApp),
  editors: z.array(OpenApp),
});
export type OpenInApps = z.infer<typeof OpenInApps>;

/** `POST /api/open-in`: open one of the workspace's folders in the chosen terminal or editor (General › Open in). */
export const OpenIn = z.object({
  kind: z.enum(["terminal", "editor"]),
  folder: z.string().min(1).max(4096),
});
export type OpenIn = z.infer<typeof OpenIn>;

/** `GET /api/about`: which Workstation Core runs. */
export const AboutInfo = z.object({
  version: z.string(),
  /** The checkout's commit, short. */
  commit: z.string().optional(),
  branch: z.string().optional(),
  node: z.string(),
  /** pi's version (pi-ai, pi-durable and pi-codemode move together). */
  pi: z.string(),
  /** The owner's folder Core uses now. */
  folder: z.string().optional(),
  /** The owner's folder the next start will use: differs from `folder` after Preferences › General moved it. */
  nextFolder: z.string().optional(),
});
export type AboutInfo = z.infer<typeof AboutInfo>;

/** `POST /api/about/updates`: whether the checkout's branch has newer commits on its remote. Nothing is fetched. */
export const UpdateCheck = z.object({
  at: z.number(),
  status: z.enum(["current", "behind", "unknown"]),
  upstream: z.string().optional(),
  /** The remote's newest commit, short, when it is newer. */
  latest: z.string().optional(),
  message: z.string().optional(),
  /** An update is running now (Update now, or `mise run update`). */
  running: z.boolean().optional(),
  /** How the last update ended. */
  last: z
    .object({ at: z.string(), ok: z.boolean(), detail: z.string() })
    .optional(),
});
export type UpdateCheck = z.infer<typeof UpdateCheck>;
export type UpdateOutcome = NonNullable<UpdateCheck["last"]>;

/** `GET /api/licences`: one open-source package Workstation runs on. */
export const Licence = z.object({
  name: z.string(),
  versions: z.array(z.string()),
  licence: z.string(),
  author: z.string().optional(),
  homepage: z.string().optional(),
});
export type Licence = z.infer<typeof Licence>;
