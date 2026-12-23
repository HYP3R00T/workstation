// How a route is written: its method and path, and a handler that gets the request as a `Call` and the path's values.

import { createReadStream, createWriteStream } from "node:fs";
import { stat } from "node:fs/promises";
import type { IncomingMessage, ServerResponse } from "node:http";
import { basename } from "node:path";
import { pipeline } from "node:stream/promises";
import type { Project } from "@workstation/protocol";
import type { z } from "zod";
import type { SessionInfo } from "../auth/auth.ts";
import { RequestError } from "../shared/errors.ts";
import { apartHeaders } from "./apart.ts";
import type { HttpOptions } from "./handler.ts";
import { FOR_PROGRAMS } from "./owner-only.ts";
import { previewOrigin, refuseInPreview } from "./preview-site.ts";
import { parse, readBytes, readJson, type Streams } from "./wire.ts";

/** The handler wrote the response itself. */
export const SENT = Symbol("sent");

/** One request, as a handler sees it. */
export class Call {
  readonly req: IncomingMessage;
  readonly res: ServerResponse;
  readonly url: URL;
  readonly session: SessionInfo;
  /** It gives no yes until the owner allows it (`mayAnswer` in auth/auth.ts). */
  readonly waits: boolean;
  constructor(
    req: IncomingMessage,
    res: ServerResponse,
    url: URL,
    session: SessionInfo,
    waits: boolean,
  ) {
    this.req = req;
    this.res = res;
    this.url = url;
    this.session = session;
    this.waits = waits;
  }

  query(name: string): string | undefined {
    return this.url.searchParams.get(name) ?? undefined;
  }

  flag(name: string): boolean {
    return this.query(name) === "1";
  }

  /** A whole number from the query, kept between 1 and `max`. */
  count(name: string, max: number): number {
    return Math.min(max, Math.max(1, Number(this.query(name) ?? 14) || 14));
  }

  async body<T extends z.ZodType>(
    schema: T,
    maxBytes?: number,
  ): Promise<z.infer<T>> {
    return parse(schema, await readJson(this.req, maxBytes));
  }

  /** The body as it is, whatever it is. */
  bytes(maxBytes: number): Promise<Buffer> {
    return readBytes(this.req, maxBytes);
  }

  /** The conversation or project whose folders a file route reads. */
  place(): { conversation?: number; project?: string } {
    const conversation = this.query("conversation");
    const project = this.query("project");
    return {
      ...(conversation === undefined
        ? {}
        : { conversation: Number(conversation) }),
      ...(project === undefined ? {} : { project }),
    };
  }

  /** Sends text or bytes as they are. */
  /** Sends a file to be saved under its own name. */
  async sendFile(path: string): Promise<typeof SENT> {
    this.res.writeHead(200, {
      "content-type": "application/octet-stream",
      "content-length": (await stat(path)).size,
      "content-disposition": `attachment; filename="${basename(path)}"`,
      "cache-control": "no-store",
    });
    await pipeline(createReadStream(path), this.res);
    return SENT;
  }

  /** Writes the request's body to a file, whatever it is. */
  async saveBody(path: string): Promise<void> {
    await pipeline(this.req, createWriteStream(path, { mode: 0o600 }));
  }

  /** Sends a page that Workstation did not write, for a frame of the app. */
  sendApart(page: string | Buffer, scripts = true): typeof SENT {
    const { preview } = this.session;
    const port = this.req.headers.host?.split(":").at(-1) ?? "";
    return this.send(
      "text/html; charset=utf-8",
      page,
      apartHeaders(
        scripts,
        preview === undefined ? undefined : previewOrigin(preview.id, port),
      ),
    );
  }

  send(type: string, body: string | Buffer, headers = {}): typeof SENT {
    this.res.writeHead(200, {
      "content-type": type,
      "content-length": Buffer.byteLength(body),
      "cache-control": "no-store",
      ...headers,
    });
    this.res.end(body);
    return SENT;
  }
}

/**
 * The sign-in the owner's yes comes from. Every change that may be one asks this first, and what counts as the owner's
 * yes is said here alone: not a preview's page, and not a sign-in that waits to be allowed.
 */
export function ownersYes({ session, waits }: Call): SessionInfo {
  if (session.preview !== undefined)
    throw new RequestError(403, "Only the owner can say yes to this.");
  if (waits)
    throw new RequestError(
      403,
      session.kind === "command"
        ? "Only you can do this, in the Workstation app. A program that signed in with the owner key can read and chat, and cannot give your yes."
        : "This sign-in is new. Allow it first in the Workstation window that is open already: New sign-in, at its foot.",
    );
  return session;
}

type Value<Name> = Name extends "n" ? number : string;
/** What a path's `:names` hand the handler, in order. */
type Values<Path> = Path extends `${string}:${infer Name}/${infer Rest}`
  ? [Value<Name>, ...Values<`/${Rest}`>]
  : Path extends `${string}:${infer Name}`
    ? [Value<Name>]
    : [];

type Route = {
  method: string;
  /** As it was written. */
  name: string;
  path: RegExp;
  numbers: boolean[];
  status: number;
  handle: (call: Call, ...values: never[]) => unknown;
};

/** The status of an answer that made something. */
export const created = 201;

/** A part of Core this computer may lack: there, or a 404 that says so. */
export function have<T>(value: T | undefined, what: string): T {
  if (value === undefined)
    throw new RequestError(404, `${what} are not available here.`);
  return value;
}

/** What each file of routes is given: `on` to add one, and what routes share. */
export type Api = {
  on: <Path extends string>(
    method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE",
    path: Path,
    handle: (call: Call, ...values: Values<Path>) => unknown,
    status?: number,
  ) => void;
  options: HttpOptions;
  streams: Streams;
  clearCookie: (req: IncomingMessage) => string;
  /** The project with this ID, or a 404. */
  projectOf: (id: string) => Project;
};

/** A list of routes, and the `on` that adds to it. */
export function routeList(): { routes: Route[]; on: Api["on"] } {
  const routes: Route[] = [];
  const on: Api["on"] = <Path extends string>(
    method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE",
    path: Path,
    handle: (call: Call, ...values: Values<Path>) => unknown,
    status = 200,
  ): void => {
    const names = path.match(/:\w+/g) ?? [];
    routes.push({
      method,
      name: `${method} ${path}`,
      path: new RegExp(
        `^${path.replace(/:\w+/g, (name) => (name === ":n" ? "(\\d+)" : "([^/]+)"))}$`,
      ),
      numbers: names.map((name) => name === ":n"),
      status,
      handle: handle as Route["handle"],
    });
  };
  return { routes, on };
}

/** The value a route answers a request with, or undefined when no route has its method and path. */
export async function answer(
  routes: readonly Route[],
  call: Call,
): Promise<{ status: number; body: unknown } | typeof SENT | undefined> {
  const path = call.url.pathname;
  for (const route of routes) {
    if (route.method !== call.req.method) continue;
    const match = route.path.exec(path);
    if (match === null) continue;
    if (call.session.preview !== undefined)
      refuseInPreview(call.req, route.name);
    else if (route.method !== "GET" && !FOR_PROGRAMS.has(route.name))
      ownersYes(call);
    const values = route.numbers.map((number, index) =>
      number ? Number(match[index + 1]) : match[index + 1],
    );
    const body = await route.handle(call, ...(values as never[]));
    return body === SENT
      ? SENT
      : { status: route.status, body: body ?? { ok: true } };
  }
  return undefined;
}
