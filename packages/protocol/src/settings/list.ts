// Every setting, joined from the pages.
import { APPEARANCE } from "./pages/appearance.ts";
import { BEHAVIOUR } from "./pages/behaviour.ts";
import { CONVERSATIONS } from "./pages/conversations.ts";
import { COORDINATOR } from "./pages/coordinator.ts";
import { PROVIDERS } from "./pages/providers.ts";
import { STUDIOS } from "./pages/studios.ts";
import { SYSTEM } from "./pages/system.ts";
import { TOOLS } from "./pages/tools.ts";

const DECLARED = [
  ...APPEARANCE,
  ...BEHAVIOUR,
  ...CONVERSATIONS,
  ...COORDINATOR,
  ...PROVIDERS,
  ...STUDIOS,
  ...SYSTEM,
  ...TOOLS,
] as const;

export type SettingKey = (typeof DECLARED)[number]["key"];

/**
 * The order the search, the command menu and Core's own lists show them in, which is not page by page. One without a
 * place here comes last.
 */
const ORDER: readonly SettingKey[] = [
  "agents.runsOn",
  "claudeCode.model",
  "claudeCode.account",
  "claudeCode.switchAt",
  "claudeCode.command",
  "notifications.inApp",
  "notifications.desktop",
  "notifications.tabCount",
  "application.askButtons",
  "application.keepAwake",
  "appearance.theme",
  "appearance.composerHint",
  "appearance.projectAccent",
  "appearance.uiFont",
  "appearance.codeFont",
  "appearance.openAtStart",
  "appearance.sendWith",
  "appearance.spellCheck",
  "appearance.lightTheme",
  "appearance.darkTheme",
  "appearance.accent",
  "appearance.customThemes",
  "models.background",
  "models.enabled",
  "models.offered",
  "tools.imageModel",
  "tools.decisionModel",
  "models.defaultModel",
  "models.defaultThinking",
  "models.helpers",
  "models.summaries",
  "usage.switchAt",
  "spending.day",
  "spending.month",
  "spending.share",
  "context.limit",
  "claudeCode.contextLimit",
  "context.summarizeAt",
  "conversations.archiveDays",
  "studios.keepLoaded",
  "studios.memory",
  "studios.restMinutes",
  "tools.shortOutput",
  "agents.otherConversations",
  "workstation.folder",
  "workstation.versions",
  "onboarding.done",
  "openIn.terminal",
  "openIn.editor",
  "agent.autoCompaction",
  "agent.compactionKeepRecent",
  "agent.compactionBackground",
  "codemode.memoryLimit",
  "codemode.timeout",
  "agent.maxTurns",
  "agent.workersAtOnce",
  "agent.taskMinutes",
  "agent.taskTokens",
  "agent.retries",
  "queue.steering",
  "queue.followUp",
  "queue.afterFailedRun",
  "logging.level",
  "coordinator.adminMode",
  "coordinator.learning",
  "learning.review",
  "learning.model",
  "habits.promises",
  "learning.offers",
  "habits.corrections",
  "habits.failures",
  "backup.daily",
  "backup.folder",
  "limits.on",
  "limits.memory",
  "limits.threads",
  "agents.wholeHome",
  "undo.keep",
  "updates.channel",
];

const placeOf = (key: SettingKey) => {
  const place = ORDER.indexOf(key);
  return place === -1 ? ORDER.length : place;
};

export const SETTINGS: readonly (typeof DECLARED)[number][] = [
  ...DECLARED,
].sort((a, b) => placeOf(a.key) - placeOf(b.key));
