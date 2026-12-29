// What Claude Code brings to a conversation, at two levels. This computer's are those the owner has for every folder
// (`--scope user`), their Claude account's connectors, and their plugins. A project's are those Claude Code keeps for
// its folder (`--scope local`), under a name of their own, so that each has its own sign-in. Claude Code stores them
// and signs in; Workstation runs its commands, and keeps only what is switched off. docs/develop/claude-code.md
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
import type { Logger } from "../../../base/logging/logger.ts";
import { RequestError } from "../../../base/shared/errors.ts";
import { given } from "../../../base/shared/given.ts";
import { pluginKey } from "../../../base/shared/plugins.ts";
import { pluginEntry } from "../own-things/plugin-list.ts";
import type { ClaudeProgram } from "../program.ts";
import { OWN_SERVER } from "../session/names.ts";
import { type AddCommand, readAddCommand, serviceIn } from "./add-command.ts";
import { OnceReady } from "./once-ready.ts";
import { ACCOUNT, Probe, type ServerSaid } from "./probe.ts";
import { plainly, SignIns } from "./sign-ins.ts";

const FRESH_MS = 60_000;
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
  /** All servers it knows by name, also those of the account and of plugins that were connected once. */
  known: string[];
  /** Changes with what they are set to, or when one was signed in to. */
  mark: string;
};

/** What a Claude Code that is asked for its servers said last. More can come while it is `looking`. */
type Look = {
  at: number;
  said: ServerSaid[];
  looking: boolean;
  /** Once there is something to show. */
  first: Promise<void>;
  /** Ended before its time, for a newer one. */
  ended: boolean;
  end(): void;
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
  readonly #seen = new Map<string, Look>();
  #closed = false;
  /** Every name a conversation was told of, whether it was in a list yet or not. */
  readonly #heard = new Set<string>();
  readonly #signIns: SignIns;
  /** Goes up with each change, so that a quiet conversation is started again for it. */
  #changes = 0;

  /** `folder` is where files for a start may be written, out of agents' reach. */
  constructor(program: ClaudeProgram, folder: string, log: Logger) {
    this.#program = program;
    this.#folder = folder;
    this.#signIns = new SignIns(() => this.#changed(), log);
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
    const known = [
      ...Object.keys(usual),
      ...this.#onceReady.names,
      ...this.#heard,
    ];
    for (const name of replaced(known, usual, mine, place).keys())
      switched.add(name);
    return {
      servers: Object.keys(usual).length > 0 ? file : undefined,
      projectServers: Object.fromEntries(
        Object.entries(mine).filter(([name]) => !switched.has(name)),
      ),
      plugins: plugins.map(({ folder }) => folder),
      withheld: [...switched].sort(),
      known: [...new Set([...known, ...Object.keys(mine)])].sort(),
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

  #look(place: Place, again: boolean): Look {
    const key = place.project?.id ?? "";
    const seen = this.#seen.get(key);
    if (!again && seen !== undefined && Date.now() - seen.at < FRESH_MS)
      return seen;
    seen?.end();
    let end = () => {};
    const { promise, resolve, reject } = Promise.withResolvers<void>();
    const look: Look = {
      ...{
        at: Date.now(),
        said: [],
        looking: true,
        first: promise,
        ended: false,
      },
      end: () => {
        look.ended = true;
        end();
      },
    };
    this.#seen.set(key, look);
    const ask = async () => {
      const probe = await this.#probe(place);
      end = () => probe.end();
      if (look.ended) end();
      try {
        await probe.follow((said, over) => {
          look.said = said;
          look.looking = !over;
          resolve();
        });
      } finally {
        look.looking = false;
        probe.end();
      }
    };
    ask().catch((error: unknown) => {
      // What it said before it went is still true.
      if (look.said.length > 0) return;
      if (this.#seen.get(key) === look) this.#seen.delete(key);
      reject(error);
    });
    return look;
  }

  /** What a conversation was started with. A list without one of them looks again the next time. */
  hear(servers: readonly { name: string }[]): void {
    for (const { name } of servers) {
      if (name === OWN_SERVER || this.#heard.has(name)) continue;
      this.#heard.add(name);
      // One that still looks finds it by itself.
      for (const [key, look] of this.#seen)
        if (!look.looking && !look.said.some((one) => one.name === name)) {
          look.end();
          this.#seen.delete(key);
        }
    }
  }

  #forget(): void {
    for (const look of this.#seen.values()) look.end();
    this.#seen.clear();
  }

  /** A look that has something to show. One that was ended for a newer one gives way to that. */
  async #first(place: Place, again: boolean): Promise<Look> {
    const look = this.#look(place, again);
    try {
      await look.first;
      return look;
    } catch (error) {
      if (!look.ended || this.#closed) throw error;
      return this.#first(place, false);
    }
  }

  async list(place: Place, again = false): Promise<Listed> {
    if ((await this.#program.command()) === undefined)
      return { connections: [], plugins: [], looking: false };
    const [look, { kept }, plugins] = await Promise.all([
      this.#first(place, again),
      this.#kept(),
      this.#program.plugins(),
    ]);
    const { said, looking } = look;
    const mine = this.#ofProject(kept, place);
    const once = (name: string) =>
      onceKey(name, name in mine ? place.project?.id : undefined);
    const ready = said
      .filter(({ status }) => STATES[status] === "ready")
      .map(({ name }) => name);
    this.#onceReady.add(ready.map(once));
    if (this.#signIns.arrived(ready)) this.#changes += 1;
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
              server.status === "failed" ? plainly(server.error) : undefined,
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
      looking,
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

  /** Starts a sign-in, and gives the page for it. */
  async signIn(name: string, place: Place): Promise<{ url: string }> {
    const [probe, folder] = await Promise.all([
      this.#probe(place),
      this.#program.signInFolder(),
    ]);
    return this.#signIns.start(name, probe, folder);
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
      plainly(said.slice(-400)) || "Claude Code could not do it.",
    );
  }

  async #changed(): Promise<void> {
    this.#changes += 1;
    this.#forget();
    await this.#program.known(true);
  }

  close(): void {
    this.#closed = true;
    this.#forget();
    this.#signIns.close();
  }
}

const STATES: Record<string, Connection["state"]> = {
  connected: "ready",
  "needs-auth": "sign-in",
  pending: "starting",
};
const ORDER: Connection["state"][] = ["ready", "starting", "sign-in", "failed"];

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
