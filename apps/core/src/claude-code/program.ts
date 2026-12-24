// The `claude` command the owner installed and signed in to: where it is, whose account it uses, and what it has of its
// own. Workstation never reads, asks for or keeps the sign-in: Claude Code does all of that.
import { execFile } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { ClaudeCodeStatus } from "@workstation/protocol";
import { keepKeysIn } from "../fence/guard.ts";
import { given } from "../shared/given.ts";

/** How long what it said about itself counts. */
const FRESH_MS = 60_000;
const PATIENCE = 20_000;

type Said = { code: number; out: string };

/**
 * The environment Claude Code runs in: the owner's, without what another Claude session or an API key in it would change.
 * A folder of its own that the owner's shell names is kept.
 */
export function cleanEnv(
  from: NodeJS.ProcessEnv = process.env,
): Record<string, string> {
  const inside = from.CLAUDECODE !== undefined;
  return Object.fromEntries(
    Object.entries(from).filter(
      (entry): entry is [string, string] =>
        entry[1] !== undefined &&
        (!/^(CLAUDE|ANTHROPIC|WORKSTATION_)/.test(entry[0]) ||
          (entry[0] === "CLAUDE_CONFIG_DIR" && !inside)),
    ),
  );
}

type Plugin = { id: string; enabled?: boolean; installPath?: string };
type Auth = {
  loggedIn?: boolean;
  authMethod?: string;
  email?: string;
  subscriptionType?: string;
  configDirectory?: string;
};

export type Known = {
  command: string;
  version: string;
  auth: Auth;
  plugins: Plugin[];
};

export class ClaudeProgram {
  readonly #given: () => string;
  readonly #env: Record<string, string>;
  #found: Promise<string | undefined> | undefined;
  #known: { at: number; value: Promise<Known | undefined> } | undefined;

  /** `command` is the owner's own choice of program, or empty to look for it as their terminal does. */
  constructor(command: () => string, env: Record<string, string> = cleanEnv()) {
    this.#given = command;
    this.#env = env;
  }

  get env(): Record<string, string> {
    return this.#env;
  }

  #run(command: string, args: string[]): Promise<Said> {
    return new Promise((resolve) => {
      const child = execFile(
        command,
        args,
        { env: this.#env, timeout: PATIENCE, maxBuffer: 4 * 1024 * 1024 },
        (error, out) =>
          resolve({
            code: error === null ? 0 : Number(error.code) || 1,
            out,
          }),
      );
      child.stdin?.end();
    });
  }

  /** Asks the owner's shell, whose start files may put another `claude` first, such as one that picks an account. */
  async #look(): Promise<string | undefined> {
    const shell = this.#env.SHELL ?? "/bin/sh";
    const { out } = await this.#run(shell, [
      "-lic",
      "printf '\\n%s\\n' \"$(command -v claude)\"",
    ]);
    const said = out.trim().split("\n").at(-1) ?? "";
    if (said.startsWith("/") && existsSync(said)) return said;
    return (this.#env.PATH ?? "")
      .split(":")
      .map((folder) => join(folder, "claude"))
      .find((path) => path.startsWith("/") && existsSync(path));
  }

  async command(): Promise<string | undefined> {
    const own = this.#given().trim();
    if (own !== "") return existsSync(own) ? own : undefined;
    this.#found ??= this.#look();
    const found = await this.#found;
    if (found === undefined || !existsSync(found)) this.#found = undefined;
    return found;
  }

  /** What it says about itself, read again after a minute or when asked. */
  known(again = false): Promise<Known | undefined> {
    const now = Date.now();
    if (again) this.#found = undefined;
    if (again || this.#known === undefined || now - this.#known.at > FRESH_MS)
      this.#known = { at: now, value: this.#ask() };
    return this.#known.value;
  }

  async #ask(): Promise<Known | undefined> {
    const command = await this.command();
    if (command === undefined) return undefined;
    const [version, auth, plugins] = await Promise.all([
      this.#run(command, ["--version"]),
      this.#run(command, ["auth", "status"]),
      this.#run(command, ["plugin", "list", "--json"]),
    ]);
    if (version.code !== 0) return undefined;
    const account = parsed<Auth>(auth.out, {});
    if (account.configDirectory !== undefined)
      keepKeysIn(account.configDirectory);
    return {
      command,
      version: version.out.trim().split(" ")[0] ?? "",
      auth: account,
      plugins: parsed<Plugin[]>(plugins.out, []),
    };
  }

  /** The file its MCP servers for every folder are written in, and the folders of the plugins that are on. */
  async own(): Promise<{ servers: string | undefined; plugins: string[] }> {
    const known = await this.known();
    const folder = known?.auth.configDirectory;
    const usual = join(this.#env.HOME ?? "", ".claude");
    const servers =
      folder === undefined
        ? undefined
        : folder === usual && this.#env.CLAUDE_CONFIG_DIR === undefined
          ? join(this.#env.HOME ?? "", ".claude.json")
          : join(folder, ".claude.json");
    return {
      servers:
        servers !== undefined && hasServers(servers) ? servers : undefined,
      plugins: (known?.plugins ?? []).flatMap(({ enabled, installPath }) =>
        enabled !== false &&
        installPath !== undefined &&
        existsSync(installPath)
          ? [installPath]
          : [],
      ),
    };
  }

  /** Whether it is signed in to a plan, not with a key paid by use. */
  async onPlan(): Promise<boolean> {
    const { auth } = (await this.known()) ?? {};
    return auth?.loggedIn === true && auth.subscriptionType !== undefined;
  }

  /** For the page. `servers` starts each MCP server to see whether it answers, so only what shows them asks for it. */
  async status({
    again = false,
    servers = false,
  } = {}): Promise<ClaudeCodeStatus> {
    const known = await this.known(again);
    if (known === undefined) return { installed: false, plugins: [] };
    const { auth } = known;
    const list = servers
      ? await this.#run(known.command, ["mcp", "list"])
      : undefined;
    return {
      installed: true,
      command: known.command,
      version: known.version,
      signedIn: auth.loggedIn === true,
      ...given({
        account: auth.email,
        plan: auth.subscriptionType,
        method: auth.authMethod,
        servers: list && (list.code === 0 ? serversIn(list.out) : []),
      }),
      // Those that are part of Claude Code itself are not the owner's.
      plugins: known.plugins
        .filter(({ id }) => !id.endsWith("@builtin"))
        .map(({ id, enabled }) => ({ name: id, on: enabled !== false })),
    };
  }
}

/** Claude Code refuses a list of servers that is not there. */
function hasServers(file: string): boolean {
  try {
    const { mcpServers } = JSON.parse(readFileSync(file, "utf8")) as {
      mcpServers?: object;
    };
    return Object.keys(mcpServers ?? {}).length > 0;
  } catch {
    return false;
  }
}

function parsed<T>(text: string, otherwise: T): T {
  try {
    return JSON.parse(text) as T;
  } catch {
    return otherwise;
  }
}

/** The lines `claude mcp list` prints: "name: address - state". */
export const serversIn = (text: string): ClaudeCodeStatus["servers"] =>
  text.split("\n").flatMap((line) => {
    const found = /^(\S[^:]*(?::[^\s:]+)*): .+ - (.+)$/.exec(line.trim());
    return found === null
      ? []
      : [
          {
            name: found[1] as string,
            // Without the sign before it and the advice after it, which is for a terminal.
            state: (found[2] as string)
              .replace(/^[^\p{L}]+/u, "")
              .replace(/ \(.*\)$/, ""),
          },
        ];
  });
