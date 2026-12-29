// What every route shares: reading a JSON body, answering in JSON, and keeping a line open for live events.
import type { IncomingMessage, ServerResponse } from "node:http";
import type { ErrorBody } from "@workstation/protocol";
import type { z } from "zod";
import { RequestError } from "../base/shared/errors.ts";
import { acceptSocket, frame, wantsSocket } from "./web-socket.ts";

const MAX_BODY_BYTES = 1024 * 1024;
const HEARTBEAT_MS = 10_000;
/** A client this far behind is cut off; it reconnects and gets a fresh snapshot. */
const MAX_BUFFERED_BYTES = 4 * 1024 * 1024;

export function sendJson(
  res: ServerResponse,
  status: number,
  body: unknown,
): void {
  const text = JSON.stringify(body);
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "content-length": Buffer.byteLength(text),
  });
  res.end(text);
}

export function sendError(
  res: ServerResponse,
  status: number,
  message: string,
): void {
  sendJson(res, status, { error: message } satisfies ErrorBody);
}

/** A body as it is, up to a size. */
export async function readBytes(
  req: IncomingMessage,
  maxBytes: number,
): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > maxBytes)
      throw new RequestError(413, "The request body is too large.");
    chunks.push(chunk as Buffer);
  }
  return Buffer.concat(chunks);
}

export async function readJson(
  req: IncomingMessage,
  maxBytes = MAX_BODY_BYTES,
): Promise<unknown> {
  if (!(req.headers["content-type"] ?? "").startsWith("application/json"))
    throw new RequestError(
      415,
      "Send JSON with content-type application/json.",
    );
  const body = await readBytes(req, maxBytes);
  try {
    return JSON.parse(body.toString("utf8"));
  } catch {
    throw new RequestError(400, "The request body is not valid JSON.");
  }
}

export function parse<T extends z.ZodType>(
  schema: T,
  value: unknown,
): z.infer<T> {
  const result = schema.safeParse(value);
  if (!result.success)
    throw new RequestError(
      400,
      result.error.issues.map((issue) => issue.message).join("; "),
    );
  return result.data;
}

/** One open line to a client: a WebSocket for a page, an event stream for a program that asks for one. */
type Line = {
  write: (name: string, event: unknown) => void;
  /** What is written and not yet taken. */
  waiting: () => number;
  gone: () => boolean;
  end: () => void;
  destroy: () => void;
  onClose: (then: () => void) => void;
};

function eventStream(req: IncomingMessage, res: ServerResponse): Line {
  res.writeHead(200, {
    "content-type": "text/event-stream; charset=utf-8",
    "cache-control": "no-store",
    connection: "keep-alive",
    "x-accel-buffering": "no",
  });
  res.write("retry: 1000\n\n");
  // A stream that breaks is cleaned up on close; its error must not stop Core.
  res.on("error", () => {});
  return {
    write: (name, event) =>
      res.write(`event: ${name}\ndata: ${JSON.stringify(event)}\n\n`),
    waiting: () => res.writableLength,
    gone: () => res.destroyed || res.writableEnded,
    end: () => res.end(),
    destroy: () => res.destroy(),
    onClose: (then) => req.on("close", then),
  };
}

function webSocket(req: IncomingMessage, res: ServerResponse): Line {
  const { socket, end } = acceptSocket(req, res);
  return {
    // Each event names its own type.
    write: (_, event) => socket.write(frame(JSON.stringify(event))),
    waiting: () => socket.writableLength,
    gone: () => socket.destroyed || socket.writableEnded,
    end,
    destroy: () => socket.destroy(),
    onClose: (then) => socket.on("close", then),
  };
}

/** The open lines of each browser session, so revoking a session also cuts them. */
export class Streams {
  readonly #open = new Map<string, Set<Line>>();

  has(sessionId: string): boolean {
    return (this.#open.get(sessionId)?.size ?? 0) > 0;
  }

  close(sessionId: string): void {
    for (const line of this.#open.get(sessionId) ?? []) line.destroy();
    this.#open.delete(sessionId);
  }

  /** Opens a line with a heartbeat. `send` writes one event; `onClose` runs what it is given once the client leaves. */
  open(req: IncomingMessage, res: ServerResponse, sessionId: string) {
    const line = wantsSocket(req) ? webSocket(req, res) : eventStream(req, res);
    const own = this.#open.get(sessionId) ?? new Set<Line>();
    this.#open.set(sessionId, own);
    own.add(line);
    const send = (name: string, event: unknown): void => {
      if (line.gone()) return;
      if (line.waiting() > MAX_BUFFERED_BYTES) line.destroy();
      else line.write(name, event);
    };
    const heartbeat = setInterval(
      () => send("ping", { type: "ping" }),
      HEARTBEAT_MS,
    );
    const after: (() => void)[] = [];
    let closed = false;
    line.onClose(() => {
      closed = true;
      clearInterval(heartbeat);
      own.delete(line);
      for (const stop of after) stop();
    });
    const onClose = (stop: () => void): void => {
      if (closed || line.gone()) stop();
      else after.push(stop);
    };
    return { send, onClose, end: line.end };
  }
}
