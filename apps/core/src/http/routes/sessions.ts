// Who is signed in, and the event stream that keeps a client up to date.

import {
  ClientError,
  type PageKey,
  type ServerEvent,
  type Session,
  type SessionList,
} from "@workstation/protocol";
import type { SessionInfo } from "../../auth/auth.ts";
import { RequestError } from "../../shared/errors.ts";
import { type Api, type Call, SENT } from "../router.ts";

export function sessionsRoutes({
  on,
  streams,
  clearCookie,
  options,
}: Api): void {
  const { auth, conversation, providers, preferences, log } = options;
  const describe = (session: SessionInfo, current: SessionInfo): Session => ({
    id: session.id,
    client: session.client,
    createdAt: session.createdAt,
    lastSeenAt: session.lastSeenAt,
    expiresAt: session.expiresAt,
    current: session.id === current.id,
  });
  const signOut = async (call: Call, id: string): Promise<void> => {
    if (!(await auth.revoke(id)))
      throw new RequestError(404, "No such session.");
    streams.close(id);
    if (id === call.session.id) call.res.setHeader("set-cookie", clearCookie());
    log.info(`signed out browser session ${id}`);
  };
  on("GET", "/api/session", (c) => describe(c.session, c.session));
  on("POST", "/api/session/page", async (c) => {
    const key = await auth.pageKey(c.session.id);
    if (key === undefined)
      throw new RequestError(409, "Another page has this sign-in's key.");
    return { key } satisfies PageKey;
  });
  on(
    "GET",
    "/api/sessions",
    (c) =>
      ({
        sessions: auth.list().map((other) => describe(other, c.session)),
      }) satisfies SessionList,
  );
  on("POST", "/api/logout", (c) => signOut(c, c.session.id));
  on("DELETE", "/api/sessions/:id", signOut);
  on("POST", "/api/client-errors", async (c) => {
    const error = await c.body(ClientError);
    log.warn(`the web app failed to draw ${error.where}`, {
      message: error.message,
      ...(error.stack === undefined ? {} : { stack: error.stack }),
    });
  });
  on("GET", "/api/events", async (c) => {
    // No `conversation`: the coordinator. "none", or one that does not exist: no conversation, only the rest.
    const named = c.query("conversation");
    const asked = Number(named ?? "");
    const id =
      named === undefined
        ? conversation.store.resolve(undefined)
        : Number.isInteger(asked) && asked > 0
          ? conversation.store.resolve(asked)
          : undefined;
    const stream = streams.open(c.req, c.res, c.session.id);
    const send = (event: ServerEvent) => stream.send(event.type, event);
    // A deleted conversation ends the stream; reconnecting to it gives no conversation.
    if (id !== undefined)
      stream.onClose(
        await conversation.channels.subscribe(id, send, () => c.res.end()),
      );
    stream.onClose(
      conversation.store.subscribeWorkspace((workspace) =>
        send({ type: "workspace", workspace }),
      ),
    );
    stream.onClose(
      await providers.subscribe((state) => send({ type: "providers", state })),
    );
    send({ type: "preferences", preferences: preferences.get() });
    stream.onClose(
      preferences.subscribe((current) =>
        send({ type: "preferences", preferences: current }),
      ),
    );
    stream.onClose(options.widgets.subscribe(send));
    if (options.studios !== undefined)
      stream.onClose(options.studios.subscribe(send));
    return SENT;
  });
}
