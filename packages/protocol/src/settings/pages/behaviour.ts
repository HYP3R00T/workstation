// Behaviour: notifications, the message box and what opens at the start. Kept in each client.
import type { SettingDefinition } from "../definition.ts";

export const BEHAVIOUR = [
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
] as const satisfies readonly SettingDefinition[];
