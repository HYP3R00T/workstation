// What Claude Code brings to a conversation, at two levels. This computer's are those the owner has for every folder
// (`--scope user`), their Claude account's connectors, and their plugins. A project's are those Claude Code keeps for
// its folder (`--scope local`), under a name of their own, so that each has its own sign-in. Claude Code stores them
// and signs in; Workstation runs its commands, and keeps only what is switched off. docs/designs/claude-code.md
import { createHash } from "node:crypto";
import {
  existsSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import type {
  ClaudePlugin,
  Connection,
  ConnectionLevel,
  Connections as Listed,
} from "@workstation/protocol";
import { RequestError } from "../shared/errors.ts";
import { given } from "../shared/given.ts";
import { pluginKey } from "../shared/plugins.ts";
import { type AddCommand, readAddCommand, serviceIn } from "./add-command.ts";
import { OnceReady } from "./once-ready.ts";
import { pluginEntry } from "./plugin-list.ts";
import { Probe, type ServerSaid } from "./probe.ts";
import type { ClaudeProgram } from "./program.ts";

const FRESH_MS = 60_000;
/** How long the owner has for a sign-in. */
const SIGN_IN_MS = 5 * 60_000;
const ACCOUNT_PAGE = "https://claude.ai/settings/connectors";
const ACCOUNT = /^claude\.ai /;
const PLUGIN = /^plugin:([^:]+):(.+)$/;

type Servers = Record<string, unknown>;
type Switches = Readonly<Record<string, boolean>> | undefined;

/** Where it is asked for: a project, or this computer without one, and the switches there. */
export type Place = {
  project?: { id: string; name: string; folder: string | undefined };
  switches: { computer: Switches; project: Switches };
};

/** What a conversation is started with. */
export type Brought = {
  /** The file with those for every folder. */
  servers: string | undefined;
  /** Those of its project, which Claude Code would leave out. */
  projectServers: Servers;
  plugins: string[];
  /** The servers that are off here. */
  withheld: string[];
  /** Changes with what they are set to, or when one was signed in to. */
  mark: string;
};

/** A project's own is another one than the computer's of the same name. */
const onceKey = (name: string, project: string | undefined) =>
  project === undefined ? name : `${project}/${name}`;

export const connectionKey = (name: string) => `connection:${name}`;

const isOn = ({ switches }: Place, key: string): boolean =>
  switches.project?.[key] ?? switches.computer?.[key] ?? true;

/** What a server is, whatever it is called: its address, or its command. */
const reachOf = (config: unknown): string | undefined => {
  const { url, command, args } = (config ?? {}) as Record<string, unknown>;
  return typeof url === "string"
    ? url.replace(/\/+$/, "")
    : typeof command === "string"
      ? JSON.stringify([command, args ?? []])
      : undefined;
};

/**
 * The computer's servers that a project has one of its own in place of, by their names: the same address or command,
 * or the same service by its name (`github-career` for `github` and `claude.ai GitHub`). A switch of the project's own
 * keeps the computer's there.
 */
export function replaced(
  names: Iterable<string>,
  usual: Servers,
  mine: Servers,
  place: Place,
): Map<string, string> {
  const own = Object.entries(mine)
    .filter(([name]) => isOn(place, connectionKey(name)))
    .map(([name, config]) => ({
      name,
      reach: reachOf(config),
      service: serviceIn(name, place.project?.name).toLowerCase(),
    }));
  return new Map(
    [...new Set(names)].flatMap((name): [string, string][] => {
      if (
        name in mine ||
        PLUGIN.test(name) ||
        place.switches.project?.[connectionKey(name)] === true
      )
        return [];
      const reach = reachOf(usual[name]);
      const service = name.replace(ACCOUNT, "").toLowerCase();
      const by = own.find(
        (one) =>
          one.service === service ||
          (reach !== undefined && one.reach === reach),
      );
      return by === undefined ? [] : [[name, by.name]];
    }),
  );
}

/** How Claude Code names a server's tools, all of them. */
export const toolsOfServer = (name: string): string =>
  `mcp__${name.replace(/[^A-Za-z0-9_-]/g, "_")}`;

/** The folder Claude Code keeps a project's own servers by: that of the repository it is in, also for a worktree. */
export function keptBy(folder: string): string {
  let at: string;
  try {
    at = realpathSync(folder);
  } catch {
    return folder;
  }
  for (let up = at; ; up = dirname(up)) {
    const git = join(up, ".git");
    if (existsSync(git)) {
      if (statSync(git).isDirectory()) return up;
      const main = /^gitdir: (.+)\/\.git\/worktrees\//.exec(
        readFileSync(git, "utf8"),
      )?.[1];
      return main ?? up;
    }
    if (dirname(up) === up) return at;
  }
}

