// The commands the owner can paste to connect something: Claude Code's own for adding an MCP server, a plugin or a
// plugin's marketplace, and nothing else. A pasted line never reaches a shell: it is taken apart here, and what comes
// of it is an argument list, with the server's settings on standard input so that no key stands on a command line.
import type { CheckedConnection } from "@workstation/protocol";
import { RequestError } from "../../../base/shared/errors.ts";
import { OWN_SERVER } from "../session/names.ts";

type ServerConfig = Record<string, unknown> & {
  type?: string;
  url?: string;
  command?: string;
  args?: string[];
  env?: Record<string, string>;
  headers?: Record<string, string>;
};

export type AddCommand = CheckedConnection & {
  /** For an MCP server; a plugin has none. */
  config?: ServerConfig;
  /** What must not be shown or logged. */
  keys: string[];
};

const refuse = (why: string): never => {
  throw new RequestError(400, why);
};
const ONLY =
  "Only commands that add an MCP server or a plugin to Claude Code run here.";
const HIDDEN = "••••";
const NAME = /^[A-Za-z0-9_-]{1,64}$/;

/** A line's words as a shell would have them; refused where a shell would do more than split it. */
export function wordsOf(line: string): string[] {
  const words: string[] = [];
  let word: string | undefined;
  let quote: string | undefined;
  const text = line.trim().replace(/\\\r?\n/g, " ");
  for (let at = 0; at < text.length; at++) {
    const sign = text[at] as string;
    if (quote === "'") {
      if (sign === "'") quote = undefined;
      else word += sign;
    } else if (sign === "\\") {
      const next = text[++at];
      if (next === undefined) return refuse("The command ends too early.");
      word = `${word ?? ""}${quote === '"' && !/["\\$`]/.test(next) ? "\\" : ""}${next}`;
    } else if (sign === "$" || sign === "`") {
      // `${NAME}` is Claude Code's own way to name a variable, which it fills in itself.
      const name = /^\$\{\w+(:-[^}]*)?\}/.exec(text.slice(at))?.[0];
      if (name === undefined) return refuse(ONLY);
      word = `${word ?? ""}${name}`;
      at += name.length - 1;
    } else if (quote === '"') {
      if (sign === '"') quote = undefined;
      else word += sign;
    } else if (sign === "'" || sign === '"') {
      quote = sign;
      word ??= "";
    } else if (/[;|&<>()\r\n]/.test(sign)) return refuse(ONLY);
    else if (/\s/.test(sign)) {
      if (word !== undefined) words.push(word);
      word = undefined;
    } else word = `${word ?? ""}${sign}`;
  }
  if (quote !== undefined) return refuse("A quote is not closed.");
  if (word !== undefined) words.push(word);
  return words;
}

const slugOf = (name: string): string =>
  name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "") || "project";

/** What a project's connection is called without the project: the service it is for. */
export const serviceIn = (name: string, project: string | undefined): string =>
  project !== undefined && name.endsWith(`-${slugOf(project)}`)
    ? name.slice(0, -slugOf(project).length - 1)
    : name;

/**
 * A project's connection has a name of its own: Claude Code keeps sign-ins by name and address, so two with the same
 * name would share one account.
 */
const nameFor = (name: string, project: string | undefined): string => {
  if (!NAME.test(name))
    return refuse("Its name can have letters, digits, - and _.");
  const slug = project === undefined ? "" : slugOf(project);
  const full =
    slug === "" || name === slug || name.endsWith(`-${slug}`)
      ? name
      : `${name}-${slug}`.slice(0, 64);
  return full === OWN_SERVER
    ? refuse(`"${OWN_SERVER}" is Workstation's own name.`)
    : full;
};

const hostOf = (url: string): string => {
  try {
    const { host, protocol } = new URL(url);
    if (/^(https?|wss?):$/.test(protocol)) return host;
  } catch {
    // Said below.
  }
  return refuse("Its address is not a web address.");
};

const shownWord = (word: string): string =>
  /^[\w@%+=:,./•${}-]+$/.test(word) ? word : `"${word}"`;

/** An argument with what may be a key in it hidden: all of a value, and an address's query. */
const quiet = (word: string): string =>
  /^https?:/.test(word)
    ? word.replace(/\/\/[^/@]*@/, `//${HIDDEN}@`).replace(/\?.*$/, `?${HIDDEN}`)
    : word.replace(
        /((?:key|token|secret|password|auth)[\w-]*[=:]).+/i,
        `$1${HIDDEN}`,
      );

const quietArgs = (args: readonly string[]): string[] =>
  args.map((word, at) =>
    /^--?[\w-]*(key|token|secret|password|auth)[\w-]*$/i.test(
      args[at - 1] ?? "",
    )
      ? HIDDEN
      : quiet(word),
  );

const VALUED: Record<string, string> = {
  "-s": "scope",
  "--scope": "scope",
  "-t": "transport",
  "--transport": "transport",
  "-e": "env",
  "--env": "env",
  "-H": "header",
  "--header": "header",
  "--callback-port": "port",
  "--client-id": "client",
};

