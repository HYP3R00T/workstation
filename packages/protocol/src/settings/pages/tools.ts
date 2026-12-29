// Tools: command output and scripts.
import type { SettingDefinition } from "../definition.ts";

/** The setting that opens conversations in other programs to agents: the programs' ids. */
export const OTHER_CONVERSATIONS = "agents.otherConversations";

/** The programs whose conversations agents can read, after the owner's yes to each. */
export const OTHER_PROGRAMS = [
  { id: "codex", name: "Codex" },
  { id: "claude-code", name: "Claude Code" },
  { id: "pi", name: "pi" },
  { id: "antigravity", name: "Antigravity" },
  { id: "claude", name: "Claude, your copy" },
  { id: "chatgpt", name: "ChatGPT, your copy" },
] as const;

export type OtherProgram = (typeof OTHER_PROGRAMS)[number]["id"];

export const TOOLS = [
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
    key: OTHER_CONVERSATIONS,
    tab: "tools",
    title: "Conversations in other programs",
    description: "Agents may read what you wrote there, and never change it.",
    place: "machine",
    local: true,
    ownerOnly: true,
    scopes: ["backend"],
    applies: "live",
    custom: true,
    type: "stringList",
    default: [],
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
] as const satisfies readonly SettingDefinition[];
