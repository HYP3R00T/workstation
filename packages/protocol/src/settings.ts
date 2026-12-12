// Every preference, declared once. Core validates writes against these declarations and the web app draws the
// Preferences page from them. This file has no dependencies beyond ./themes.ts, so the web app can import it
// without Zod.
import { checkTheme, validAccent } from "./themes.ts";

/**
 * The Preferences categories, in order. `client` ones are about this client (a browser, later the desktop app)
 * and stay in it; `machine` ones are about one machine's Core and are stored there, so each machine has its own.
 */
export const PREFERENCE_TABS = [
  { id: "appearance", title: "Appearance", place: "client", group: "client" },
  { id: "keyboard", title: "Keyboard", place: "client", group: "client" },
  /** Shown under the coordinator's own name. */
  {
    id: "coordinator",
    title: "Coordinator",
    place: "machine",
    group: "agents",
  },
  {
    id: "providers",
    title: "Agents & Providers",
    place: "machine",
    group: "agents",
  },
  {
    id: "instructions",
    title: "Instructions",
    place: "machine",
    group: "agents",
  },
  { id: "agentdefs", title: "Agents", place: "machine", group: "agents" },
  { id: "skills", title: "Skills", place: "machine", group: "agents" },
  { id: "tools", title: "Tools", place: "machine", group: "agents" },
  { id: "hooks", title: "Hooks", place: "machine", group: "agents" },
  { id: "codemode", title: "Code mode", place: "machine", group: "agents" },
  { id: "context", title: "Context", place: "machine", group: "agents" },
  /** "advanced" is the General page of the machine. */
  { id: "advanced", title: "General", place: "machine", group: "machine" },
  {
    id: "account",
    title: "Signed-in browsers",
    place: "machine",
    group: "machine",
  },
  {
    id: "connection",
    title: "Reliability",
    place: "machine",
    group: "machine",
  },
] as const;
/** The nav's groups, by what the person is doing: this browser, shaping the agents, or running this machine. */
export const PREFERENCE_GROUPS = [
  { id: "client", title: "Client" },
  { id: "agents", title: "Agents" },
  { id: "machine", title: "Machine" },
] as const;
export type PreferenceTab = (typeof PREFERENCE_TABS)[number]["id"];

/**
 * Where a setting lives. `client` settings are about one client (a browser, later the desktop app): they stay in
 * it and never reach Core, so two browsers can look different. `machine` settings are about one machine's Core:
 * that Core keeps them, with revision checks, and each machine has its own. Narrower scopes (a studio, a
 * conversation) are planned within each.
 */
export type SettingPlace = "client" | "machine";

/**
 * How far a setting reaches, widest first (docs/discovery/scopes-and-settings.md). Run, turn and tool-call settings are
 * rules declared at a wider level that apply at that moment, not stores of their own.
 */
export type SettingScope =
  | "storage"
  | "backend"
  | "project"
  | "conversation"
  | "run"
  | "turn"
  | "call";
export const SCOPE_TITLES: Record<SettingScope, string> = {
  storage: "Storage",
  backend: "Machine",
  project: "Project",
  conversation: "Conversation",
  run: "Each answer",
  turn: "Each request",
  call: "Each tool call",
};

/** When a change takes effect. */
export type SettingApplies = "live" | "next-request" | "restart" | "creation";

type Base = {
  key: string;
  tab: PreferenceTab;
  title: string;
  description: string;
  place: SettingPlace;
  /** The levels that may set it, and the moments it applies to; absent: the machine (or this client) alone. */
  scopes?: readonly SettingScope[];
  /** When a change takes effect; absent: at once. */
  applies?: SettingApplies;
  /** Drawn by its own tab rather than as a plain row. */
  custom?: boolean;
};

export type SettingDefinition =
  | (Base & { type: "boolean"; default: boolean })
  | (Base & {
      type: "enum";
      default: string;
      options: readonly { value: string; label: string }[];
    })
  | (Base & { type: "stringList"; default: readonly string[] })
  | (Base & { type: "string"; default: string; maxLength: number })
  /** "theme", an accent from ACCENTS or "#rrggbb"; checked with validAccent from ./themes.ts. */
  | (Base & { type: "accent"; default: "theme" })
  /** Custom themes; checked with checkTheme from ./themes.ts. */
  | (Base & { type: "themes"; default: readonly [] });

