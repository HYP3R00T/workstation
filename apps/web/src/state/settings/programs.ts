// The programs agents run on besides pi, and what of Preferences counts only on one of them: that is said beside it. What
// is Claude Code's alone is left out where no Claude Code is installed.
import type { ProviderState, RunsOn } from "@workstation/protocol";
import { createStore } from "@/lib/store.ts";
import { usePreferences } from "./preferences.tsx";

export const PROGRAM_NAMES: Record<RunsOn, string> = {
  "claude-code": "Claude Code",
  pi: "pi",
};

const claudeHere = createStore(false);

/** Core said which providers there are, and with them which programs. */
export const showPrograms = ({ providers }: ProviderState): void =>
  claudeHere.set(providers.some(({ program }) => program === true));

/** Whether Claude Code is installed here, so that its models can be chosen. */
export const useClaudeHere = claudeHere.use;

/** Whether Claude Code answers with this model. */
export const onClaude = (model: { provider: string } | undefined): boolean =>
  model?.provider === "claude-code";

/** Whether something that may be for one program, such as a setting, can do anything on this computer. */
export const countsHere = (
  item: { runsOn?: RunsOn },
  claudeHere: boolean,
): boolean => item.runsOn !== "claude-code" || claudeHere;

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
