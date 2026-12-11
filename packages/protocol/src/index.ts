// Messages between Core and its clients. Core validates what it receives with these schemas; the web app imports the
// types only. The design note is docs/discovery/first-slice-protocol.md.
import { z } from "zod";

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
  }),
  z.object({
    kind: z.literal("assistant"),
    id: EntryNumber,
    blocks: z.array(AssistantBlock),
    /** `stop`, `toolUse`, `length`, `error` or `aborted`, as the provider reported it. */
    stopReason: z.string(),
    error: z.string().optional(),
  }),
  z.object({
    kind: z.literal("toolResult"),
    id: EntryNumber,
    callId: z.string(),
    name: z.string(),
    isError: z.boolean(),
    output: Text,
  }),
  z.object({
    kind: z.literal("note"),
    id: EntryNumber,
    /** The Durable entry kind, such as `pi.reset` or `pi.compaction`. */
    entryKind: z.string(),
    text: z.string(),
  }),
]);
export type Item = z.infer<typeof Item>;

export const LiveTool = z.object({
  callId: z.string(),
  name: z.string(),
  status: z.enum(["pending", "running", "sleeping", "waiting", "done"]),
  /** The tail of the running output. */
  output: Text.optional(),
});
export type LiveTool = z.infer<typeof LiveTool>;

export const QueuedMessage = z.object({
  submissionId: z.number().int().positive(),
  text: z.string(),
  clientId: z.string().optional(),
});
export type QueuedMessage = z.infer<typeof QueuedMessage>;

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
  /** The stub model, which needs no connection. */
  builtin: z.boolean(),
});
export type ProviderInfo = z.infer<typeof ProviderInfo>;

export const ModelRef = z.object({
  provider: z.string().min(1),
  modelId: z.string().min(1),
});
export type ModelRef = z.infer<typeof ModelRef>;

/** `GET /api/providers/:id/models`. */
export const ModelInfo = z.object({
  id: z.string(),
  name: z.string(),
  reasoning: z.boolean(),
  contextWindow: z.number().optional(),
  images: z.boolean(),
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
  login: LoginState.optional(),
});
export type ProviderState = z.infer<typeof ProviderState>;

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
] as const;
export const ProjectIcon = z.enum(PROJECT_ICONS);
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
export const Project = z.object({
  id: z.string(),
  name: z.string(),
  icon: ProjectIcon,
  color: ProjectColor,
  /** Absolute paths on Core's machine, at least one. The first is where its agents start. */
  folders: z.array(z.string()).min(1),
  /** Added to every conversation's instructions in this project. */
  instructions: z.string().optional(),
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
  title: z.string(),
  createdAt: z.number(),
  /** The last time a message was sent in it. */
  updatedAt: z.number(),
  /** It is answering now. */
  busy: z.boolean(),
  /** The model this conversation answers with: its own, set when it was created from the default for new ones. */
  model: ModelRef,
  /** How hard its model thinks, clamped to `thinkingLevels`. */
  thinkingLevel: z.string(),
  /** The thinking levels its model supports, least first; just "off" for a model that does not think. */
  thinkingLevels: z.array(z.string()),
});
export type ConversationInfo = z.infer<typeof ConversationInfo>;

/** How the coordinator talks, like ChatGPT's base styles. "default" adds nothing to its instructions. */
/** The coordinator's avatar: the seed of a DiceBear "gaze" face, which the web app draws. The same seed is always the same face. */
export const CoordinatorAvatar = z.string().trim().min(1).max(40);
export type CoordinatorAvatar = z.infer<typeof CoordinatorAvatar>;

/** The coordinator's personality: the name it answers to, how it looks, and the owner's instructions. */
export const CoordinatorProfile = z.object({
  name: z.string(),
  avatar: CoordinatorAvatar,
  color: ProjectColor,
  /** Added to its instructions after its name. */
  instructions: z.string().optional(),
});
export type CoordinatorProfile = z.infer<typeof CoordinatorProfile>;

/** `GET /api/workspace`, and the `workspace` event whenever it changes. Lists are oldest first. */
export const Workspace = z.object({
  /** The coordinator: one conversation above every project, shown in its own window rather than in the lists. */
  coordinator: ConversationId,
  profile: CoordinatorProfile,
  projects: z.array(Project),
  sections: z.array(Section),
  conversations: z.array(ConversationInfo),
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
  folders: Folders,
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
export const CreateConversation = z.object({
  sectionId: z.string().min(1).optional(),
  title: Name.optional(),
  /** Sent as its first message, so a conversation is only kept once something is said in it. */
  message: z
    .object({
      clientId: z.uuid(),
      text: z.string().trim().min(1).max(100_000),
    })
    .optional(),
});
export type CreateConversation = z.infer<typeof CreateConversation>;

/** `PATCH /api/coordinator`: its name, look, tone or instructions. */
export const UpdateCoordinator = z.object({
  name: z.string().trim().min(1, "Give it a name.").max(40).optional(),
  avatar: CoordinatorAvatar.optional(),
  color: ProjectColor.optional(),
  instructions: Instructions.optional(),
});
export type UpdateCoordinator = z.infer<typeof UpdateCoordinator>;

/** `PATCH /api/conversations/:id`: rename, or move to another section (null: out of every project). */
export const UpdateConversation = z.object({
  title: Name.optional(),
  sectionId: z.string().min(1).nullable().optional(),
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

/** `POST /api/conversations/:id/messages`. `clientId` makes the send idempotent: the same ID never runs twice. */
export const SendMessage = z.object({
  clientId: z.uuid(),
  text: z.string().trim().min(1).max(100_000),
});
export type SendMessage = z.infer<typeof SendMessage>;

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