export const SETTINGS = [
  {
    key: "appearance.theme",
    tab: "appearance",
    title: "Light or dark",
    description:
      "Always light, always dark, or the same as your system, each with its own theme.",
    place: "client",
    type: "enum",
    default: "system",
    options: [
      { value: "system", label: "Same as the system" },
      { value: "light", label: "Light" },
      { value: "dark", label: "Dark" },
    ],
    custom: true,
  },
  {
    key: "appearance.lightTheme",
    tab: "appearance",
    title: "Light theme",
    description: "The theme used when the window is light.",
    place: "client",
    type: "string",
    default: "workstation-light",
    maxLength: 100,
    custom: true,
  },
  {
    key: "appearance.darkTheme",
    tab: "appearance",
    title: "Dark theme",
    description: "The theme used when the window is dark.",
    place: "client",
    type: "string",
    default: "workstation-dark",
    maxLength: 100,
    custom: true,
  },
  {
    key: "appearance.accent",
    tab: "appearance",
    title: "Accent colour",
    description:
      "The colour of buttons, selections and focus rings, on every theme.",
    place: "client",
    type: "accent",
    default: "theme",
    custom: true,
  },
  {
    key: "appearance.customThemes",
    tab: "appearance",
    title: "Your themes",
    description: "Themes you made, duplicated or imported.",
    place: "client",
    type: "themes",
    default: [],
    custom: true,
  },
  {
    key: "chat.titleModel",
    tab: "providers",
    title: "Conversation titles",
    description:
      "Empty: a conversation is named after the start of its first message. Otherwise a provider/model, asked once, after the first message, for a short title.",
    place: "machine",
    scopes: ["backend"],
    applies: "next-request",
    type: "string",
    default: "",
    maxLength: 300,
    custom: true,
  },
  {
    key: "models.enabled",
    tab: "providers",
    title: "Models in the model picker",
    description:
      "The models the model picker offers, as provider/model, in the order it lists them. Connecting a provider adds none of them.",
    place: "machine",
    scopes: ["backend"],
    applies: "live",
    type: "stringList",
    default: [],
    custom: true,
  },
  {
    key: "agent.autoCompaction",
    tab: "context",
    title: "Summarize older messages automatically",
    description:
      "When a conversation's context fills up, older messages are summarized so it can go on. /compact works either way. A conversation's menu can change this for it alone.",
    place: "machine",
    scopes: ["backend", "conversation"],
    applies: "next-request",
    type: "boolean",
    default: true,
  },
  {
    key: "agent.compactionReserve",
    tab: "context",
    title: "Room kept for the answer",
    description:
      "Summarizing starts when the context is this close to the model's window.",
    place: "machine",
    scopes: ["backend", "conversation", "turn"],
    applies: "next-request",
    type: "enum",
    default: "16384",
    options: [
      { value: "8192", label: "8K tokens" },
      { value: "16384", label: "16K tokens" },
      { value: "32768", label: "32K tokens" },
      { value: "65536", label: "64K tokens" },
    ],
  },
  {
    key: "agent.compactionKeepRecent",
    tab: "context",
    title: "Recent messages kept word for word",
    description:
      "About this much of the latest context stays as it was; older messages become the summary.",
    place: "machine",
    scopes: ["backend", "conversation", "turn"],
    applies: "next-request",
    type: "enum",
    default: "20000",
    options: [
      { value: "10000", label: "10K tokens" },
      { value: "20000", label: "20K tokens" },
      { value: "40000", label: "40K tokens" },
      { value: "80000", label: "80K tokens" },
    ],
  },
  {
    key: "agent.compactionBackground",
    tab: "context",
    title: "Summarize ahead in the background",
    description:
      "Starts a summary this far before the limit while the conversation goes on, so it rarely has to wait.",
    place: "machine",
    scopes: ["backend", "conversation", "turn"],
    applies: "next-request",
    type: "enum",
    default: "32768",
    options: [
      { value: "0", label: "Off" },
      { value: "16384", label: "16K tokens" },
      { value: "32768", label: "32K tokens" },
      { value: "65536", label: "64K tokens" },
    ],
  },
  {
    key: "hooks.checksAfterEdits",
    tab: "hooks",
    title: "Check after edits",
    description:
      "When an answer changed files, runs its project's check command and sends failures back, up to 3 times. The command is set in each project.",
    place: "machine",
    scopes: ["backend", "run"],
    applies: "next-request",
    type: "boolean",
    default: true,
  },
  {
    key: "hooks.toolDescriptions",
    tab: "hooks",
    title: "Your tool descriptions",
    description:
      "Offers tools with the descriptions you wrote on the Tools page instead of their own.",
    place: "machine",
    scopes: ["backend", "call"],
    applies: "next-request",
    type: "boolean",
    default: true,
  },
  {
    key: "codemode.memoryLimit",
    tab: "codemode",
    title: "Memory per script",
    description: "A script that needs more fails with out of memory.",
    place: "machine",
    scopes: ["backend", "call"],
    applies: "restart",
    type: "enum",
    default: "256",
    options: [
      { value: "64", label: "64 MB" },
      { value: "128", label: "128 MB" },
      { value: "256", label: "256 MB" },
      { value: "512", label: "512 MB" },
      { value: "1024", label: "1 GB" },
    ],
  },
  {
    key: "codemode.timeout",
    tab: "codemode",
    title: "Time per script",
    description: "Including the tools it calls; a script can ask for its own.",
    place: "machine",
    scopes: ["backend", "call"],
    applies: "restart",
    type: "enum",
    default: "300",
    options: [
      { value: "60", label: "1 minute" },
      { value: "300", label: "5 minutes" },
      { value: "900", label: "15 minutes" },
      { value: "1800", label: "30 minutes" },
      { value: "0", label: "No limit" },
    ],
  },
  {
    key: "agents.readClaude",
    tab: "advanced",
    title: "Read agents from .claude folders",
    description:
      "Also lists the agents in a project's and your own .claude/agents, read-only. Off reads only .agents/agents.",
    place: "machine",
    scopes: ["backend"],
    applies: "live",
    type: "boolean",
    default: true,
  },
  {
    key: "agents.readPlugins",
    tab: "advanced",
    title: "Read agents from Claude plugins",
    description:
      "Also lists the agents of the plugins installed for Claude Code, read-only.",
    place: "machine",
    scopes: ["backend"],
    applies: "live",
    type: "boolean",
    default: true,
  },
  {
    key: "agent.maxTurns",
    tab: "advanced",
    title: "Tool steps per answer",
    description:
      "How many rounds of tool calls one answer may take before it stops. A conversation's menu can change this for it alone.",
    place: "machine",
    scopes: ["backend", "conversation", "run"],
    applies: "next-request",
    type: "enum",
    default: "0",
    options: [
      { value: "0", label: "No limit" },
      { value: "10", label: "10" },
      { value: "25", label: "25" },
      { value: "50", label: "50" },
      { value: "100", label: "100" },
      { value: "250", label: "250" },
    ],
  },
  {
    key: "agent.retries",
    tab: "connection",
    title: "Retries after a model error",
    description:
      "How often a failed request to the model is tried again, waiting longer each time, before the answer fails.",
    place: "machine",
    scopes: ["backend", "turn"],
    applies: "next-request",
    type: "enum",
    default: "3",
    options: [
      { value: "0", label: "None" },
      { value: "1", label: "1" },
      { value: "3", label: "3" },
      { value: "5", label: "5" },
      { value: "10", label: "10" },
    ],
  },
  {
    key: "stream.transport",
    tab: "connection",
    title: "How requests travel",
    description:
      "Streaming over HTTP (SSE) or a WebSocket, for providers that offer both.",
    place: "machine",
    scopes: ["backend", "turn"],
    applies: "next-request",
    type: "enum",
    default: "default",
    options: [
      { value: "default", label: "Durable's default" },
      { value: "sse", label: "HTTP (SSE)" },
      { value: "websocket", label: "WebSocket" },
      { value: "websocket-cached", label: "WebSocket, reused" },
      { value: "auto", label: "Automatic" },
    ],
  },
  {
    key: "stream.timeout",
    tab: "connection",
    title: "Wait for a silent stream",
    description:
      "A request whose stream sends nothing for this long fails, and is retried.",
    place: "machine",
    scopes: ["backend", "turn"],
    applies: "next-request",
    type: "enum",
    default: "default",
    options: [
      { value: "default", label: "Durable's default" },
      { value: "30000", label: "30 seconds" },
      { value: "60000", label: "1 minute" },
      { value: "120000", label: "2 minutes" },
      { value: "300000", label: "5 minutes" },
    ],
  },
  {
    key: "stream.providerRetries",
    tab: "connection",
    title: "Retries inside one request",
    description:
      "Retries the provider's own library makes before a request counts as failed.",
    place: "machine",
    scopes: ["backend", "turn"],
    applies: "next-request",
    type: "enum",
    default: "default",
    options: [
      { value: "default", label: "Durable's default" },
      { value: "0", label: "None" },
      { value: "1", label: "1" },
      { value: "2", label: "2" },
      { value: "5", label: "5" },
    ],
  },
  {
    key: "stream.cacheRetention",
    tab: "connection",
    title: "Prompt cache",
    description:
      "How long providers keep the prompt cache, where they let you choose.",
    place: "machine",
    scopes: ["backend", "turn"],
    applies: "next-request",
    type: "enum",
    default: "default",
    options: [
      { value: "default", label: "Durable's default" },
      { value: "none", label: "Off" },
      { value: "short", label: "Short" },
      { value: "long", label: "Long" },
    ],
  },
  {
    key: "agent.retryDelay",
    tab: "connection",
    title: "First retry after",
    description:
      "The wait before the first retry; each later one waits twice as long.",
    place: "machine",
    scopes: ["backend", "turn"],
    applies: "next-request",
    type: "enum",
    default: "default",
    options: [
      { value: "default", label: "Durable's default" },
      { value: "500", label: "0.5 seconds" },
      { value: "1000", label: "1 second" },
      { value: "2000", label: "2 seconds" },
      { value: "5000", label: "5 seconds" },
    ],
  },
  {
    key: "agent.retryMaxDelay",
    tab: "connection",
    title: "Longest wait asked for",
    description:
      "A provider asking to wait longer than this fails the request instead.",
    place: "machine",
    scopes: ["backend", "turn"],
    applies: "next-request",
    type: "enum",
    default: "default",
    options: [
      { value: "default", label: "Durable's default" },
      { value: "30000", label: "30 seconds" },
      { value: "60000", label: "1 minute" },
      { value: "300000", label: "5 minutes" },
    ],
  },
  {
    key: "queue.steering",
    tab: "connection",
    title: "Steering messages",
    description:
      "Messages sent to steer while the agent works: one at each pause, or all together.",
    place: "machine",
    scopes: ["backend", "run"],
    applies: "next-request",
    type: "enum",
    default: "default",
    options: [
      { value: "default", label: "Durable's default" },
      { value: "one-at-a-time", label: "One at a time" },
      { value: "all", label: "All together" },
    ],
  },
  {
    key: "queue.followUp",
    tab: "connection",
    title: "Queued messages",
    description:
      "Messages sent while the agent works, given after its answer: one at a time, or all together.",
    place: "machine",
    scopes: ["backend", "run"],
    applies: "next-request",
    type: "enum",
    default: "default",
    options: [
      { value: "default", label: "Durable's default" },
      { value: "one-at-a-time", label: "One at a time" },
      { value: "all", label: "All together" },
    ],
  },
  {
    key: "queue.afterFailedRun",
    tab: "connection",
    title: "After an answer fails",
    description: "What happens to the messages queued behind it.",
    place: "machine",
    scopes: ["backend", "run"],
    applies: "next-request",
    type: "enum",
    default: "default",
    options: [
      { value: "default", label: "Durable's default" },
      { value: "keep", label: "Keep them queued" },
      { value: "continue", label: "Go on with them" },
      { value: "withdraw", label: "Withdraw them" },
    ],
  },
  {
    key: "recovery.restartLimit",
    tab: "connection",
    title: "Restarts before giving up",
    description:
      "How often in a row work may be cut off by a crash before it ends instead of running again.",
    place: "machine",
    scopes: ["backend", "call"],
    applies: "next-request",
    type: "enum",
    default: "default",
    options: [
      { value: "default", label: "Durable's default" },
      { value: "1", label: "1" },
      { value: "3", label: "3" },
      { value: "5", label: "5" },
      { value: "10", label: "10" },
      { value: "unlimited", label: "No limit" },
    ],
  },
  {
    key: "recovery.persistWithin",
    tab: "connection",
    title: "Save progress within",
    description:
      "How long streamed text and tool output may wait in memory before they are stored; a crash loses at most about this much.",
    place: "machine",
    scopes: ["storage", "backend"],
    applies: "next-request",
    type: "enum",
    default: "default",
    options: [
      { value: "default", label: "Durable's default" },
      { value: "250", label: "0.25 seconds" },
      { value: "1000", label: "1 second" },
      { value: "5000", label: "5 seconds" },
    ],
  },
  {
    key: "identity.attribution",
    tab: "connection",
    title: "Say requests come from pi",
    description:
      "Sends pi's attribution headers to providers that read them, such as OpenRouter. Off sends none.",
    place: "machine",
    scopes: ["backend"],
    applies: "restart",
    type: "boolean",
    default: true,
  },
  {
    key: "hooks.review",
    tab: "hooks",
    title: "Review before the answer stands",
    description:
      "After a final answer, asks the agent once to check it against the request and correct it. Each review is one more request to the model.",
    place: "machine",
    scopes: ["backend", "run"],
    applies: "next-request",
    type: "boolean",
    default: false,
  },
  {
    key: "logging.level",
    tab: "advanced",
    title: "Log level",
    description: "Core's log, in ~/.workstation/logs.",
    place: "machine",
    scopes: ["backend"],
    applies: "live",
    type: "enum",
    default: "info",
    options: [
      { value: "error", label: "Error" },
      { value: "warn", label: "Warning" },
      { value: "info", label: "Info" },
      { value: "debug", label: "Debug" },
    ],
  },
] as const satisfies readonly SettingDefinition[];

