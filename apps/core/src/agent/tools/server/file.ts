// A server file, `mcp/<name>.json`: one entry of the `mcpServers` shape other programs share. `${NAME}` in it stands for
// a secret, so a key never stands in the file.
import {
  type McpServerConfigResult,
  validateMcpServerConfig,
} from "../../../models/engine/mcp.ts";

export type ServerFile = Exclude<McpServerConfigResult, { kind: "invalid" }>;

export const SERVER_NAME = /^[a-z][a-z0-9-]{0,39}$/;
const SECRET = /\$\{([A-Z][A-Z0-9_]{0,63})\}/g;

export function parseServer(
  name: string,
  text: string,
): ServerFile | { problem: string } {
  if (!SERVER_NAME.test(name))
    return { problem: "Its name is lowercase letters, digits and -." };
  let entry: unknown;
  try {
    entry = JSON.parse(text);
  } catch {
    return { problem: "It is not JSON." };
  }
  const parsed = validateMcpServerConfig(name, entry);
  return parsed.kind === "invalid" ? { problem: parsed.error } : parsed;
}

const values = ({ config, kind }: ServerFile): Record<string, string> =>
  ((kind === "stdio" ? config.env : config.headers) ?? {}) as Record<
    string,
    string
  >;

/** The secrets it asks for by name: nothing else of the person's reaches it. */
export const secretsOf = (file: ServerFile): string[] => [
  ...new Set(
    [
      ...Object.values(values(file)),
      ...(file.kind === "http" ? [file.config.oauth?.clientSecret ?? ""] : []),
    ].flatMap((value) =>
      [...value.matchAll(SECRET)].map(([, name]) => name as string),
    ),
  ),
];

export const fill = (
  value: string,
  secrets: Readonly<Record<string, string>>,
): string => value.replaceAll(SECRET, (_, name: string) => secrets[name] ?? "");

/** Its environment or headers, with the secrets in their places. */
export const filled = (
  file: ServerFile,
  secrets: Readonly<Record<string, string>>,
): Record<string, string> =>
  Object.fromEntries(
    Object.entries(values(file)).map(([name, value]) => [
      name,
      fill(value, secrets),
    ]),
  );

/** In a few words, what running it does, for the person's card. */
export function reach(file: ServerFile): string {
  const names = secretsOf(file);
  const keys = names.length === 0 ? "" : ` It gets ${names.join(", ")}.`;
  if (file.kind === "http")
    return `It is on the network, at ${new URL(file.config.url).host}, and sees what agents send it.${keys}`;
  const { command, args = [] } = file.config;
  // A runner fetches a package at each start, so without a version the program can change after the yes.
  const loose =
    /(^|\/)(npx|bunx|uvx|pipx|pnpm|yarn)$/.test(command) &&
    !args.some((arg) => /.@[~^]?\d|==\d/.test(arg));
  return `It is a program on this computer and can do what an agent's commands can.${keys}${loose ? " No version is named, so a later one runs without asking you again." : ""}`;
}
