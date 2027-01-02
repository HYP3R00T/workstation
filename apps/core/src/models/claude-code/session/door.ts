// The one way in from Claude Code: a small server on this computer's own address. Each session has a secret path of its
// own there, for the questions its hooks ask before and after steps, and for Workstation's tools over MCP.
import { randomBytes } from "node:crypto";
import {
  createServer,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from "node:http";
import type { AddressInfo } from "node:net";

export type HookAsk = {
  hook_event_name: string;
  tool_name?: string;
  tool_use_id?: string;
  tool_input?: Record<string, unknown>;
  tool_response?: unknown;
  /** What a failed step came to. */
  error?: string;
  /** Set for a step of one of Claude Code's own helpers. */
  agent_id?: string;
  /** The name of that helper. */
  agent_type?: string;
  session_id?: string;
  transcript_path?: string;
  compact_summary?: string;
  /** What a turn begins with. */
  prompt?: string;
};
export type HookSays = Record<string, unknown>;

export const parsedOr = (text: string): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
};

/** The two answers to a step that is about to be taken. */
export const allowed = (input?: Record<string, unknown>): HookSays => ({
  hookSpecificOutput: {
    hookEventName: "PreToolUse",
    permissionDecision: "allow",
    ...(input === undefined ? {} : { updatedInput: input }),
  },
});
export const refused = (why: string): HookSays => ({
  hookSpecificOutput: {
    hookEventName: "PreToolUse",
    permissionDecision: "deny",
    permissionDecisionReason: why,
  },
});

export type McpTool = {
  name: string;
  description: string;
  inputSchema: unknown;
  annotations?: { readOnlyHint?: boolean };
  _meta?: Record<string, unknown>;
};
export type McpResult = {
  content: (
    | { type: "text"; text: string }
    | { type: "image"; data: string; mimeType: string }
  )[];
  isError: boolean;
};

export type Visitor = {
  hook(ask: HookAsk): Promise<HookSays>;
  tools(): McpTool[];
  call(
    id: string,
    name: string,
    args: Record<string, unknown>,
  ): Promise<McpResult>;
};

type Rpc = {
  id?: string | number;
  method: string;
  params?: {
    protocolVersion?: string;
    name?: string;
    arguments?: Record<string, unknown>;
    _meta?: Record<string, unknown>;
  };
};

const MOST_BYTES = 64 * 1024 * 1024;

async function bodyOf(request: IncomingMessage): Promise<string> {
  const parts: Buffer[] = [];
  let size = 0;
  for await (const part of request) {
    size += (part as Buffer).length;
    if (size > MOST_BYTES) throw new Error("too long");
    parts.push(part as Buffer);
  }
  return Buffer.concat(parts).toString("utf8");
}

function send(response: ServerResponse, body: unknown, status = 200): void {
  if (response.destroyed) return;
  response.writeHead(status, { "content-type": "application/json" });
  response.end(JSON.stringify(body));
}

export class Door {
  readonly #server: Server;
  readonly #visitors = new Map<string, Visitor>();

  private constructor() {
    this.#server = createServer((request, response) => {
      void this.#answer(request, response).catch(() => {
        if (!response.headersSent) send(response, {}, 500);
      });
    });
    // A step may wait for the person for as long as they need.
    this.#server.requestTimeout = 0;
    this.#server.timeout = 0;
  }

  static async open(): Promise<Door> {
    const door = new Door();
    await new Promise<void>((resolve, reject) => {
      door.#server.once("error", reject);
      door.#server.listen(0, "127.0.0.1", resolve);
    });
    return door;
  }

  /** Lets a session in; its address is known to that session alone. */
  admit(visitor: Visitor): { hooks: string; mcp: string; leave: () => void } {
    const secret = randomBytes(24).toString("base64url");
    this.#visitors.set(secret, visitor);
    const { port } = this.#server.address() as AddressInfo;
    const at = `http://127.0.0.1:${port}/${secret}`;
    return {
      hooks: `${at}/hook`,
      mcp: `${at}/mcp`,
      leave: () => void this.#visitors.delete(secret),
    };
  }

  async #answer(
    request: IncomingMessage,
    response: ServerResponse,
  ): Promise<void> {
    const [, secret = "", place] = (request.url ?? "").split("/");
    const visitor = this.#visitors.get(secret);
    if (visitor === undefined) return send(response, {}, 404);
    // Workstation has nothing to say to it unasked, so there is no stream to listen to.
    if (request.method !== "POST") return send(response, {}, 405);
    const text = await bodyOf(request);
    if (place === "hook")
      return send(response, await visitor.hook(JSON.parse(text) as HookAsk));
    if (place !== "mcp") return send(response, {}, 404);
    const message = JSON.parse(text) as Rpc;
    if (message.id === undefined) {
      response.writeHead(202);
      response.end();
      return;
    }
    const { id, params } = message;
    const result = (value: unknown) =>
      send(response, { jsonrpc: "2.0", id, result: value });
    if (message.method === "initialize")
      return result({
        protocolVersion: params?.protocolVersion ?? "2025-06-18",
        capabilities: { tools: {} },
        serverInfo: { name: "workstation", version: "1" },
      });
    if (message.method === "ping") return result({});
    if (message.method === "tools/list")
      return result({ tools: visitor.tools() });
    if (message.method === "tools/call")
      return result(
        await visitor.call(
          String(params?._meta?.["claudecode/toolUseId"] ?? ""),
          params?.name ?? "",
          params?.arguments ?? {},
        ),
      );
    send(response, {
      jsonrpc: "2.0",
      id,
      error: { code: -32601, message: "Not something Workstation offers." },
    });
  }

  close(): void {
    this.#visitors.clear();
    this.#server.closeAllConnections();
    this.#server.close();
  }
}
