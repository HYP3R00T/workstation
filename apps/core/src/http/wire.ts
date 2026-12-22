// What every route shares: reading a JSON body, answering in JSON, and keeping an event stream open.
import type { IncomingMessage, ServerResponse } from "node:http";
import type { ErrorBody } from "@workstation/protocol";
import type { z } from "zod";
import { RequestError } from "../shared/errors.ts";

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

export async function readJson(
  req: IncomingMessage,
  maxBytes = MAX_BODY_BYTES,
): Promise<unknown> {
  if (!(req.headers["content-type"] ?? "").startsWith("application/json"))
    throw new RequestError(
      415,
      "Send JSON with content-type application/json.",
    );
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > maxBytes)
      throw new RequestError(413, "The request body is too large.");
    chunks.push(chunk as Buffer);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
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

/** The open event streams of each browser session, so revoking a session also cuts them. */
export class Streams {
  readonly #open = new Map<string, Set<ServerResponse>>();

  close(sessionId: string): void {
    for (const res of this.#open.get(sessionId) ?? []) res.destroy();
    this.#open.delete(sessionId);
  }

  /** Starts a stream with a heartbeat. `send` writes one event; `onClose` runs what it is given once the browser leaves. */
  open(req: IncomingMessage, res: ServerResponse, sessionId: string) {
    res.writeHead(200, {
      "content-type": "text/event-stream; charset=utf-8",
      "cache-control": "no-store",
      connection: "keep-alive",
      "x-accel-buffering": "no",
    });
    res.write("retry: 1000\n\n");
    // A stream that breaks is cleaned up on close; its error must not stop Core.
    res.on("error", () => {});
    const own = this.#open.get(sessionId) ?? new Set<ServerResponse>();
    this.#open.set(sessionId, own);
    own.add(res);
    const send = (name: string, event: unknown): void => {
      if (res.destroyed || res.writableEnded) return;
      if (res.writableLength > MAX_BUFFERED_BYTES) return void res.destroy();
      res.write(`event: ${name}\ndata: ${JSON.stringify(event)}\n\n`);
    };
    const heartbeat = setInterval(
      () => send("ping", { type: "ping" }),
      HEARTBEAT_MS,
    );
    const after: (() => void)[] = [];
    let closed = false;
    req.on("close", () => {
      closed = true;
      clearInterval(heartbeat);
      own.delete(res);
      for (const stop of after) stop();
    });
    const onClose = (stop: () => void): void => {
      if (closed || res.destroyed) stop();
      else after.push(stop);
    };
    return { send, onClose };
  }
}
