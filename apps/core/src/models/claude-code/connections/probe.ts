// A Claude Code started only to be asked about its MCP servers, over the control messages its Agent SDK uses: no message
// is sent, so no model answers and it costs nothing. It is started as a conversation is, so what it says is what a
// conversation gets; `claude mcp list` can say otherwise.
import { type ChildProcess, spawn } from "node:child_process";
import { createInterface } from "node:readline";

const PATIENCE = 15_000;
const LOOK_EVERY = 300;
/** Claude Code asks claude.ai for the account's own: half a second when all is well. */
const ACCOUNT_MS = 5000;
/** The first look can come before it has read what there is. */
const EMPTY_MS = 2000;
export const ACCOUNT = /^claude\.ai /;

export type ServerSaid = {
  name: string;
  status: string;
  error?: string;
  scope?: string;
  config?: { url?: string };
  tools?: { name: string }[];
};

type Reply = {
  request_id: string;
  subtype: string;
  error?: string;
  response?: Record<string, unknown>;
};

export class Probe {
  readonly #process: ChildProcess;
  readonly #waiting = new Map<string, (reply: Reply | undefined) => void>();
  #next = 0;
  #gone = false;

  constructor(
    command: string,
    args: readonly string[],
    where: { cwd: string; env: Record<string, string> },
  ) {
    this.#process = spawn(
      command,
      [
        "-p",
        ...["--input-format", "stream-json"],
        ...["--output-format", "stream-json"],
        "--verbose",
        ...["--tools", ""],
        ...["--setting-sources", ""],
        "--no-session-persistence",
        ...["--permission-mode", "dontAsk"],
        ...args,
      ],
      { ...where, stdio: ["pipe", "pipe", "ignore"] },
    );
    this.#process.stdin?.on("error", () => {});
    const gone = () => {
      this.#gone = true;
      for (const tell of this.#waiting.values()) tell(undefined);
      this.#waiting.clear();
    };
    this.#process.on("error", gone);
    this.#process.on("close", gone);
    if (this.#process.stdout !== null)
      createInterface({ input: this.#process.stdout }).on("line", (line) => {
        if (!line.includes('"control_response"')) return;
        try {
          const { response } = JSON.parse(line) as { response: Reply };
          this.#waiting.get(response.request_id)?.(response);
          this.#waiting.delete(response.request_id);
        } catch {
          // Not a line of its own.
        }
      });
  }

  async ask(request: {
    subtype: string;
    [key: string]: unknown;
  }): Promise<Record<string, unknown>> {
    const id = `ws-${this.#next++}`;
    let timer: NodeJS.Timeout | undefined;
    const reply = await new Promise<Reply | undefined>((resolve) => {
      if (this.#gone) return resolve(undefined);
      this.#waiting.set(id, resolve);
      timer = setTimeout(() => resolve(undefined), PATIENCE);
      this.#process.stdin?.write(
        `${JSON.stringify({ type: "control_request", request_id: id, request })}\n`,
      );
    });
    clearTimeout(timer);
    this.#waiting.delete(id);
    if (reply?.subtype !== "success")
      throw new Error(reply?.error ?? "Claude Code did not answer.");
    return reply.response ?? {};
  }

  async servers(): Promise<ServerSaid[]> {
    const { mcpServers } = await this.ask({ subtype: "mcp_status" });
    return (mcpServers ?? []) as ServerSaid[];
  }

  /**
   * Tells which servers there are, the first time once there is one, and again until each has started or failed. Those
   * of the Claude account are not in the first answers, so it stays a while for them.
   */
  async follow(
    tell: (servers: ServerSaid[], over: boolean) => void,
  ): Promise<void> {
    const started = Date.now();
    for (;;) {
      const all = await this.servers();
      const past = Date.now() - started;
      const over =
        past > PATIENCE ||
        (!all.some(({ status }) => status === "pending") &&
          (past > ACCOUNT_MS || all.some(({ name }) => ACCOUNT.test(name))));
      if (all.length > 0 || past > EMPTY_MS || over) tell(all, over);
      if (over) return;
      await new Promise((resolve) => setTimeout(resolve, LOOK_EVERY));
    }
  }

  /** Its servers once this one has started or failed, or as they are when that takes too long. */
  async settled(only: string): Promise<ServerSaid[]> {
    const until = Date.now() + PATIENCE;
    for (;;) {
      const all = await this.servers();
      const one = all.find(({ name }) => name === only);
      if ((one !== undefined && one.status !== "pending") || Date.now() > until)
        return all;
      await new Promise((resolve) => setTimeout(resolve, LOOK_EVERY));
    }
  }

  get gone(): boolean {
    return this.#gone;
  }

  end(): void {
    this.#process.kill("SIGTERM");
  }
}
