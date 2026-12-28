// A running connection to one MCP server: a program of its own process group inside the fence, or an address. A program
// gets a short environment and the secrets its file names, not Core's.
import { spawn } from "node:child_process";
import { homedir } from "node:os";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import {
  type AuthProvider,
  McpClient,
  type McpPipe,
  type McpPipeHandlers,
  PipeTransport,
  StreamableHttpTransport,
  type Tool,
} from "../../../models/engine/mcp.ts";
import { fenced } from "../../../safety/fence/fence.ts";
import { held } from "../../../safety/fence/hold.ts";
import { fetchFor } from "../../../safety/fence/network.ts";
import { filled, type ServerFile } from "./file.ts";

/** A package runner may have to fetch the server first. */
const START_MS = 60_000;
const CALL_MS = 120_000;
const MOST_TOOLS = 300;

const ENV = [
  "PATH",
  "HOME",
  "USER",
  "LOGNAME",
  "SHELL",
  "LANG",
  "LC_ALL",
  "TZ",
  "TERM",
  "TMPDIR",
  "XDG_CACHE_HOME",
  "XDG_CONFIG_HOME",
  "XDG_DATA_HOME",
];

function open(
  [program, args]: [string, string[]],
  options: { cwd: string; env: Record<string, string> },
  { onStdout, onStderr }: McpPipeHandlers,
): Promise<McpPipe> {
  return new Promise((ready, fail) => {
    const child = spawn(program, args, { ...options, detached: true });
    const kill = () => {
      if (child.pid === undefined) return;
      try {
        process.kill(-child.pid, "SIGKILL");
      } catch {
        // It ended already.
      }
    };
    child.stdout.on("data", onStdout);
    child.stderr.on("data", onStderr);
    child.stdin.on("error", () => {}); // It ended: `exited` says so.
    const exited = new Promise<void>((done) => {
      child.on("exit", kill);
      child.on("close", () => done());
    });
    child.on("error", fail);
    child.on("spawn", () =>
      ready({
        write: (data) => void child.stdin.write(data),
        closeStdin: () => void child.stdin.end(),
        close: kill,
        exited,
      }),
    );
  });
}

/** Where a call comes from. */
export type Where = {
  cwd: string;
  secrets: Readonly<Record<string, string>>;
};
export type Line = { client: McpClient; tools: Tool[]; timeoutMs: number };

export async function connect(
  file: ServerFile,
  {
    cwd,
    secrets,
    auth,
  }: {
    /** Where the conversation works; a program starts there unless its file says otherwise. */
    cwd: string;
    secrets: Readonly<Record<string, string>>;
    auth?: AuthProvider | undefined;
  },
): Promise<Line> {
  const { protocol, timeout } = file.config;
  const client = new McpClient({
    name: "workstation",
    version: "1",
    connectTimeoutMs: START_MS,
    requestTimeoutMs: timeout === undefined ? CALL_MS : timeout * 1000,
    roots: [{ uri: pathToFileURL(cwd).href, name: "folder" }],
    ...(protocol === undefined ? {} : { protocol }),
  });
  const own = filled(file, secrets);
  const transport =
    file.kind === "http"
      ? new StreamableHttpTransport({
          url: file.config.url,
          headers: own,
          fetch: fetchFor(cwd),
          ...(auth === undefined ? {} : { authProvider: auth }),
        })
      : new PipeTransport({
          open: (handlers) =>
            open(
              held(
                fenced(file.config.command, file.config.args ?? [], {
                  folder: cwd,
                }),
                { folder: cwd },
              ),
              {
                cwd: resolve(
                  cwd,
                  (file.config.cwd ?? ".").replace(/^~(?=\/|$)/, homedir()),
                ),
                env: {
                  ...Object.fromEntries(
                    ENV.flatMap((name) => {
                      const value = process.env[name];
                      return value === undefined ? [] : [[name, value]];
                    }),
                  ),
                  ...own,
                },
              },
              handlers,
            ),
        });
  try {
    await client.connect(transport);
    const tools = (await client.listTools()).slice(0, MOST_TOOLS);
    return {
      client,
      tools,
      timeoutMs: client.options.requestTimeoutMs ?? CALL_MS,
    };
  } catch (error) {
    await client.close().catch(() => {});
    const said =
      transport instanceof PipeTransport ? transport.stderr.trim() : "";
    if (said !== "" && error instanceof Error)
      error.message += `\n${said.slice(-1500)}`;
    throw error;
  }
}
