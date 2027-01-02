// The programs agents run on besides pi, and what of Preferences counts only on one of them: that is said beside it. What
// is Claude Code's alone is left out where no Claude Code is installed.
import type {
  ProviderProgram,
  ProviderState,
  RunsOn,
} from "@workstation/protocol";
import { createStore } from "@/lib/store.ts";
import { usePreferences } from "./preferences.tsx";

export const PROGRAM_NAMES: Record<RunsOn, string> = {
  "claude-code": "Claude Code",
  pi: "pi",
};

const claudeHere = createStore(false);
const programs = createStore<Readonly<Record<string, ProviderProgram>>>({});

/** Core said which providers there are, and with them which programs. */
export const showPrograms = ({ providers }: ProviderState): void => {
  claudeHere.set(providers.some(({ program }) => program !== undefined));
  programs.set(
    Object.fromEntries(
      providers.flatMap(({ id, program }) =>
        program === undefined ? [] : [[id, program]],
      ),
    ),
  );
};

/** Whether Claude Code is installed here, so that its models can be chosen. */
export const useClaudeHere = claudeHere.use;

/** What is special in the program that answers with a model; undefined for pi. */
export const useProgramOf = (
  model: { provider: string } | undefined,
): ProviderProgram | undefined => programs.use()[model?.provider ?? ""];

/** Whether something that may be for one program, such as a setting, can do anything on this computer. */
export const countsHere = (
  item: { runsOn?: RunsOn },
  claudeHere: boolean,
): boolean => item.runsOn !== "claude-code" || claudeHere;

/** The Claude account in use, empty for the one the owner's own `claude` has: a conversation may have another. */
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
