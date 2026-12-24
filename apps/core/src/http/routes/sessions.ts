// Who is signed in, and the live line that keeps a client up to date.

import {
  ClientError,
  PageKey,
  type ServerEvent,
  type Session,
  type SessionList,
} from "@workstation/protocol";
import { type SessionInfo, signedInAs } from "../../auth/auth.ts";
import { givenIn } from "../../conversation/host/recording.ts";
import { COPY } from "../../shared/copy.ts";
import { RequestError } from "../../shared/errors.ts";
import { type Api, type Call, ownersYes, SENT } from "../router.ts";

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
    ...(session.kind === "command" ? { program: true } : {}),
    ...(auth.mayAnswer(session) ? {} : { waits: true }),
    ...(session.preview !== undefined
      ? { preview: "page" }
      : COPY === undefined
        ? {}
        : { preview: COPY }),
  });
  const signOut = async (call: Call, id: string): Promise<void> => {
    const ended = await auth.revoke(id);
    if (ended.length === 0) throw new RequestError(404, "No such session.");
    for (const one of ended) streams.close(one);
    if (id === call.session.id)
      call.res.setHeader("set-cookie", clearCookie(call.req));
    log.info(`signed out browser session ${id}`);
  };
  on("GET", "/api/session", (c) => describe(c.session, c.session));
  on("POST", "/api/session/page", async (c) => {
    const { key } = await c.body(PageKey);
    if (!(await auth.holdPage(c.session.id, key)))
      throw new RequestError(409, "Another page has this sign-in's key.");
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
  on("POST", "/api/sessions/:id/allow", async (_, id) => {
    if (!(await auth.allow(id)))
      throw new RequestError(404, "No such session.");
    log.info(`allowed session ${id} to give the owner's yes`);
  });
  // A browser that asked for a sign-in (auth/asks.ts). Not in FOR_PROGRAMS, so only who may give the owner's yes gets here.
  on("POST", "/api/sign-in-asks/:id/allow", (c, id) => {
    const by = signedInAs(ownersYes(c));
    const ask = auth.asks.settle(id, true);
    if (ask === undefined)
      throw new RequestError(404, "That request has ended.");
    conversation.env.record.add({
      kind: "yes",
      who: "You",
      text: `Sign in a browser that asked, code ${ask.code}: ${ask.client}\n${givenIn(by)}`,
    });
  });
  on("DELETE", "/api/sign-in-asks/:id", (c, id) => {
    ownersYes(c);
    auth.asks.settle(id, false);
  });
  on("POST", "/api/session/ask", (c) => auth.ask(c.session.id));
  on("POST", "/api/client-errors", async (c) => {
    const error = await c.body(ClientError);
    log.warn(`the web app failed to draw ${error.where}`, {
      message: error.message,
      ...(error.stack === undefined ? {} : { stack: error.stack }),
    });
  });
  on("GET", "/api/events", async (c) => {
    const preview = c.session.preview !== undefined;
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
        await conversation.channels.subscribe(id, send, stream.end),
      );
    stream.onClose(
      conversation.store.subscribeWorkspace((workspace) =>
        send({ type: "workspace", workspace }),
      ),
    );
    stream.onClose(
      await providers.subscribe(({ login, ...state }) =>
        send({
          type: "providers",
          // A sign-in to a provider that goes on now holds its codes.
          state: preview || login === undefined ? state : { ...state, login },
        }),
      ),
    );
    send({ type: "preferences", preferences: preferences.get() });
    stream.onClose(
      preferences.subscribe((current) =>
        send({ type: "preferences", preferences: current }),
      ),
    );
    if (preview) {
      stream.onClose(options.widgets.subscribePreview(send));
      return SENT;
    }
    stream.onClose(options.widgets.subscribe(send));
    const signIns = () => {
      const may = auth.mayAnswer(c.session);
      const mine = may ? auth.waiting() : [];
      send({
        type: "sign-ins",
        waiting: mine
          .filter((one) => one.id !== c.session.id)
          .map((one) => describe(one, c.session)),
        asks: may ? auth.asks.list() : [],
      });
    };
    signIns();
    stream.onClose(auth.watch(signIns));
    // One that asked and went away is asked about no longer.
    stream.onClose(() => auth.changed());
    if (options.studios !== undefined)
      stream.onClose(options.studios.subscribe(send));
    return SENT;
  });
}
