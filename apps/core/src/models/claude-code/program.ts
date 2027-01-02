// The `claude` command the owner installed and signed in to: where it is, whose account it uses, and what it has of its
// own. Workstation never reads, asks for or keeps the sign-in: Claude Code does all of that.
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import type {
  ClaudeCodeAccount,
  ClaudeCodeStatus,
} from "@workstation/protocol";
import { RequestError } from "../../base/shared/errors.ts";
import { given } from "../../base/shared/given.ts";
import type { Plugin as Installed } from "../../base/shared/plugins.ts";
import { keepKeysIn } from "../../safety/fence/guard.ts";
import type { ClaudeAccounts } from "./accounts/accounts.ts";
import { askPlan } from "./accounts/plan-use.ts";
import { type ClaudeHooks, hooksIn } from "./own-things/own-hooks.ts";

/** How long what it said about itself counts. */
const FRESH_MS = 60_000;
const PATIENCE = 20_000;
/** A plugin may have to be fetched first. */
const INSTALLING = 120_000;

/** Its programs cannot change the owner's own Claude Code. */
const IN_DEV = process.env.WORKSTATION_DEV !== undefined;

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

/** What an answer starts with. */
export type Answering = {
  command: string;
  account: string;
  env: Record<string, string>;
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
  /** When it was last looked for and not found. */
  #missing = 0;
  #known:
    | { at: number; by: string; value: Promise<Known | undefined> }
    | undefined;
  /** What it said last, for those who need not wait for news. */
  #last: Known | undefined;
  readonly #accounts: ClaudeAccounts | undefined;
  readonly #chosen: () => string;
  /** Who is signed in to each added account, by its folder. */
  readonly #auths = new Map<string, { at: number; value: Promise<Auth> }>();

  /**
   * `command` is the owner's own choice of program, or empty to look for it as their terminal does. `chosen` is the
   * added account in use, or empty for the one their terminal's `claude` has.
   */
  constructor(
    command: () => string,
    env: Record<string, string> = cleanEnv(),
    accounts?: ClaudeAccounts,
    chosen: () => string = () => "",
  ) {
    this.#given = command;
    this.#env = env;
    this.#accounts = accounts;
    this.#chosen = chosen;
  }

  /** The added account in use; undefined for the owner's own, also where the chosen one was removed. */
  get #account(): string | undefined {
    return this.#accounts?.folder(this.#chosen());
  }

  /** Which one that is, empty for the owner's own. */
  get used(): string {
    return this.#account === undefined ? "" : this.#chosen();
  }

  /** What Claude Code answers in: with the account in use. */
  get env(): Record<string, string> {
    return this.#envOf(this.#account);
  }

  #envOf(folder: string | undefined): Record<string, string> {
    return folder === undefined
      ? this.#env
      : { ...this.#env, CLAUDE_CONFIG_DIR: folder };
  }

  #run(
    command: string,
    args: string[],
    env = this.#env,
    {
      cwd,
      input,
      patience = PATIENCE,
      errors = false,
    }: {
      cwd?: string;
      input?: string;
      patience?: number;
      /** With what it says of what went wrong. */
      errors?: boolean;
    } = {},
  ): Promise<Said> {
    return new Promise((resolve) => {
      const child = execFile(
        command,
        args,
        {
          env,
          timeout: patience,
          maxBuffer: 4 * 1024 * 1024,
          ...given({ cwd }),
        },
        (error, out, wrong) =>
          resolve({
            code: error === null ? 0 : Number(error.code) || 1,
            out: errors ? `${out}\n${wrong}`.trim() : out,
          }),
      );
      child.stdin?.on("error", () => {});
      child.stdin?.end(input);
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
    return this.#onPath();
  }

  #onPath(): string | undefined {
    return (this.#env.PATH ?? "")
      .split(":")
      .map((folder) => join(folder, "claude"))
      .find((path) => path.startsWith("/") && existsSync(path));
  }

  /** Whether it is on this computer. Asked often, so the owner's shell is only asked where it is nowhere in sight. */
  async installed(): Promise<boolean> {
    const own = this.#given().trim();
    if (own !== "") return existsSync(own);
    if (process.env.WORKSTATION_FIND_CLAUDE === "0") return false;
    if (this.#onPath() !== undefined) return true;
    if (Date.now() - this.#missing < FRESH_MS) return false;
    const found = (await this.command()) !== undefined;
    this.#missing = found ? 0 : Date.now();
    return found;
  }

  async command(): Promise<string | undefined> {
    const own = this.#given().trim();
    if (own !== "") return existsSync(own) ? own : undefined;
    if (process.env.WORKSTATION_FIND_CLAUDE === "0") return undefined;
    this.#found ??= this.#look();
    const found = await this.#found;
    if (found === undefined || !existsSync(found)) this.#found = undefined;
    return found;
  }

  /**
   * What an answer starts with: the program, and the account it uses. That is `own`, the one chosen for its conversation
   * alone, as long as somebody is signed in to it; otherwise the one in use.
   */
  async answering(own?: string): Promise<Answering> {
    if (own !== undefined && own !== this.used && (await this.#signedIn(own))) {
      const command = await this.command();
      if (command !== undefined)
        return {
          command,
          account: own,
          env: this.#envOf(this.#accounts?.folder(own)),
        };
    }
    const command = await this.needed();
    return { command, account: this.used, env: this.env };
  }

  async #signedIn(id: string): Promise<boolean> {
    if (!this.has(id)) return false;
    // A sign-in may have come since.
    if (this.#last?.auth.loggedIn === false) this.#known = undefined;
    const known = await this.known();
    if (known === undefined) return false;
    const folder = this.#accounts?.folder(id);
    const auth =
      folder === undefined
        ? known.auth
        : await this.#authOf(known.command, folder);
    return auth.loggedIn === true;
  }

  /** The command, or why there is none. */
  async needed(): Promise<string> {
    const command = await this.ready();
    if (command === undefined)
      throw new Error(
        "Claude Code is not installed, or not where Workstation looks. Install it, run `claude` in a terminal and sign in, then try again.",
      );
    return command;
  }

  /** The command to answer with. Refuses an added account nobody is signed in to, before its session is touched. */
  async ready(): Promise<string | undefined> {
    const command = await this.command();
    const folder = this.#account;
    if (
      command !== undefined &&
      folder !== undefined &&
      (await this.#authOf(command, folder)).loggedIn !== true
    )
      throw new Error(
        "Nobody is signed in to the chosen Claude account. Sign in to it, or choose another, in Preferences › Models & providers.",
      );
    return command;
  }

  /** Asked anew each time while nobody is signed in, since that is about to change. */
  async #authOf(command: string, folder: string, again = false): Promise<Auth> {
    const now = Date.now();
    const known = this.#auths.get(folder);
    if (!again && known !== undefined && now - known.at <= FRESH_MS) {
      const auth = await known.value;
      if (auth.loggedIn === true) return auth;
    }
    const value = this.#run(
      command,
      ["auth", "status"],
      this.#envOf(folder),
    ).then(({ out }) => parsed<Auth>(out, {}));
    this.#auths.set(folder, { at: now, value });
    return value;
  }

  /** The owner's own account first, then those they added. Their own is left out while it is signed out and not needed. */
  async #list(
    { command, auth }: Known,
    again: boolean,
  ): Promise<ClaudeCodeAccount[]> {
    const added = (this.#accounts?.list() ?? []).map(async (id) => {
      const folder = this.#accounts?.folder(id) ?? "";
      const found = await this.#authOf(command, folder, again);
      return {
        ...this.#accountOf(id, found),
        ...(found.loggedIn === true
          ? {}
          : { signIn: signInWith(command, folder) }),
      };
    });
    const others = await Promise.all(added);
    if (auth.loggedIn !== true && others.length > 0 && this.used !== "")
      return others;
    return [
      {
        ...this.#accountOf("", auth),
        ...(auth.loggedIn === true || IN_DEV
          ? {}
          : { signIn: signInWith(command) }),
      },
      ...others,
    ];
  }

  #accountOf(id: string, auth: Auth): ClaudeCodeAccount {
    return {
      id,
      signedIn: auth.loggedIn === true,
      ...given({
        name: this.#accounts?.name(id),
        account: auth.email,
        plan: auth.subscriptionType,
      }),
    };
  }

  /** What the owner calls it from now on. */
  nameAccount(id: string, name: string): void {
    if (this.#accounts === undefined || !this.has(id))
      throw new RequestError(404, "No such account.");
    this.#accounts.rename(id, name);
  }

  has(id: string): boolean {
    return id === "" || this.#accounts?.folder(id) !== undefined;
  }

  /** How much of an account's plan is used, whether or not it is the one in use. */
  async planUse(id: string): ReturnType<typeof askPlan> {
    if (!this.has(id)) throw new RequestError(404, "No such account.");
    const known = await this.known();
    if (known === undefined)
      throw new RequestError(409, "Claude Code was not found.");
    const folder = this.#accounts?.folder(id);
    const auth =
      folder === undefined
        ? known.auth
        : await this.#authOf(known.command, folder);
    if (auth.loggedIn !== true)
      throw new RequestError(409, "Nobody is signed in to this account.");
    if (auth.subscriptionType === undefined)
      throw new RequestError(409, "This account pays by use and has no plan.");
    return askPlan(known.command, this.#envOf(folder));
  }

  /** One more account, for the owner to sign in to with the command that comes with it. */
  addAccount(): string {
    if (this.#accounts === undefined)
      throw new RequestError(404, "No accounts can be added here.");
    return this.#accounts.add();
  }

  /**
   * Has Claude Code sign out of it, and takes it off the list. The owner's own `claude` is signed out in their terminal
   * too. Gives the account to go on with when it was the one in use: another one somebody is signed in to, if any.
   */
  async removeAccount(id: string): Promise<string | undefined> {
    if (!this.has(id)) throw new RequestError(404, "No such account.");
    if (id === "" && IN_DEV)
      throw new RequestError(
        409,
        "Workstation Dev cannot change your terminal's Claude Code. Remove it in the installed Workstation, or run `claude auth logout`.",
      );
    const command = await this.command();
    if (command === undefined)
      throw new RequestError(
        409,
        "Claude Code was not found, so it cannot sign out.",
      );
    const inUse = this.used === id;
    const env = this.#envOf(this.#accounts?.folder(id));
    const signedIn = async () =>
      parsed<Auth>((await this.#run(command, ["auth", "status"], env)).out, {})
        .loggedIn === true;
    if (await signedIn()) {
      await this.#run(command, ["auth", "logout"], env);
      if (await signedIn())
        throw new RequestError(502, "Claude Code could not sign out of it.");
    }
    if (id === "") this.#known = undefined;
    else {
      this.#auths.delete(this.#accounts?.folder(id) ?? "");
      this.#accounts?.remove(id);
    }
    if (!inUse) return undefined;
    const { accounts } = await this.status();
    return accounts.find((one) => one.signedIn)?.id ?? "";
  }

  /** What it says about itself, read again after a minute or when asked. */
  known(again = false): Promise<Known | undefined> {
    const now = Date.now();
    if (again) {
      this.#found = undefined;
      this.#missing = 0;
    }
    // Another program was chosen in Preferences.
    const by = this.#given();
    const other = this.#known !== undefined && this.#known.by !== by;
    if (other) this.#last = undefined;
    if (
      again ||
      other ||
      this.#known === undefined ||
      now - this.#known.at > FRESH_MS
    )
      this.#known = {
        at: now,
        by,
        value: this.#ask().then((said) => {
          if (this.#given() === by) this.#last = said;
          return said;
        }),
      };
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

  /** The file the owner's own `claude` keeps its MCP servers in, whichever account answers. */
  async serversFile(): Promise<string | undefined> {
    const folder = (await this.known())?.auth.configDirectory;
    const home = this.#env.HOME ?? "";
    return folder === undefined
      ? undefined
      : folder === join(home, ".claude") &&
          this.#env.CLAUDE_CONFIG_DIR === undefined
        ? join(home, ".claude.json")
        : join(folder, ".claude.json");
  }

  /** Where the account that answers has its sign-ins, also those to MCP servers. */
  async signInFolder(): Promise<string | undefined> {
    return this.#account ?? (await this.known())?.auth.configDirectory;
  }

  /** The hooks in the settings of the owner's own `claude`. */
  async hooks(): Promise<ClaudeHooks> {
    const folder = (await this.known())?.auth.configDirectory;
    return folder === undefined ? {} : hooksIn(join(folder, "settings.json"));
  }

  /** The owner's plugins that are on in Claude Code, without those that are part of it. Those known a minute ago do. */
  async plugins(): Promise<Installed[]> {
    const asked = this.known();
    return ((this.#last ?? (await asked))?.plugins ?? []).flatMap(
      ({ id, enabled, installPath }) =>
        enabled !== false &&
        !id.endsWith("@builtin") &&
        installPath !== undefined &&
        existsSync(installPath)
          ? [{ id, folder: installPath }]
          : [],
    );
  }

  /** Runs one of its commands that change what the owner's own `claude` has. `out` is all it said. */
  async runOwn(
    args: readonly string[],
    options: {
      cwd?: string;
      input?: string;
      env?: Record<string, string>;
    } = {},
  ): Promise<Said> {
    const command = await this.command();
    if (command === undefined)
      throw new RequestError(409, "Claude Code was not found.");
    return this.#run(
      command,
      [...args],
      { ...this.#env, ...options.env },
      {
        ...options,
        patience: INSTALLING,
        errors: true,
      },
    );
  }

  /** Whether it is signed in to a plan, not with a key paid by use. */
  async onPlan(): Promise<boolean> {
    const known = await this.known();
    const folder = this.#account;
    const auth =
      known === undefined || folder === undefined
        ? known?.auth
        : await this.#authOf(known.command, folder);
    return auth?.loggedIn === true && auth.subscriptionType !== undefined;
  }

  /** For the page. */
  async status({ again = false } = {}): Promise<ClaudeCodeStatus> {
    // A sign-in may have come since.
    if (this.#last?.auth.loggedIn === false) this.#known = undefined;
    const known = await this.known(again);
    if (known === undefined) return { installed: false, accounts: [] };
    const accounts = await this.#list(known, again);
    const folder = this.#account;
    const auth =
      folder === undefined
        ? known.auth
        : await this.#authOf(known.command, folder);
    return {
      installed: true,
      command: known.command,
      version: known.version,
      signedIn: auth.loggedIn === true,
      ...given({
        account: auth.email,
        plan: auth.subscriptionType,
        method: auth.authMethod,
      }),
      accounts,
    };
  }
}

const quoted = (text: string) => `'${text.replaceAll("'", "'\\''")}'`;
/** Claude Code's own sign-in, for the owner to run in a terminal. */
const signInWith = (command: string, folder?: string) =>
  `${folder === undefined ? "" : `CLAUDE_CONFIG_DIR=${quoted(folder)} `}${quoted(command)} auth login`;

function parsed<T>(text: string, otherwise: T): T {
  try {
    return JSON.parse(text) as T;
  } catch {
    return otherwise;
  }
}
