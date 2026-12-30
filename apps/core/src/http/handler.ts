// Core's web address: plain HTTP for reads and sends, open lines for live events (a WebSocket for a page), the login link, and
// the built web app. Every request must name a loopback host, or the one of the way it came by (against DNS rebinding), every API call needs a session,
// and a browser's POST or WebSocket must come from one of Core's own origins (against cross-site requests).
import { randomBytes } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import { ConnectSetup } from "@workstation/protocol";
import { PAGE_KEY, PAGE_KEY_PATH } from "@workstation/protocol/names";
import type { Logger } from "../base/logging/logger.ts";
import { PreferencesError } from "../base/preferences/store.ts";
import { messageOf, RequestError } from "../base/shared/errors.ts";
import { given } from "../base/shared/given.ts";
import { inBackground } from "../base/shared/in-background.ts";
import { type WebAnswer, webIsOn } from "../base/storage/web-switch.ts";
import type { SessionInfo } from "../safety/auth/auth.ts";
import { sendAppFile, WEB_OFF } from "./app-files.ts";
import { Callers } from "./caller.ts";
import type { HttpOptions } from "./options.ts";
import { Call, SENT } from "./router.ts";
import { sendMedia } from "./routes/files.ts";
import { apiRoutes } from "./routes.ts";
import { SignIn } from "./sign-in.ts";
import { wantsSocket } from "./web-socket.ts";
import { parse, readJson, Streams, sendError, sendJson } from "./wire.ts";

/** Changes that need no page key: taking it, and telling of an error in a page, which only writes to the log. */
const ANY_PAGE = new Set([PAGE_KEY_PATH, "/api/client-errors"]);

function pathOf(req: IncomingMessage): string {
  return (req.url ?? "/").split("?")[0] ?? "/";
}

