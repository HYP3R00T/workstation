// Claude Code as Core opens it: what it follows in Preferences, and where it keeps its sessions.
import type { Logger } from "../../base/logging/logger.ts";
import type { PreferencesStore } from "../../base/preferences/store.ts";
import { inBackground } from "../../base/shared/in-background.ts";
import { ClaudeAccounts } from "./accounts/accounts.ts";
import { ClaudeCode } from "./claude-code.ts";
import { Mode } from "./mode.ts";
import { ClaudeProgram, cleanEnv } from "./program.ts";

export async function openClaudeCode(options: {
  folder: string;
  /** What agents can read and not change (own-skills.ts). */
  shared: string;
  /** Where the accounts the owner adds are. */
  accounts: string;
  preferences: PreferencesStore;
  shorten: (command: string) => Promise<string | undefined>;
  /** Besides the owner's own environment, for tests. */
  env?: Readonly<Record<string, string>> | undefined;
  log: Logger;
}): Promise<{ claude: ClaudeCode; mode: Mode }> {
  const { folder, shared, preferences, shorten, log } = options;
  const program = new ClaudeProgram(
    () => String(preferences.value("claudeCode.command") ?? ""),
    { ...cleanEnv(), ...options.env },
    new ClaudeAccounts(options.accounts, log),
    () => accountIn(preferences),
  );
  return {
    claude: await ClaudeCode.open({ folder, shared, program, shorten, log }),
    mode: new Mode(
      () => preferences.value("agents.runsOn"),
      () => preferences.value("claudeCode.model"),
    ),
  };
}

const accountIn = (preferences: PreferencesStore): string =>
  String(preferences.value("claudeCode.account") ?? "");

/** Calls `changed` whenever the owner has another Claude account answer. */
export function followAccount(
  preferences: PreferencesStore,
  changed: (from: string, to: string) => void,
): () => void {
  let before = accountIn(preferences);
  return preferences.subscribe(() => {
    const now = accountIn(preferences);
    if (now === before) return;
    const from = before;
    before = now;
    changed(from, now);
  });
}

/** Calls `changed` whenever the owner has agents run on the other program. */
export function followMode(
  preferences: PreferencesStore,
  mode: Mode,
  log: Logger,
  changed: () => Promise<void>,
): () => void {
  let before = mode.claude;
  return preferences.subscribe(() => {
    if (mode.claude === before) return;
    before = mode.claude;
    inBackground(changed(), log, "take the other program for agents");
  });
}