type Kept = {
  mcpServers?: Servers;
  projects?: Record<string, { mcpServers?: Servers }>;
};

export class ClaudeConnections {
  readonly #program: ClaudeProgram;
  readonly #folder: string;
  readonly #onceReady: OnceReady;
  readonly #seen = new Map<
    string,
    { at: number; said: Promise<ServerSaid[]> }
  >();
  readonly #signingIn = new Map<string, () => void>();
  /** Goes up with each change, so that a quiet conversation is started again for it. */
  #changes = 0;

  /** `folder` is where files for a start may be written, out of agents' reach. */
  constructor(program: ClaudeProgram, folder: string) {
    this.#program = program;
    this.#folder = folder;
    this.#onceReady = new OnceReady(join(folder, "once-ready.names"));
  }

  async #kept(): Promise<{ file?: string | undefined; kept: Kept }> {
    const file = await this.#program.serversFile();
    if (file === undefined) return { kept: {} };
    try {
      return { file, kept: JSON.parse(readFileSync(file, "utf8")) as Kept };
    } catch {
      return { file, kept: {} };
    }
  }

  #ofProject(kept: Kept, { project }: Place): Servers {
    return project?.folder === undefined
      ? {}
      : (kept.projects?.[keptBy(project.folder)]?.mcpServers ?? {});
  }

  async brought(place: Place): Promise<Brought> {
    const { file, kept } = await this.#kept();
    const mine = this.#ofProject(kept, place);
    const all = await this.#program.plugins();
    const plugins = all.filter(({ id }) => isOn(place, pluginKey(id)));
    const { computer = {}, project = {} } = place.switches;
    // Also those of the account and of plugins, which only Claude Code can name.
    const switched = new Set(
      [...Object.keys(computer), ...Object.keys(project)]
        .filter((key) => key.startsWith("connection:") && !isOn(place, key))
        .map((key) => key.slice("connection:".length)),
    );
    const usual = kept.mcpServers ?? {};
    const known = [...Object.keys(usual), ...this.#onceReady.names];
    for (const name of replaced(known, usual, mine, place).keys())
      switched.add(name);
    return {
      servers: Object.keys(usual).length > 0 ? file : undefined,
      projectServers: Object.fromEntries(
        Object.entries(mine).filter(([name]) => !switched.has(name)),
      ),
      plugins: plugins.map(({ folder }) => folder),
      withheld: [...switched].sort(),
      mark: createHash("sha256")
        .update(JSON.stringify([usual, mine, this.#changes]))
        .digest("hex"),
    };
  }

  async #probe(place: Place): Promise<Probe> {
    const command = await this.#program.command();
    if (command === undefined)
      throw new RequestError(409, "Claude Code was not found.");
    // All of them, also those that are off: the list says so of each.
    const { servers, projectServers } = await this.brought(place);
    const plugins = await this.#program.plugins();
    const file = join(this.#folder, `asked-${crypto.randomUUID()}.mcp`);
    const { kept } = await this.#kept();
    const mine = { ...projectServers, ...this.#ofProject(kept, place) };
    // In a file, not on the command line, which other programs can read.
    writeFileSync(file, JSON.stringify({ mcpServers: mine }), { mode: 0o600 });
    const probe = new Probe(
      command,
      [
        ...["--mcp-config", file, ...(servers === undefined ? [] : [servers])],
        ...plugins.flatMap(({ folder }) => ["--plugin-dir", folder]),
      ],
      {
        cwd: place.project?.folder ?? this.#folder,
        env: this.#program.env,
      },
    );
    // It has read the file by its first answer.
    void probe
      .servers()
      .catch(() => {})
      .finally(() => rmSync(file, { force: true }));
    return probe;
  }

  #ask(place: Place, again: boolean): Promise<ServerSaid[]> {
    const key = place.project?.id ?? "";
    const seen = this.#seen.get(key);
    if (!again && seen !== undefined && Date.now() - seen.at < FRESH_MS)
      return seen.said;
    const said = (async () => {
      const probe = await this.#probe(place);
      try {
        return await probe.settled();
      } finally {
        probe.end();
      }
    })();
    this.#seen.set(key, { at: Date.now(), said });
    said.catch(() => this.#seen.delete(key));
    return said;
  }

  async list(place: Place, again = false): Promise<Listed> {
    if ((await this.#program.command()) === undefined)
      return { connections: [], plugins: [] };
    const [said, { kept }, plugins] = await Promise.all([
      this.#ask(place, again),
      this.#kept(),
      this.#program.plugins(),
    ]);
    const mine = this.#ofProject(kept, place);
    const once = (name: string) =>
      onceKey(name, name in mine ? place.project?.id : undefined);
    this.#onceReady.add(
      said
        .filter(({ status }) => STATES[status] === "ready")
        .map(({ name }) => once(name)),
    );
    const inPlace = replaced(
      said.map(({ name }) => name),
      kept.mcpServers ?? {},
      mine,
      place,
    );
    const switches = (key: string) => ({
      key,
      computer: place.switches.computer?.[key] ?? true,
      ...given({ project: place.switches.project?.[key] }),
    });
    const connections = said
      // A plugin's own placeholder, for a service the owner would fill in.
      .filter(({ error }) => !/^No URL configured/.test(error ?? ""))
      .map(
        (server): Connection => ({
          ...switches(connectionKey(server.name)),
          ...placeOf(server.name, mine),
          name: server.name,
          state: STATES[server.status] ?? "failed",
          wasReady: this.#onceReady.has(once(server.name)),
          ...given({
            problem:
              server.status === "failed" ? quiet(server.error) : undefined,
            replacedBy: inPlace.get(server.name),
          }),
          tools: (server.tools ?? []).map(({ name }) => name).sort(),
          removable:
            server.name in mine || server.name in (kept.mcpServers ?? {}),
        }),
      );
    return {
      connections: connections.sort(
        (a, b) =>
          ORDER.indexOf(a.state) - ORDER.indexOf(b.state) ||
          a.label.localeCompare(b.label),
      ),
      plugins: plugins
        .map(({ id }): ClaudePlugin => pluginEntry(id, place))
        .sort((a, b) => a.label.localeCompare(b.label)),
    };
  }

  /** What a pasted command would do. */
  check(line: string, { project }: Place): AddCommand {
    if (project !== undefined && project.folder === undefined)
      throw new RequestError(400, "This project has no folder.");
    return readAddCommand(line, project?.name);
  }

  /** Runs it. Only a route for the owner's own sign-ins calls this. */
  async add(
    line: string,
    place: Place,
    secret: string | undefined,
  ): Promise<AddCommand & { plugin?: string }> {
    const asked = this.check(line, place);
    if (asked.needsSecret && secret === undefined)
      throw new RequestError(400, "It needs the client secret.");
    const { kept } = await this.#kept();
    if (
      asked.name in (kept.mcpServers ?? {}) ||
      asked.name in this.#ofProject(kept, place)
    )
      throw new RequestError(409, `There is already one called ${asked.name}.`);
    const before = new Set((await this.#program.plugins()).map(({ id }) => id));
    await this.#run(
      asked.config === undefined
        ? asked.shown.split(" ").slice(1)
        : [
            ...["mcp", "add-json", "--scope"],
            place.project === undefined ? "user" : "local",
            ...(asked.needsSecret ? ["--client-secret"] : []),
            ...[asked.name, "-"],
          ],
      {
        cwd: place.project?.folder,
        input:
          asked.config === undefined ? undefined : JSON.stringify(asked.config),
        env: secret === undefined ? {} : { MCP_CLIENT_SECRET: secret },
        keys: [...asked.keys, ...(secret === undefined ? [] : [secret])],
      },
    );
    await this.#changed();
    const plugin = (await this.#program.plugins()).find(
      ({ id }) => !before.has(id),
    )?.id;
    return { ...asked, ...given({ plugin }) };
  }

  /** Takes away one that was added with `claude mcp add`, and its sign-in. */
  async remove(name: string, place: Place): Promise<void> {
    const { kept } = await this.#kept();
    const level: ConnectionLevel | undefined =
      name in this.#ofProject(kept, place)
        ? "project"
        : name in (kept.mcpServers ?? {})
          ? "computer"
          : undefined;
    if (level === undefined)
      throw new RequestError(404, "It was not added here.");
    const cwd = place.project?.folder;
    // There may be no sign-in to take back.
    await this.#run(["mcp", "logout", name], { cwd }).catch(() => {});
    await this.#run(
      [
        ...["mcp", "remove", "--scope", level === "project" ? "local" : "user"],
        name,
      ],
      { cwd },
    );
    this.#onceReady.forget(
      onceKey(name, level === "project" ? place.project?.id : undefined),
    );
    await this.#changed();
  }

  /** Starts a sign-in, and gives the page for it. Claude Code waits for the owner to come back from there. */
  async signIn(name: string, place: Place): Promise<{ url: string }> {
    this.#signingIn.get(name)?.();
    const probe = await this.#probe(place);
    try {
      const found = (await probe.settled(name)).find(
        (server) => server.name === name,
      );
      if (found === undefined)
        throw new RequestError(404, `There is no connection ${name}.`);
      const said = await probe
        .ask({ subtype: "mcp_authenticate", serverName: name })
        .catch((error: Error) => {
          if (ACCOUNT.test(name)) return {};
          throw new RequestError(502, quiet(error.message) ?? "It failed.");
        });
      const url = (said as { authUrl?: string }).authUrl;
      if (url === undefined || !/^https?:\/\//.test(url)) {
        if (!ACCOUNT.test(name))
          throw new RequestError(502, "It gave no page to sign in on.");
        probe.end();
        // The account's connectors are signed in to on its own page.
        this.#seen.clear();
        return { url: ACCOUNT_PAGE };
      }
      this.#follow(name, probe);
      return { url };
    } catch (error) {
      probe.end();
      throw error;
    }
  }

  /** Stays until the owner is back, or long enough. */
  #follow(name: string, probe: Probe): void {
    const until = Date.now() + SIGN_IN_MS;
    const stop = () => {
      clearInterval(timer);
      if (this.#signingIn.get(name) === stop) this.#signingIn.delete(name);
      probe.end();
    };
    const look = async () => {
      if (probe.gone || Date.now() > until) return stop();
      const all = await probe.servers().catch(() => []);
      if (!all.some((one) => one.name === name && one.status === "connected"))
        return;
      stop();
      await this.#changed();
    };
    const timer = setInterval(() => void look(), 1000);
    timer.unref();
    this.#signingIn.set(name, stop);
  }

  async #run(
    args: readonly string[],
    {
      cwd,
      input,
      env = {},
      keys = [],
    }: {
      cwd: string | undefined;
      input?: string | undefined;
      env?: Record<string, string>;
      keys?: readonly string[];
    },
  ): Promise<void> {
    const { code, out } = await this.#program.runOwn(args, {
      ...given({ cwd, input }),
      env,
    });
    if (code === 0) return;
    const said = keys
      .filter((key) => key.length > 3)
      .reduce((text, key) => text.replaceAll(key, "••••"), out.trim());
    throw new RequestError(
      502,
      quiet(said.slice(-400)) || "Claude Code could not do it.",
    );
  }

  async #changed(): Promise<void> {
    this.#changes += 1;
    this.#seen.clear();
    await this.#program.known(true);
  }

  close(): void {
    for (const stop of [...this.#signingIn.values()]) stop();
  }
}

const STATES: Record<string, Connection["state"]> = {
  connected: "ready",
  "needs-auth": "sign-in",
  pending: "starting",
};
const ORDER: Connection["state"][] = ["ready", "starting", "sign-in", "failed"];

/** An address in an error can hold a key. */
const quiet = (text: string | undefined): string | undefined =>
  text?.replace(/(https?:\/\/)[^\s"')]+/g, (url) => {
    try {
      return new URL(url).host;
    } catch {
      return "its address";
    }
  });

function placeOf(
  name: string,
  mine: Servers,
): Pick<Connection, "label" | "level" | "from"> {
  if (name in mine)
    return { label: name, level: "project", from: "Claude Code" };
  const [, plugin, own] = PLUGIN.exec(name) ?? [];
  return plugin !== undefined && own !== undefined
    ? { label: own, level: "computer", from: `${plugin} plugin` }
    : ACCOUNT.test(name)
      ? {
          label: name.replace(ACCOUNT, ""),
          level: "computer",
          from: "Claude account",
        }
      : { label: name, level: "computer", from: "Claude Code" };
}