export function createHandler(options: HttpOptions) {
  const { auth, log } = options;
  const callers = new Callers(options);
  const signIn = new SignIn(options, callers);
  const streams = new Streams();
  auth.isOpen = (id) => streams.has(id);
  const answerApi = apiRoutes(options, streams, (req) =>
    callers.endedCookie(req),
  );

  /** Does as the switch of the browser version says, and tells the command why the page could not open. */
  async function turnWeb(res: ServerResponse): Promise<void> {
    const { address } = options;
    const on = webIsOn(options.machineHome);
    let problem: string | undefined;
    if (on)
      await address.showPage(true).catch((error: unknown) => {
        problem = messageOf(error);
        log.warn("could not open the page", { error });
      });
    sendJson(res, 200, { on, ...given({ problem }) } satisfies WebAnswer);
    // Once this is answered: the lines that end may include the one it came on.
    setImmediate(() => {
      address.endLines();
      if (!on) inBackground(address.showPage(false), log, "close the page");
    });
  }

  async function api(
    req: IncomingMessage,
    res: ServerResponse,
    url: URL,
  ): Promise<void> {
    if (req.method === "POST" && url.pathname === "/api/login-links")
      return signIn.fromOwner(req, res)
        ? signIn.loginLink(url, res)
        : undefined;
    if (req.method === "POST" && url.pathname === "/api/web")
      return signIn.fromOwner(req, res) ? turnWeb(res) : undefined;
    if (req.method === "POST" && url.pathname === "/api/channel") {
      if (!signIn.fromOwner(req, res)) return;
      await options.preferences.reread("updates.channel");
      return sendJson(res, 200, {});
    }
    if (req.method === "POST" && url.pathname === "/api/connect-setup") {
      if (!signIn.fromOwner(req, res)) return;
      const order = parse(ConnectSetup, await readJson(req, 1024));
      return sendJson(res, 200, await options.connect.setUp(order));
    }
    if (!callers.welcome(req)) return sendError(res, 403, WEB_OFF);
    if (
      req.method === "POST" &&
      /^\/api\/sign-in-asks(\/claim)?$/.test(url.pathname)
    )
      return signIn.askSignIn(req, res, url.pathname);
    const media = /^\/api\/studio-media\/([\w-]+)\/([\w-]+)$/.exec(
      url.pathname,
    );
    if (req.method === "GET" && media !== null)
      return studioMedia(req, res, url, media[1] ?? "", media[2] ?? "");
    const session = callers.sessionOf(req);
    if (session === undefined)
      return sendError(res, 401, "Sign in with a login link first.");
    return answerSigned(req, res, url, session);
  }

  /** Answers someone who is signed in; a change only to the page that holds the sign-in's key. */
  async function answerSigned(
    req: IncomingMessage,
    res: ServerResponse,
    url: URL,
    session: SessionInfo,
  ): Promise<void> {
    const said = req.headers[PAGE_KEY];
    const key = typeof said === "string" ? said : undefined;
    if (
      req.method !== "GET" &&
      !ANY_PAGE.has(url.pathname) &&
      !auth.isPage(session, key)
    )
      return sendError(
        res,
        403,
        "Only the page you signed in on may change things. Sign in again here with a new login link.",
      );
    // Only with the page's key: a cookie that got away cannot keep itself alive.
    if (
      req.method === "GET"
        ? auth.hasKey(session, key)
        : !ANY_PAGE.has(url.pathname)
    ) {
      const until = await auth.renew(session);
      const secret = callers.secretOf(req);
      if (until !== undefined && secret !== undefined)
        res.setHeader("set-cookie", callers.cookieFor(req, secret, until));
    }
    const answer = await answerApi(
      new Call(req, res, url, session, !auth.mayAnswer(session)),
    );
    if (answer !== SENT) sendJson(res, answer.status, answer.body);
  }

  /** A file a studio's frame shows, from the folders of the studio's own project. The frame has a key and no session. */
  async function studioMedia(
    req: IncomingMessage,
    res: ServerResponse,
    url: URL,
    id: string,
    key: string,
  ): Promise<void> {
    const project = options.studios?.get(id).projectId;
    if (!auth.isMediaKey(id, key) || project === undefined)
      return sendError(res, 401, "This is not a key for that studio.");
    // The frame's origin is its own, so a picture is readable there only with this.
    res.setHeader("access-control-allow-origin", "*");
    const { folders } = options.conversation;
    await sendMedia(
      req,
      res,
      await folders.projectFileRealPath(
        { project },
        url.searchParams.get("path") ?? "",
      ),
    );
  }

  return async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    // Only the path is logged: query strings can carry one-time login codes.
    const started = performance.now();
    res.once("finish", () =>
      log.debug(`${req.method} ${pathOf(req)} ${res.statusCode}`, {
        ms: Math.round(performance.now() - started),
      }),
    );
    res.setHeader("x-content-type-options", "nosniff");
    res.setHeader("referrer-policy", "no-referrer");
    res.setHeader("x-frame-options", "DENY");
    res.setHeader(
      "content-security-policy",
      "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob:; frame-ancestors 'none'",
    );
    try {
      if (!callers.hostAllowed(req))
        return sendError(res, 421, "Core does not answer to that address.");
      // What Tailscale puts on a request from the open internet. A private address is not for that.
      if (req.headers["tailscale-funnel-request"] !== undefined)
        return sendError(res, 403, "Workstation is not for the internet.");
      const origin = req.headers.origin;
      if (
        ((req.method !== "GET" && req.method !== "HEAD") || wantsSocket(req)) &&
        origin !== undefined &&
        !callers.originsFor(req).includes(origin)
      ) {
        return sendError(res, 403, "Requests from other sites are refused.");
      }
      const url = new URL(req.url ?? "/", "http://core.invalid");
      if (url.pathname === "/login" && req.method === "GET")
        return await signIn.login(req, res, url);
      if (url.pathname === "/api" || url.pathname.startsWith("/api/"))
        return await api(req, res, url);
      return await sendAppFile(options.webDist, req, res, url, () =>
        callers.welcome(req),
      );
    } catch (error) {
      answerError(error, req, res, log);
    }
  };
}

/** Answers a request that failed: what is wrong with it, or that Core failed. */
function answerError(
  error: unknown,
  req: IncomingMessage,
  res: ServerResponse,
  log: Logger,
): void {
  // Too late for an answer: a line that was open already ends instead.
  if (error instanceof RequestError && res.headersSent)
    return void req.destroy();
  if (error instanceof PreferencesError && error.current !== undefined)
    return void sendJson(res, error.status, {
      error: error.message,
      current: error.current,
    });
  if (error instanceof RequestError)
    return void sendError(res, error.status, error.message);
  // The browser gets a safe message with an ID; the details, secrets removed, go to the log under that ID.
  const errorId = randomBytes(4).toString("hex");
  log.error(`request failed: ${req.method} ${pathOf(req)}`, {
    errorId,
    error,
  });
  if (!res.headersSent)
    sendError(
      res,
      500,
      `Core failed to answer this request (error ${errorId}). The details are in Core's log.`,
    );
  else req.destroy();
}
