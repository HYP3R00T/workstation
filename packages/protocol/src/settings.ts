// Every preference, declared once. Core validates writes against these declarations and the web app draws the
// Preferences page from them. This file has no dependencies beyond ./themes.ts, so the web app can import it
// without Zod.
import { checkTheme, validAccent } from "./themes.ts";

/**
 * The pages of Preferences, in order. `client` ones are about this app (a browser, or the desktop app) and stay in it;
 * `machine` ones are about one computer's Core and are stored there, so each computer has its own. The app names no
 * computer, and About is the product. The design note is docs/designs/preferences.md.
 */
export const PREFERENCE_TABS = [
  { id: "appearance", title: "Appearance", place: "client", group: "app" },
  { id: "behaviour", title: "Behaviour", place: "client", group: "app" },
  { id: "keyboard", title: "Shortcuts", place: "client", group: "app" },
  { id: "system", title: "System", place: "machine", group: "computer" },
  {
    id: "providers",
    title: "Models & providers",
    place: "machine",
    group: "computer",
  },
  {
    id: "conversations",
    title: "Conversations",
    place: "machine",
    group: "computer",
  },
  /** What agents can use, a page for each kind: docs/designs/abilities.md. */
  { id: "plugins", title: "Plugins", place: "machine", group: "abilities" },
  { id: "skills", title: "Skills", place: "machine", group: "abilities" },
  { id: "agentdefs", title: "Agents", place: "machine", group: "abilities" },
  { id: "mcp", title: "MCPs", place: "machine", group: "abilities" },
  { id: "hooks", title: "Hooks", place: "machine", group: "abilities" },
  { id: "tools", title: "Tools", place: "machine", group: "abilities" },
  { id: "secrets", title: "Secrets", place: "machine", group: "abilities" },
  /** Shown under the coordinator's own name. */
  { id: "coordinator", title: "Athena", place: "machine", group: "computer" },
  {
    id: "studios",
    title: "Studios & widgets",
    place: "machine",
    group: "computer",
  },
  { id: "about", title: "About", place: "product", group: "about" },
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
 * How far a setting reaches, widest first (docs/designs/data-and-settings.md). Run, turn and tool-call settings are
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

/** The programs agents can run on. */
export type RunsOn = "claude-code" | "pi";
/** The context limit Claude Code goes by itself, in tokens: only for showing where its default stands. */
export const CLAUDE_USUAL_CONTEXT = "400000";

type Base = {
  key: string;
  /** The name it had before: a value kept under that name still counts. */
  was?: string;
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
  /** Kept and read by Core, but not offered in Preferences or its search, such as a feature switched off for now. */
  hidden?: boolean;
  /**
   * It does something only while agents run on this program, so Preferences and its search leave it out on the other.
   * Its value stays. Absent: it counts on both.
   */
  runsOn?: RunsOn;
  /** Only the owner changes it, in Preferences: no agent may, whatever its Admin mode. */
  ownerOnly?: boolean;
  /**
   * A machine setting that belongs to this computer alone (a path, a program here): Core keeps it in the machine folder
   * (`~/.workstation`), never in the owner's own folder, so it does not travel when that folder is copied or cloned.
   */
  local?: boolean;
};

/** Blast-radius tiers for the global coordinator's admin mode, from least to most impact. */
export const ADMIN_MODES = [
  "off",
  "read",
  "organize",
  "settings",
  "full",
] as const;
export type AdminMode = (typeof ADMIN_MODES)[number];
/** The Admin mode a fresh install starts in: organize work, but leave settings and admin actions to the owner. */
export const DEFAULT_ADMIN_MODE: AdminMode = "organize";

export type SettingDefinition =
  | (Base & { type: "boolean"; default: boolean })
  | (Base & {
      type: "enum";
      default: string;
      options: readonly { value: string; label: string }[];
      /** The options are only suggestions: any whole number in this range is a value too. */
      range?: { min: number; max: number; unit: string };
    })
  | (Base & { type: "stringList"; default: readonly string[] })
  | (Base & { type: "string"; default: string; maxLength: number })
  /** "theme", an accent from ACCENTS or "#rrggbb"; checked with validAccent from ./themes.ts. */
  | (Base & { type: "accent"; default: "theme" })
  /** Custom themes; checked with checkTheme from ./themes.ts. */
  | (Base & { type: "themes"; default: readonly [] });

/** The value of `models.background` that keeps Core from asking any model on its own. */
export const BACKGROUND_OFF = "off";

export const SETTINGS = [
  {
    key: "agents.runsOn",
    tab: "providers",
    title: "Agents run on",
    description:
      "Claude Code: the one installed here, with its own sign-in. pi: the providers you connect. A running answer ends where it began; the next message goes to the other.",
    place: "machine",
    applies: "next-request",
    ownerOnly: true,
    local: true,
    type: "enum",
    default: "pi",
    options: [
      { value: "claude-code", label: "Claude Code" },
      { value: "pi", label: "pi" },
    ],
    custom: true,
  },
  {
    key: "claudeCode.model",
    tab: "conversations",
    title: "Model for new conversations",
    description:
      "What a new conversation starts with on Claude Code. Each conversation can have another.",
    runsOn: "claude-code",
    place: "machine",
    applies: "creation",
    type: "enum",
    default: "claude-sonnet-5-6",
    options: [
      { value: "claude-sonnet-5-6", label: "Sonnet 5.6" },
      { value: "claude-opus-5-6", label: "Opus 5.6" },
      { value: "claude-haiku-5-5", label: "Haiku 5.5" },
      { value: "claude-fable-5-2", label: "Fable 5.2" },
    ],
    custom: true,
  },
  {
    key: "claudeCode.account",
    tab: "providers",
    title: "Claude account",
    description:
      "The account Claude Code answers with. A running answer ends on the one it began on; the next message goes on with the other.",
    runsOn: "claude-code",
    place: "machine",
    applies: "next-request",
    ownerOnly: true,
    local: true,
    type: "string",
    // The one the owner's own `claude` has.
    default: "",
    maxLength: 20,
    custom: true,
  },
  {
    key: "claudeCode.switchAt",
    tab: "providers",
    title: "Switch account at",
    description:
      "When this much of the plan's 5 hours or week is used, another signed-in account that has room answers from the next message on. You are told, also with one account.",
    runsOn: "claude-code",
    place: "machine",
    applies: "live",
    ownerOnly: true,
    local: true,
    type: "enum",
    default: "90",
    options: [
      { value: "90", label: "90%" },
      { value: "95", label: "95%" },
      { value: "never", label: "By hand" },
    ],
    custom: true,
  },
  {
    key: "claudeCode.command",
    tab: "providers",
    title: "Claude Code's program",
    description:
      "The path of the `claude` command. Empty: the one your terminal starts.",
    runsOn: "claude-code",
    place: "machine",
    applies: "next-request",
    ownerOnly: true,
    local: true,
    type: "string",
    default: "",
    maxLength: 1000,
    custom: true,
  },
  {
    key: "notifications.inApp",
    tab: "behaviour",
    title: "In the app",
    description:
      "A short message in the corner of the window when another conversation asks you something, fails or finishes, or a new version needs a restart.",
    place: "client",
    type: "boolean",
    default: true,
  },
  {
    key: "notifications.desktop",
    tab: "behaviour",
    title: "On the desktop",
    description:
      "The same news as a notification of your computer. With both on, it comes only while you are in another window.",
    place: "client",
    type: "boolean",
    default: false,
  },
  {
    key: "notifications.tabCount",
    tab: "behaviour",
    title: "Count in the tab title",
    description:
      'Shows how many conversations wait on you or failed, as in "(2) Workstation".',
    place: "client",
    type: "boolean",
    default: true,
  },
  {
    key: "application.askButtons",
    tab: "behaviour",
    title: "Buttons that ask",
    description:
      "What a button such as Review it on Home does with its message to an agent.",
    place: "client",
    type: "enum",
    default: "write",
    options: [
      { value: "write", label: "Write it in the chat box" },
      { value: "send", label: "Send it at once" },
    ],
  },
  {
    key: "application.keepAwake",
    tab: "behaviour",
    title: "Keep the screen awake",
    description:
      "While an agent works, the screen stays on. It holds only while this tab is visible.",
    place: "client",
    type: "boolean",
    default: false,
  },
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
    key: "appearance.composerHint",
    tab: "behaviour",
    title: "Hint under the message box",
    description:
      "While the box is empty: how to send, and the symbols that open commands, agents, skills and files.",
    place: "client",
    type: "boolean",
    default: true,
    custom: true,
  },
  {
    key: "appearance.projectAccent",
    tab: "appearance",
    title: "Use project colours as accent",
    description:
      "Inside a project, its icon colour becomes the accent: buttons, links, focus rings. Off: the accent above everywhere.",
    place: "client",
    type: "boolean",
    default: true,
    custom: true,
  },
  {
    key: "appearance.uiFont",
    tab: "appearance",
    title: "Interface font",
    description: "The font of menus, lists and messages.",
    place: "client",
    type: "string",
    default: "geist",
    maxLength: 100,
    custom: true,
  },
  {
    key: "appearance.codeFont",
    tab: "appearance",
    title: "Code font",
    description: "The font of code, commands and paths.",
    place: "client",
    type: "string",
    default: "geist-mono",
    maxLength: 100,
    custom: true,
  },
  {
    key: "appearance.openAtStart",
    tab: "behaviour",
    title: "Open at start",
    description:
      "What this browser shows when Workstation opens without an address: Home, or the place you were last.",
    place: "client",
    type: "enum",
    default: "home",
    options: [
      { value: "home", label: "Home" },
      { value: "last", label: "Where I left off" },
    ],
    custom: true,
  },
  {
    key: "appearance.sendWith",
    tab: "behaviour",
    title: "Send with",
    description: "The other one adds a new line.",
    place: "client",
    type: "enum",
    default: "enter",
    options: [
      { value: "enter", label: "Enter" },
      { value: "mod-enter", label: "Ctrl+Enter" },
    ],
    custom: true,
  },
  {
    key: "appearance.spellCheck",
    tab: "behaviour",
    title: "Spell check",
    description:
      "Underlines misspellings while you type. Inline code, code blocks and chips are never checked.",
    place: "client",
    type: "boolean",
    default: false,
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
    key: "models.background",
    was: "chat.titleModel",
    tab: "providers",
    title: "Background model",
    description:
      "Names conversations, and decides when you have no decision model. Empty: a small model of your accounts. Off: none of these ask a model.",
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
    key: "models.offered",
    tab: "providers",
    title: "Models already offered",
    description:
      "New versions Core put in the model picker once, as provider/model, so one the owner takes out stays out.",
    place: "machine",
    scopes: ["backend"],
    type: "stringList",
    default: [],
    custom: true,
    hidden: true,
  },
  {
    key: "tools.imageModel",
    tab: "providers",
    title: "Draw pictures with",
    description:
      "The image model generate_image uses, as provider/model. Empty: Core picks one your accounts have.",
    place: "machine",
    scopes: ["backend"],
    applies: "live",
    type: "string",
    default: "",
    maxLength: 300,
    custom: true,
  },
  {
    key: "tools.decisionModel",
    tab: "providers",
    title: "Decide with",
    description:
      "The decision model decide uses, as provider/model. Empty: Core picks one your accounts have.",
    runsOn: "pi",
    place: "machine",
    scopes: ["backend"],
    applies: "live",
    type: "string",
    default: "",
    maxLength: 300,
    custom: true,
  },
  {
    key: "models.defaultModel",
    tab: "conversations",
    runsOn: "pi",
    title: "Model",
    description:
      "What a new conversation starts with, as provider/model. Empty: the one you used last.",
    place: "machine",
    scopes: ["backend"],
    applies: "creation",
    type: "string",
    default: "",
    maxLength: 300,
    custom: true,
  },
  {
    key: "models.defaultThinking",
    tab: "conversations",
    title: "Thinking",
    description:
      "How hard a new conversation's model thinks before answering. Same as last: the level you used last.",
    place: "machine",
    scopes: ["backend"],
    applies: "creation",
    type: "enum",
    default: "last",
    options: [
      { value: "last", label: "Same as last" },
      { value: "off", label: "Off" },
      { value: "minimal", label: "Minimal" },
      { value: "low", label: "Low" },
      { value: "medium", label: "Medium" },
      { value: "high", label: "High" },
      { value: "xhigh", label: "Max" },
    ],
    custom: true,
  },
  {
    key: "models.helpers",
    tab: "providers",
    runsOn: "pi",
    title: "Helpers",
    description:
      "What an agent starts another agent on, as provider/model, unless it or the agent's file names one. Empty: its own.",
    place: "machine",
    scopes: ["backend"],
    applies: "live",
    type: "string",
    default: "",
    maxLength: 300,
    custom: true,
  },
  {
    key: "models.summaries",
    tab: "providers",
    title: "Summaries",
    description:
      "What summarizes the older messages of a long conversation, as provider/model. Empty: the conversation's own.",
    place: "machine",
    scopes: ["backend"],
    applies: "live",
    type: "string",
    default: "",
    maxLength: 300,
    custom: true,
  },
  {
    key: "usage.switchAt",
    tab: "providers",
    runsOn: "pi",
    title: "Move new work at",
    description:
      "When this much of a subscription is used, new work goes to another signed-in subscription until it resets. Work already on it stays, until its limit is reached.",
    place: "machine",
    scopes: ["backend"],
    applies: "next-request",
    type: "enum",
    default: "90",
    range: { min: 1, max: 100, unit: "%" },
    options: [
      { value: "50", label: "50%" },
      { value: "75", label: "75%" },
      { value: "80", label: "80%" },
      { value: "90", label: "90%" },
      { value: "95", label: "95%" },
      { value: "100", label: "Only at the limit" },
    ],
    custom: true,
  },
  {
    key: "spending.day",
    tab: "providers",
    title: "Paid keys, per day",
    description:
      "At this much, work without you waits and your next message asks first. The Inbox lets it go on. Counted from list prices; a model without a price counts as nothing.",
    place: "machine",
    scopes: ["backend"],
    applies: "live",
    ownerOnly: true,
    type: "enum",
    default: "0",
    range: { min: 1, max: 100000, unit: " dollars" },
    options: [
      { value: "0", label: "No limit" },
      { value: "2", label: "$2" },
      { value: "5", label: "$5" },
      { value: "10", label: "$10" },
      { value: "25", label: "$25" },
    ],
    custom: true,
  },
  {
    key: "spending.month",
    tab: "providers",
    title: "Paid keys, per month",
    description: "The same for a calendar month.",
    place: "machine",
    scopes: ["backend"],
    applies: "live",
    ownerOnly: true,
    type: "enum",
    default: "0",
    range: { min: 1, max: 1000000, unit: " dollars" },
    options: [
      { value: "0", label: "No limit" },
      { value: "20", label: "$20" },
      { value: "50", label: "$50" },
      { value: "100", label: "$100" },
      { value: "250", label: "$250" },
    ],
    custom: true,
  },
  {
    key: "spending.share",
    tab: "providers",
    title: "Subscriptions, without you",
    description:
      "Once this much of a subscription is used, by you or by agents, work without you waits until it resets. The rest stays for your own messages.",
    place: "machine",
    scopes: ["backend"],
    applies: "live",
    ownerOnly: true,
    type: "enum",
    default: "100",
    range: { min: 1, max: 100, unit: "%" },
    options: [
      { value: "50", label: "Up to 50%" },
      { value: "70", label: "Up to 70%" },
      { value: "80", label: "Up to 80%" },
      { value: "90", label: "Up to 90%" },
      { value: "100", label: "No limit" },
    ],
    custom: true,
  },
  {
    key: "context.limit",
    tab: "conversations",
    title: "Context limit",
    description:
      "The most a conversation keeps before older messages are summarized, up to the model's own window. Bigger costs more per message and answers get slower.",
    runsOn: "pi",
    place: "machine",
    scopes: ["backend"],
    applies: "next-request",
    type: "enum",
    default: "200000",
    range: { min: 8000, max: 10000000, unit: " tokens" },
    options: [
      { value: "32000", label: "32K" },
      { value: "64000", label: "64K" },
      { value: "128000", label: "128K" },
      { value: "200000", label: "200K" },
      { value: "272000", label: "272K" },
      { value: "400000", label: "400K" },
      { value: "500000", label: "500K" },
      { value: "1000000", label: "1M" },
      { value: "0", label: "Whole window" },
    ],
    custom: true,
  },
  {
    key: "claudeCode.contextLimit",
    tab: "conversations",
    title: "Context limit",
    description:
      "Claude's default: Claude Code decides when to summarize older messages, as it does in a terminal. With a number, it does so about 33K tokens before that. Bigger uses more of your plan per message.",
    runsOn: "claude-code",
    place: "machine",
    scopes: ["backend"],
    applies: "next-request",
    type: "enum",
    default: "default",
    // Claude Code takes no notice of a limit below 100K.
    options: [
      { value: "default", label: "Claude's default" },
      { value: "100000", label: "100K" },
      { value: "200000", label: "200K" },
      { value: "300000", label: "300K" },
      { value: "400000", label: "400K" },
      { value: "500000", label: "500K" },
      { value: "600000", label: "600K" },
      { value: "700000", label: "700K" },
      { value: "800000", label: "800K" },
      { value: "900000", label: "900K" },
      { value: "1000000", label: "1M" },
    ],
    custom: true,
  },
  {
    key: "context.summarizeAt",
    tab: "conversations",
    title: "Summarize at",
    description:
      "When a conversation reaches this much of its limit, older messages are summarized so it can go on.",
    runsOn: "pi",
    place: "machine",
    scopes: ["backend"],
    applies: "next-request",
    type: "enum",
    default: "85",
    range: { min: 10, max: 99, unit: "%" },
    options: [
      { value: "50", label: "50%" },
      { value: "60", label: "60%" },
      { value: "70", label: "70%" },
      { value: "75", label: "75%" },
      { value: "80", label: "80%" },
      { value: "85", label: "85%" },
      { value: "90", label: "90%" },
      { value: "95", label: "95%" },
    ],
    custom: true,
  },
  {
    key: "conversations.archiveDays",
    tab: "conversations",
    title: "Delete archived conversations after",
    description:
      "Counted from the day each was archived. Their own folders in the Workstation folder stay: deleting one by hand offers to remove its folder.",
    place: "machine",
    scopes: ["backend"],
    applies: "live",
    type: "enum",
    default: "30",
    range: { min: 1, max: 3650, unit: " days" },
    options: [
      { value: "7", label: "7 days" },
      { value: "14", label: "14 days" },
      { value: "30", label: "30 days" },
      { value: "90", label: "90 days" },
      { value: "0", label: "Never" },
    ],
    custom: true,
  },
  {
    key: "studios.keepLoaded",
    tab: "studios",
    title: "Studios that stay loaded",
    description:
      "The ones you used last open at once and as you left them. Each takes about 70 MB, and all are let go while this computer is short of memory.",
    place: "machine",
    scopes: ["backend"],
    applies: "live",
    type: "enum",
    default: "3",
    range: { min: 0, max: 8, unit: "" },
    options: [
      { value: "0", label: "None" },
      { value: "1", label: "1" },
      { value: "3", label: "3" },
      { value: "5", label: "5" },
    ],
    custom: true,
  },
  {
    key: "studios.memory",
    tab: "studios",
    title: "Memory for each studio",
    description:
      "While limits are on under System: what its background part may use, with the programs it starts. At the limit it ends and starts again. One studio can have its own, under Limits in its menu.",
    place: "machine",
    local: true,
    ownerOnly: true,
    scopes: ["backend"],
    applies: "live",
    type: "enum",
    default: "512",
    range: { min: 128, max: 65536, unit: " MB" },
    options: [
      { value: "256", label: "256 MB" },
      { value: "512", label: "512 MB" },
      { value: "1024", label: "1 GB" },
      { value: "2048", label: "2 GB" },
    ],
    custom: true,
  },
  {
    key: "studios.restMinutes",
    tab: "studios",
    title: "Shut down a studio nobody uses after",
    description:
      "Its process ends, which frees 60 to 90 MB, and it starts again in about half a second when you, an agent or a schedule needs it. One that plays sound, runs a job or still has a change to undo stays on.",
    place: "machine",
    scopes: ["backend"],
    applies: "live",
    type: "enum",
    default: "10",
    range: { min: 6, max: 1440, unit: " minutes" },
    options: [
      { value: "10", label: "10 minutes" },
      { value: "30", label: "30 minutes" },
      { value: "60", label: "1 hour" },
      { value: "240", label: "4 hours" },
      { value: "0", label: "Never" },
    ],
    custom: true,
  },
  {
    key: "tools.shortOutput",
    tab: "tools",
    title: "Shorter command output",
    description:
      "Runs agents' commands through rtk, so test runs, logs and listings come back trimmed. Applies only while rtk is installed.",
    place: "machine",
    scopes: ["backend"],
    applies: "next-request",
    type: "boolean",
    default: true,
    custom: true,
  },
  {
    key: "workstation.folder",
    tab: "system",
    title: "Workstation folder",
    description:
      "Your own folder: the coordinator's files, projects, conversations' outputs, settings, setup notes and the conversation store. Name it and keep it anywhere, track it with git or back it up; this computer only remembers where it is. WORKSTATION_DATA overrides it. Takes effect when Core restarts.",
    place: "machine",
    local: true,
    scopes: ["backend"],
    applies: "restart",
    type: "string",
    default: "~/Workstation",
    maxLength: 500,
    custom: true,
  },
  {
    key: "workstation.versions",
    tab: "system",
    title: "Keep versions",
    description:
      "Commits what agents change in your folder with git, after each turn. Makes the folder a repository if it is not one. On this computer only; nothing is pushed.",
    place: "machine",
    local: true,
    scopes: ["backend"],
    applies: "live",
    type: "boolean",
    default: false,
    custom: true,
  },
  {
    key: "onboarding.done",
    tab: "system",
    title: "Onboarding finished",
    description:
      "Whether this computer's first-run questions were answered or skipped. Off: they show the next time Workstation opens.",
    place: "machine",
    local: true,
    scopes: ["backend"],
    applies: "live",
    type: "boolean",
    default: false,
    hidden: true,
  },
  {
    key: "openIn.terminal",
    tab: "system",
    title: "Terminal",
    description: "Opened by Open in terminal. Empty: the first one found.",
    place: "machine",
    local: true,
    scopes: ["backend"],
    applies: "live",
    type: "string",
    default: "",
    maxLength: 100,
    custom: true,
  },
  {
    key: "openIn.editor",
    tab: "system",
    title: "Editor",
    description: "Opened by Open in editor. Empty: the first one found.",
    place: "machine",
    local: true,
    scopes: ["backend"],
    applies: "live",
    type: "string",
    default: "",
    maxLength: 100,
    custom: true,
  },
  {
    key: "agent.autoCompaction",
    tab: "conversations",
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
    key: "agent.compactionKeepRecent",
    tab: "conversations",
    title: "Recent messages kept word for word",
    description:
      "About this much of the latest context stays as it was; older messages become the summary. On Claude Code this is for the summaries you ask for with /compact.",
    place: "machine",
    scopes: ["backend", "conversation", "turn"],
    applies: "next-request",
    type: "enum",
    default: "20000",
    range: { min: 0, max: 1000000, unit: " tokens" },
    options: [
      { value: "10000", label: "10K tokens" },
      { value: "20000", label: "20K tokens" },
      { value: "40000", label: "40K tokens" },
      { value: "80000", label: "80K tokens" },
    ],
  },
  {
    key: "agent.compactionBackground",
    tab: "conversations",
    title: "Summarize ahead in the background",
    description:
      "Starts a summary this far before the limit while the conversation goes on, so it rarely has to wait.",
    runsOn: "pi",
    place: "machine",
    scopes: ["backend", "conversation", "turn"],
    applies: "next-request",
    type: "enum",
    default: "32768",
    range: { min: 0, max: 1000000, unit: " tokens" },
    options: [
      { value: "0", label: "Off" },
      { value: "16384", label: "16K tokens" },
      { value: "32768", label: "32K tokens" },
      { value: "65536", label: "64K tokens" },
    ],
  },
  {
    key: "codemode.memoryLimit",
    tab: "tools",
    title: "Memory per script",
    description: "A script that needs more fails with out of memory.",
    runsOn: "pi",
    place: "machine",
    scopes: ["backend", "call"],
    applies: "restart",
    custom: true,
    type: "enum",
    default: "256",
    range: { min: 16, max: 8192, unit: " MB" },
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
    tab: "tools",
    title: "Time per script",
    description: "Including the tools it calls; a script can ask for its own.",
    runsOn: "pi",
    place: "machine",
    scopes: ["backend", "call"],
    applies: "restart",
    custom: true,
    type: "enum",
    default: "300",
    range: { min: 1, max: 86400, unit: " seconds" },
    options: [
      { value: "60", label: "1 minute" },
      { value: "300", label: "5 minutes" },
      { value: "900", label: "15 minutes" },
      { value: "1800", label: "30 minutes" },
      { value: "0", label: "No limit" },
    ],
  },
  {
    key: "agent.maxTurns",
    tab: "conversations",
    title: "Tool steps per answer",
    description:
      "How many rounds of tool calls one answer may take before it stops. A conversation's menu can change this for it alone.",
    place: "machine",
    scopes: ["backend", "conversation", "run"],
    applies: "next-request",
    type: "enum",
    default: "0",
    range: { min: 1, max: 10000, unit: "" },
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
    key: "agent.workersAtOnce",
    tab: "conversations",
    title: "Workers at once",
    description:
      "How many agents started by other agents run at the same time. The rest wait their turn.",
    runsOn: "pi",
    place: "machine",
    scopes: ["backend", "run"],
    applies: "live",
    type: "enum",
    default: "3",
    range: { min: 1, max: 100, unit: "" },
    options: [
      { value: "1", label: "1" },
      { value: "2", label: "2" },
      { value: "3", label: "3" },
      { value: "5", label: "5" },
      { value: "8", label: "8" },
      { value: "0", label: "No limit" },
    ],
  },
  {
    key: "agent.taskMinutes",
    tab: "conversations",
    title: "Time per task",
    description:
      "A worker still on one task after this long is stopped, and says so to the agent that started it.",
    runsOn: "pi",
    place: "machine",
    scopes: ["backend", "run"],
    applies: "live",
    type: "enum",
    default: "0",
    range: { min: 1, max: 10080, unit: " minutes" },
    options: [
      { value: "0", label: "No limit" },
      { value: "15", label: "15 minutes" },
      { value: "30", label: "30 minutes" },
      { value: "60", label: "1 hour" },
      { value: "180", label: "3 hours" },
    ],
  },
  {
    key: "agent.taskTokens",
    tab: "conversations",
    title: "Tokens per task",
    description:
      "A worker that has used this many tokens on one task is stopped, and says so to the agent that started it. Counted as in Usage, after each step.",
    runsOn: "pi",
    place: "machine",
    scopes: ["backend", "run"],
    applies: "live",
    type: "enum",
    default: "0",
    range: { min: 1000, max: 1000000000, unit: " tokens" },
    options: [
      { value: "0", label: "No limit" },
      { value: "500000", label: "500K tokens" },
      { value: "2000000", label: "2M tokens" },
      { value: "10000000", label: "10M tokens" },
    ],
  },
  {
    key: "agent.retries",
    tab: "providers",
    title: "Retries after a model error",
    description:
      "How often a failed request to the model is tried again, waiting longer each time, before the answer fails.",
    place: "machine",
    scopes: ["backend", "turn"],
    applies: "next-request",
    type: "enum",
    default: "3",
    custom: true,
    range: { min: 0, max: 100, unit: "" },
    options: [
      { value: "0", label: "None" },
      { value: "1", label: "1" },
      { value: "3", label: "3" },
      { value: "5", label: "5" },
      { value: "10", label: "10" },
    ],
  },
  {
    key: "queue.steering",
    tab: "conversations",
    title: "Steering messages",
    description:
      "Messages sent to steer while the agent works: one at each pause, or all together.",
    place: "machine",
    scopes: ["backend", "run"],
    applies: "next-request",
    type: "enum",
    default: "one-at-a-time",
    options: [
      { value: "one-at-a-time", label: "One at a time" },
      { value: "all", label: "All together" },
    ],
  },
  {
    key: "queue.followUp",
    tab: "conversations",
    title: "Queued messages",
    description:
      "Messages sent while the agent works, given after its answer: one at a time, or all together.",
    place: "machine",
    scopes: ["backend", "run"],
    applies: "next-request",
    type: "enum",
    default: "one-at-a-time",
    options: [
      { value: "one-at-a-time", label: "One at a time" },
      { value: "all", label: "All together" },
    ],
  },
  {
    key: "queue.afterFailedRun",
    tab: "conversations",
    title: "After an answer fails",
    description: "What happens to the messages queued behind it.",
    place: "machine",
    scopes: ["backend", "run"],
    applies: "next-request",
    type: "enum",
    default: "keep",
    options: [
      { value: "keep", label: "Keep them queued" },
      { value: "continue", label: "Go on with them" },
      { value: "withdraw", label: "Withdraw them" },
    ],
  },
  {
    key: "logging.level",
    tab: "system",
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
  {
    key: "coordinator.adminMode",
    tab: "coordinator",
    title: "Admin mode",
    description:
      "How much of the running Workstation the global coordinator may inspect or change, by blast radius.",
    place: "machine",
    scopes: ["backend"],
    applies: "live",
    type: "enum",
    default: DEFAULT_ADMIN_MODE,
    options: [
      { value: "off", label: "Off" },
      { value: "read", label: "Inspect" },
      { value: "organize", label: "Organize" },
      { value: "settings", label: "Settings" },
      { value: "full", label: "Full" },
    ],
    custom: true,
  },
  {
    key: "coordinator.learning",
    tab: "conversations",
    title: "Learn after each turn",
    description:
      "After Athena or a project's Lead answers, a small model keeps facts worth remembering as notes. Each waits in the Inbox, where you keep or undo it.",
    place: "machine",
    scopes: ["backend"],
    applies: "live",
    type: "boolean",
    default: true,
  },
  {
    key: "learning.review",
    tab: "conversations",
    title: "Review past work",
    description:
      "Reads what was said and what failed, and proposes changes to notes, skills and instructions. Nothing changes until you approve it in the Inbox. Spending limits apply.",
    place: "machine",
    scopes: ["backend"],
    applies: "live",
    type: "enum",
    default: "off",
    options: [
      { value: "off", label: "Off" },
      { value: "daily", label: "Every day" },
      { value: "weekly", label: "Every week" },
    ],
  },
  {
    key: "learning.model",
    tab: "providers",
    title: "Learning model",
    description:
      "Reads your work to learn from it. Empty: the cheapest small model of your accounts.",
    place: "machine",
    scopes: ["backend"],
    applies: "next-request",
    type: "string",
    default: "",
    maxLength: 300,
    custom: true,
  },
  {
    key: "habits.promises",
    tab: "conversations",
    title: "Offer to schedule what is promised",
    description:
      "An answer that says it will do something later offers to schedule it.",
    place: "machine",
    scopes: ["backend"],
    applies: "live",
    type: "boolean",
    default: true,
  },
  {
    key: "learning.offers",
    tab: "conversations",
    title: "Offer to make what repeats",
    description:
      "When you ask for the same thing in three conversations, the Inbox offers to make a skill, a tool or a workflow of it: one offer a week at most. No model is asked.",
    place: "machine",
    scopes: ["backend"],
    applies: "live",
    type: "boolean",
    default: true,
  },
  {
    key: "habits.corrections",
    tab: "conversations",
    title: "Offer to remember a repeated correction",
    description:
      "When you correct the same thing twice, you are offered a hook, a skill or a note for it.",
    place: "machine",
    scopes: ["backend"],
    applies: "live",
    type: "boolean",
    default: true,
  },
  {
    key: "habits.failures",
    tab: "conversations",
    title: "Stop repeating a failing step",
    description:
      "After the same tool call fails three times, the agent sees its tries and looks for another way.",
    place: "machine",
    scopes: ["backend"],
    applies: "live",
    type: "boolean",
    default: true,
  },
  {
    key: "backup.daily",
    tab: "system",
    title: "Daily backup",
    description: "How many are kept. Ones you make yourself always stay.",
    place: "machine",
    local: true,
    scopes: ["backend"],
    applies: "live",
    type: "enum",
    default: "0",
    options: [
      { value: "0", label: "Off" },
      { value: "3", label: "Keep 3" },
      { value: "7", label: "Keep 7" },
      { value: "14", label: "Keep 14" },
      { value: "30", label: "Keep 30" },
    ],
    custom: true,
  },
  {
    key: "backup.folder",
    tab: "system",
    title: "Backup folder",
    description: "Empty: ~/.workstation/backups. Another disk is safer.",
    place: "machine",
    local: true,
    scopes: ["backend"],
    applies: "live",
    type: "string",
    default: "",
    maxLength: 4096,
    custom: true,
  },
  {
    key: "limits.on",
    tab: "system",
    title: "Limit what agents and studios use",
    description:
      "They then stay within the memory and processor below: new background work waits, and a program that runs wild is ended alone. Counts at once.",
    place: "machine",
    local: true,
    ownerOnly: true,
    scopes: ["backend"],
    applies: "live",
    type: "boolean",
    default: false,
    custom: true,
  },
  {
    key: "limits.memory",
    tab: "system",
    title: "Memory",
    description:
      "What Workstation may use in all. About 1 GB of it is for the app itself, and agents, their commands and browser, and studios share the rest. From three quarters of that, new background work waits.",
    place: "machine",
    local: true,
    ownerOnly: true,
    scopes: ["backend"],
    applies: "live",
    type: "enum",
    default: "0",
    range: { min: 2, max: 4096, unit: " GB" },
    options: [{ value: "0", label: "Recommended" }],
    custom: true,
  },
  {
    key: "limits.threads",
    tab: "system",
    title: "Processor",
    description:
      "How many threads agents and studios may keep busy together. The app itself is not counted, as it needs little.",
    place: "machine",
    local: true,
    ownerOnly: true,
    scopes: ["backend"],
    applies: "live",
    type: "enum",
    default: "0",
    range: { min: 2, max: 1024, unit: " threads" },
    options: [{ value: "0", label: "Recommended" }],
    custom: true,
  },
  {
    key: "agents.wholeHome",
    tab: "system",
    title: "Agents may change my whole home folder",
    description:
      "Without asking. They could then also change files that start programs outside Workstation's fence.",
    place: "machine",
    local: true,
    ownerOnly: true,
    scopes: ["backend"],
    applies: "live",
    type: "boolean",
    default: false,
  },
  {
    key: "undo.keep",
    tab: "system",
    title: "Undo what agents change",
    description:
      "Keeps copies of changed files for two weeks, on this computer. Not files your project ignores, or over 10 MB.",
    place: "machine",
    scopes: ["backend"],
    applies: "live",
    type: "boolean",
    default: true,
  },
  {
    key: "updates.channel",
    tab: "system",
    title: "Updates you get",
    description:
      "Stable: versions that proved themselves. Dev: every change, often several a day. From Dev, Stable begins with the next stable version.",
    place: "machine",
    local: true,
    ownerOnly: true,
    scopes: ["backend"],
    applies: "live",
    type: "enum",
    default: "stable",
    options: [
      { value: "stable", label: "Stable" },
      { value: "dev", label: "Dev" },
    ],
    custom: true,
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

type Choice = Extract<SettingDefinition, { type: "enum" }>;

function inRange({ range }: Choice, value: unknown): boolean {
  return (
    range !== undefined &&
    typeof value === "string" &&
    /^(0|[1-9]\d*)$/.test(value) &&
    Number(value) >= range.min &&
    Number(value) <= range.max
  );
}

/** What a choice offers: its options, with `value` among them when it is a number of the owner's own. */
export function choicesWith(
  setting: Choice,
  value: string,
): readonly { value: string; label: string }[] {
  const { options, range } = setting;
  if (range === undefined || options.some((option) => option.value === value))
    return options;
  const own = {
    value,
    label: `${Number(value).toLocaleString("en-US")}${range.unit}`,
  };
  // In order of size; a "0" (none, or no limit) keeps its place at either end.
  const bigger = options.findIndex(
    (option) => Number(option.value) > Number(value),
  );
  const last = options.findLastIndex((option) => option.value !== "0");
  const at = bigger === -1 ? last + 1 : bigger;
  return [...options.slice(0, at), own, ...options.slice(at)];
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
      return (
        setting.options.some((option) => option.value === value) ||
        inRange(setting, value)
      );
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
