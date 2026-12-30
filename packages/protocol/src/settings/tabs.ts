// The pages of Preferences.

/**
 * The pages of Preferences, in order. `client` ones are about this app (a browser, or the desktop app) and stay in it;
 * `machine` ones are about one computer's Core and are stored there, so each computer has its own. The app names no
 * computer, and About is the product. The design note is docs/develop/preferences.md.
 */
export const PREFERENCE_TABS = [
  { id: "appearance", title: "Appearance", place: "client", group: "app" },
  { id: "behaviour", title: "Behaviour", place: "client", group: "app" },
  { id: "keyboard", title: "Shortcuts", place: "client", group: "app" },
  { id: "system", title: "System", place: "machine", group: "computer" },
  {
    id: "connect",
    title: "Connect a device",
    place: "machine",
    group: "computer",
  },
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
  /** What agents can use, a page for each kind: docs/develop/abilities.md. */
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