function serverIn(words: readonly string[]) {
  const said: Record<string, string[]> = {};
  const rest: string[] = [];
  let secret = false;
  for (let at = 0; at < words.length; at++) {
    const word = words[at] as string;
    if (word === "--") {
      rest.push(...words.slice(at + 1));
      break;
    }
    const [flag = "", inline] = /^--[\w-]+=/.test(word)
      ? [word.slice(0, word.indexOf("=")), word.slice(word.indexOf("=") + 1)]
      : [word];
    const kind = VALUED[flag];
    if (kind !== undefined) {
      const value = inline ?? words[++at];
      if (value === undefined) return refuse(`${flag} needs a value.`);
      const values = said[kind] ?? [];
      said[kind] = values;
      values.push(value);
      // `-e A=1 B=2` is one flag with two values.
      while (kind === "env" && /^[A-Za-z_]\w*=/.test(words[at + 1] ?? ""))
        values.push(words[++at] as string);
    } else if (word === "--client-secret") secret = true;
    else if (word === "--web")
      return refuse(
        "This adds it to your Claude account. Do that on claude.ai, under Connectors.",
      );
    else if (word.startsWith("-") && rest.length < 2)
      return refuse(`Workstation does not know ${flag}.`);
    else rest.push(word);
  }
  const [name, target, ...args] = rest;
  if (name === undefined || target === undefined)
    return refuse("It needs a name and an address or a command.");
  return { name, target, args, said, secret };
}

const pairs = (list: readonly string[] = [], sign: string) =>
  Object.fromEntries(
    list.map((item) => {
      const at = item.indexOf(sign);
      return at < 1
        ? refuse(`A value is not written as name${sign}value.`)
        : [item.slice(0, at).trim(), item.slice(at + 1).trim()];
    }),
  );

const strings = (value: unknown): string[] =>
  typeof value === "object" && value !== null
    ? Object.values(value).filter((item) => typeof item === "string")
    : [];

function server(
  given: string,
  config: ServerConfig,
  secret: boolean,
  project: string | undefined,
): AddCommand {
  const name = nameFor(given, project);
  const url = typeof config.url === "string" ? config.url : undefined;
  const { command } = config;
  if (url === undefined && typeof command !== "string")
    return refuse("It needs an address or a command.");
  const names = (value: unknown, flag: string, end: string) =>
    Object.keys((value ?? {}) as object).flatMap((key) => [
      flag,
      `${key}${end}${HIDDEN}`,
    ]);
  const args = Array.isArray(config.args) ? config.args.map(String) : [];
  const shown = [
    "claude mcp add",
    ...["--scope", project === undefined ? "user" : "local"],
    ...(url === undefined
      ? []
      : ["--transport", String(config.type ?? "http")]),
    ...(secret ? ["--client-secret"] : []),
    name,
    ...(url === undefined ? [] : [quiet(url)]),
    ...names(config.headers, "--header", ": "),
    ...names(config.env, "--env", "="),
    ...(url === undefined ? ["--", String(command), ...quietArgs(args)] : []),
  ];
  return {
    kind: "server",
    name,
    from: url === undefined ? String(command) : hostOf(url),
    program: url === undefined,
    shown: shown
      .map((word, at) => (at === 0 ? word : shownWord(word)))
      .join(" "),
    needsSecret: secret,
    config,
    keys: [
      ...strings(config.headers),
      ...strings(config.env),
      ...args.filter((word, at) => quietArgs(args)[at] !== word),
      ...(url !== undefined && quiet(url) !== url ? [url] : []),
    ],
  };
}

/** Takes a pasted command apart. `project` is the name of the project it is for, or undefined for this computer. */
export function readAddCommand(
  line: string,
  project: string | undefined,
): AddCommand {
  const words = wordsOf(
    line.replace(/^\s*(\$\s+)?\/plugin\b/, "claude plugin"),
  );
  const [program, kind = "", verb, ...rest] =
    words[0] === "$" ? words.slice(1) : words;
  if (program !== "claude") return refuse(ONLY);
  if (kind === "mcp" && verb === "add") {
    const { name, target, args, said, secret } = serverIn(rest);
    const web = /^(https?|wss?):\/\//.test(target);
    const type = said.transport?.at(-1) ?? (web ? "http" : "stdio");
    if (!["http", "sse", "stdio"].includes(type))
      return refuse(`There is no transport ${type}.`);
    const port = said.port?.at(-1);
    const client = said.client?.at(-1);
    const oauth = {
      ...(client === undefined ? {} : { clientId: client }),
      ...(port === undefined ? {} : { callbackPort: Number(port) }),
    };
    const env = pairs(said.env, "=");
    const headers = pairs(said.header, ":");
    const some = (key: string, value: object) =>
      Object.keys(value).length === 0 ? {} : { [key]: value };
    return server(
      name,
      type === "stdio"
        ? { type, command: target, args, ...some("env", env) }
        : {
            type,
            url: target,
            ...some("headers", headers),
            ...some("oauth", oauth),
          },
      secret,
      project,
    );
  }
  if (kind === "mcp" && verb === "add-json") {
    const { name, target, secret } = serverIn(rest);
    let config: unknown;
    try {
      config = JSON.parse(target);
    } catch {
      return refuse("What it adds is not valid JSON.");
    }
    if (typeof config !== "object" || config === null || Array.isArray(config))
      return refuse("What it adds is not a server.");
    return server(name, config as ServerConfig, secret, project);
  }
  if (kind === "plugin" || kind === "plugins") {
    const market = verb === "marketplace" && rest[0] === "add";
    const what = market ? rest.slice(1) : rest;
    const [id, ...more] = what;
    if (
      (market || verb === "install" || verb === "i") &&
      id !== undefined &&
      /^[\w@][\w@./:~-]*$/.test(id)
    ) {
      // A scope is chosen here, not in the command.
      if (
        more.length > 0 &&
        !(more.length === 2 && /^(-s|--scope)$/.test(more[0] ?? ""))
      )
        return refuse(`Workstation does not know ${more[0]}.`);
      const [name = id, from = "your marketplaces"] = market
        ? [id, "It lists plugins to install"]
        : id.split("@");
      return {
        kind: market ? "marketplace" : "plugin",
        name,
        from,
        program: false,
        shown: `claude plugin ${market ? "marketplace add" : "install"} ${id}`,
        needsSecret: false,
        keys: [],
      };
    }
  }
  return refuse(ONLY);
}