export type SettingKey = (typeof SETTINGS)[number]["key"];

export function settingDefinition(key: string): SettingDefinition | undefined {
  return (SETTINGS as readonly SettingDefinition[]).find(
    (setting) => setting.key === key,
  );
}

/** A setting's value, or its default when it is not set. */
export function settingValue(
  values: Readonly<Record<string, unknown>>,
  key: SettingKey,
): unknown {
  return key in values ? values[key] : settingDefinition(key)?.default;
}

/** The settings that live in one place. */
export function settingsIn(place: SettingPlace): SettingDefinition[] {
  return (SETTINGS as readonly SettingDefinition[]).filter(
    (setting) => setting.place === place,
  );
}

/** Whether a value is valid for a setting. Core checks writes with it; clients check what they read back. */
export function validSettingValue(
  setting: SettingDefinition,
  value: unknown,
): boolean {
  switch (setting.type) {
    case "boolean":
      return typeof value === "boolean";
    case "enum":
      return setting.options.some((option) => option.value === value);
    case "stringList":
      return (
        Array.isArray(value) &&
        value.length <= 2000 &&
        value.every(
          (item) =>
            typeof item === "string" && item.length > 0 && item.length <= 300,
        )
      );
    case "string":
      return (
        typeof value === "string" &&
        value.length > 0 &&
        value.length <= setting.maxLength
      );
    case "accent":
      return validAccent(value);
    case "themes": {
      if (!Array.isArray(value) || value.length > 100) return false;
      const ids = new Set<string>();
      for (const theme of value) {
        if (typeof checkTheme(theme) !== "object") return false;
        ids.add((theme as { id: string }).id);
      }
      return ids.size === value.length;
    }
  }
}
