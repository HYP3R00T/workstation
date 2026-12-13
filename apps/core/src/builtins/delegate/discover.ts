// Finding the agents installed on the machine: each adapter's programs on the PATH and in the usual install folders,
// and their versions from `--version`. Nothing reads or touches the agents' login files.

import { execFile } from "node:child_process";
import { accessSync, constants, statSync } from "node:fs";
import { homedir } from "node:os";
import { delimiter, join } from "node:path";
import type { DelegateAgentId, DelegateAgentInfo } from "@workstation/protocol";
import type { DelegateAdapter } from "./adapter.ts";
import { antigravity } from "./adapters/antigravity.ts";
import { claudeCode } from "./adapters/claude-code.ts";
import { codex } from "./adapters/codex.ts";

export const ADAPTERS: readonly DelegateAdapter[] = [
  antigravity,
  codex,
  claudeCode,
];

export function adapterFor(id: string): DelegateAdapter | undefined {
  return ADAPTERS.find((adapter) => adapter.id === id);
}

/**
 * The folders searched, in order: `WORKSTATION_DELEGATE_PATH` (tests put fake agents there), the PATH, then install
 * folders a service's PATH often lacks.
 */
function folders(): string[] {
  const home = homedir();
  return [
    ...(process.env.WORKSTATION_DELEGATE_PATH ?? "").split(delimiter),
    ...(process.env.PATH ?? "").split(delimiter),
    join(home, ".local", "bin"),
    join(home, ".npm-global", "bin"),
    join(home, ".local", "share", "mise", "shims"),
    join(home, ".bun", "bin"),
    join(home, ".cargo", "bin"),
    "/usr/local/bin",
    "/usr/bin",
  ].filter((folder) => folder !== "");
}

/** The first executable file named one of `names`. */
export function findProgram(names: readonly string[]): string | undefined {
  const searched = folders();
  for (const name of names)
    for (const folder of searched) {
      const path = join(folder, name);
      try {
        if (!statSync(path).isFile()) continue;
        accessSync(path, constants.X_OK);
        return path;
      } catch {}
    }
  return undefined;
}

const versions = new Map<string, Promise<string | undefined>>();

/** A program's `--version`, first line, asked once per path. */
function versionOf(path: string): Promise<string | undefined> {
  let known = versions.get(path);
  if (known === undefined) {
    known = new Promise((resolve) => {
      execFile(
        path,
        ["--version"],
        { timeout: 10_000, env: childEnv() },
        (error, stdout) => {
          const line = stdout.toString().trim().split("\n")[0];
          resolve(error === null && line ? line : undefined);
        },
      );
    });
    versions.set(path, known);
  }
  return known;
}

/** Every adapter's agent, found or not, with its version when found. */
export async function detectAgents(): Promise<DelegateAgentInfo[]> {
  return Promise.all(
    ADAPTERS.map(async (adapter) => {
      const path = findProgram(adapter.binaries);
      const version = path === undefined ? undefined : await versionOf(path);
      return {
        id: adapter.id,
        label: adapter.label,
        found: path !== undefined,
        ...(path === undefined ? {} : { path }),
        ...(version === undefined ? {} : { version }),
      };
    }),
  );
}

export function programFor(id: DelegateAgentId): string | undefined {
  const adapter = adapterFor(id);
  return adapter === undefined ? undefined : findProgram(adapter.binaries);
}

/**
 * The environment a delegated agent gets: Core's, without Claude Code's and Anthropic's variables (but the account's folder), so a Claude Code
 * child does not think it is nested in another and no key of Core's reaches an agent that signs in on its own.
 */
export function childEnv(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {};
  for (const [key, value] of Object.entries(process.env))
    if (
      // CLAUDE_CONFIG_DIR picks Claude Code's account, so it stays.
      (!key.startsWith("CLAUDE") || key === "CLAUDE_CONFIG_DIR") &&
      !key.startsWith("ANTHROPIC") &&
      key !== "WORKSTATION_DELEGATE_PATH"
    )
      env[key] = value;
  return env;
}
