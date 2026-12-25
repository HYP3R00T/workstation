// Which program the agents run on, and the pages of Preferences that say nothing while it is Claude Code: that has its
// own accounts and its own MCP servers.
import type { ClaudeCodeStatus } from "@workstation/protocol";
import type { PreferenceTab } from "@workstation/protocol/settings";
import { BlendIcon, PiIcon, SquareTerminalIcon } from "lucide-react";
import { usePreferences } from "./preferences.tsx";

export type RunsOn = "claude-code" | "pi" | "both";

/** What there is to choose from, in the switch on About and in the status bar. */
export const MODES: readonly {
  value: RunsOn;
  label: string;
  Icon: typeof PiIcon;
  /** Shown, and not there yet. */
  soon: boolean;
}[] = [
  {
    value: "claude-code",
    label: "Claude Code",
    Icon: SquareTerminalIcon,
    soon: false,
  },
  { value: "pi", label: "pi", Icon: PiIcon, soon: false },
  { value: "both", label: "Both", Icon: BlendIcon, soon: true },
];

const NOT_ON_CLAUDE_CODE: readonly PreferenceTab[] = ["providers", "mcp"];

export const useOnClaudeCode = (): boolean =>
  usePreferences().value("agents.runsOn") === "claude-code";

export function useMode(): { mode: RunsOn; setMode: (next: RunsOn) => void } {
  const preferences = usePreferences();
  return {
    mode: useOnClaudeCode() ? "claude-code" : "pi",
    setMode: (next) => void preferences.set("agents.runsOn", next),
  };
}

/** Which Claude account answers: empty for the one the owner's own `claude` has. */
export function useClaudeAccount(): {
  account: string;
  setAccount: (id: string) => void;
} {
  const preferences = usePreferences();
  return {
    account: String(preferences.value("claudeCode.account") ?? ""),
    setAccount: (id) =>
      void preferences.set("claudeCode.account", id === "" ? null : id),
  };
}

/** Why agents could not answer on it now, in two or three words; undefined when they can, or while that is not known. */
export const notReady = (
  mode: RunsOn,
  status: ClaudeCodeStatus | undefined,
): string | undefined =>
  mode !== "claude-code" || status === undefined
    ? undefined
    : !status.installed
      ? "Not found"
      : status.signedIn === true
        ? undefined
        : "Not signed in";

/** The page to show for a tab: About, with Claude Code on it, stands in for those Claude Code sees to itself. */
export const tabNow = (
  tab: PreferenceTab,
  onClaudeCode: boolean,
): PreferenceTab =>
  onClaudeCode && NOT_ON_CLAUDE_CODE.includes(tab) ? "about" : tab;
