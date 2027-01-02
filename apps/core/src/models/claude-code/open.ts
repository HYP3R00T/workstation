// Claude Code as Core opens it: what it follows in Preferences, and where it keeps its sessions.
import type { Logger } from "../../base/logging/logger.ts";
import type { PreferencesStore } from "../../base/preferences/store.ts";
import { ClaudeAccounts } from "./accounts/accounts.ts";
import { ClaudeCode } from "./claude-code.ts";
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
}): Promise<ClaudeCode> {
  const { folder, shared, preferences, shorten, log } = options;
  const program = new ClaudeProgram(
    () => String(preferences.value("claudeCode.command") ?? ""),
    { ...cleanEnv(), ...options.env },
    new ClaudeAccounts(options.accounts, log),
    () => accountIn(preferences),
  );
  return ClaudeCode.open({ folder, shared, program, shorten, log });
}

const accountIn = (preferences: PreferencesStore): string =>
  String(preferences.value("claudeCode.account") ?? "");

/** Calls `changed` whenever the owner gives a setting another text. */
export function follow(
  preferences: PreferencesStore,
  key: string,
  changed: (from: string, to: string) => void,
): () => void {
  const read = () => String(preferences.value(key) ?? "");
  let before = read();
  return preferences.subscribe(() => {
    const now = read();
    if (now === before) return;
    const from = before;
    before = now;
    changed(from, now);
  });
}
