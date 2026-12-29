// The live line to a page, as a WebSocket. A browser allows six ordinary connections to one address for all its tabs
// together, and an event stream holds one of them; WebSockets are counted apart. Core only talks on it: what a page has
// to say comes as ordinary requests, so all that is read here is the browser's goodbye.
import { createHash } from "node:crypto";
import { type IncomingMessage, type Server, ServerResponse } from "node:http";
import type { Duplex } from "node:stream";

const GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";
const TEXT = 0x81;
const CLOSE = 0x88;

export const wantsSocket = (req: IncomingMessage): boolean =>
  req.headers.upgrade?.toLowerCase() === "websocket";

/** One message as a frame. A server's frames are not masked. */
export function frame(text: string): Buffer {
  const body = Buffer.from(text);
  let head: Buffer;
  if (body.length < 126) head = Buffer.from([TEXT, body.length]);
  else if (body.length < 65_536) {
    head = Buffer.from([TEXT, 126, 0, 0]);
    head.writeUInt16BE(body.length, 2);
  } else {
    head = Buffer.alloc(10);
    head.set([TEXT, 127]);
    head.writeBigUInt64BE(BigInt(body.length), 2);
  }
  return Buffer.concat([head, body]);
}

/** Says yes to a page that asked for a WebSocket. */
export function acceptSocket(req: IncomingMessage, res: ServerResponse) {
  const { socket } = req;
  const accept = createHash("sha1")
    .update(`${req.headers["sec-websocket-key"] ?? ""}${GUID}`)
    .digest("base64");
  res.writeHead(101, {
    upgrade: "websocket",
    connection: "upgrade",
    "sec-websocket-accept": accept,
  });
  res.flushHeaders();
  res.detachSocket(socket);
  const end = () => {
    if (!socket.writableEnded) socket.end(Buffer.from([CLOSE, 0]));
  };
  socket.on("data", (data: Buffer) => {
    if (((data[0] ?? 0) & 0x0f) === 0x8) end();
  });
  socket.on("end", end);
  return { socket, end };
}

/** Lets `handler` answer requests for a WebSocket too: the same checks, and an ordinary answer when it is a no. */
export function serveSockets(
  http: Pick<Server, "on">,
  handler: (req: IncomingMessage, res: ServerResponse) => Promise<void>,
): { closeAll: () => void } {
  const open = new Set<Duplex>();
  http.on("upgrade", (req: IncomingMessage, socket: Duplex) => {
    open.add(socket);
    socket.once("close", () => open.delete(socket));
    // A line that breaks is cleaned up on close; its error must not stop Core.
    socket.on("error", () => {});
    const res = new ServerResponse(req);
    res.shouldKeepAlive = false;
    res.assignSocket(req.socket);
    res.once("finish", () => socket.end());
    void handler(req, res);
  });
  return {
    closeAll: () => {
      for (const socket of open) socket.destroy();
    },
  };
}
