// Which program the agents run on, and the pages of Preferences that say nothing while it is Claude Code: that has its
// own accounts and its own MCP servers.
import type { PreferenceTab } from "@workstation/protocol/settings";
import { usePreferences } from "./preferences.tsx";

const NOT_ON_CLAUDE_CODE: readonly PreferenceTab[] = ["providers", "mcp"];

export const useOnClaudeCode = (): boolean =>
  usePreferences().value("agents.runsOn") === "claude-code";

/** The page to show for a tab: "Runs on" stands in for those Claude Code sees to itself. */
export const tabNow = (
  tab: PreferenceTab,
  onClaudeCode: boolean,
): PreferenceTab =>
  onClaudeCode && NOT_ON_CLAUDE_CODE.includes(tab) ? "runson" : tab;
