// Which program the agents run on, and what of Preferences counts on it: only that is shown. What the other program
// alone would do something with is left out whole, and its value stays for when it is that one's turn.
import type { ClaudeCodeStatus } from "@workstation/protocol";
import type { PreferenceTab, RunsOn } from "@workstation/protocol/settings";
import { usePreferences } from "./preferences.tsx";

export type { RunsOn };

/** What there is to choose from, in the switch on About and in the status bar. */
export const MODES: readonly {
  value: RunsOn;
  label: string;
}[] = [
  { value: "claude-code", label: "Claude Code" },
  { value: "pi", label: "pi" },
];

/** Claude Code has accounts and MCP servers of its own. */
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

/** Whether something that names the program it is for, such as a setting, does anything on this one. */
export const countsOn = (item: { runsOn?: RunsOn }, mode: RunsOn): boolean =>
  item.runsOn === undefined || item.runsOn === mode;

/** A saved provider/model as Core reads it on this program: nothing where it is one of the other's. */
export const modelOn = (saved: string, onClaudeCode: boolean): string =>
  saved.includes("/") && saved.startsWith("claude-code/") !== onClaudeCode
    ? ""
    : saved;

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
