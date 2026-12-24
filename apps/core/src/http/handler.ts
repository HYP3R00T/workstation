// Core's web address: plain HTTP for reads and sends, open lines for live events (a WebSocket for a page), the login link, and
// the built web app. Every request must name a loopback host (against DNS rebinding), every API call needs a session,
// and a browser's POST or WebSocket must come from one of Core's own origins (against cross-site requests).
import { randomBytes } from "node:crypto";
import { readFile, stat } from "node:fs/promises";
import type { IncomingMessage, ServerResponse } from "node:http";
import { extname, join, normalize, sep } from "node:path";
import {
  type AskedSignIn,
  type ClaimedSignIn,
  ClaimSignIn,
  type LoginLink,
} from "@workstation/protocol";
import {
  PAGE_KEY,
  PAGE_KEY_PATH,
  SESSION_COOKIE,
} from "@workstation/protocol/names";
import {
  type Auth,
  cookieAt,
  OWN_CLIENTS,
  readCookie,
  type SessionInfo,
} from "../auth/auth.ts";
import type { Scheduler } from "../builtins/kernel.ts";
import type { ClaudeProgram } from "../claude-code/program.ts";
import type { ConversationHost } from "../conversation/host.ts";
import type { NativePicker } from "../files/native-picker.ts";
import type { PathOpener } from "../files/open-path.ts";
import type { Terminals } from "../files/terminals.ts";
import type { Logger } from "../logging/logger.ts";
import type { Backups } from "../machine/backups.ts";
import type { LoadHistory } from "../machine/load.ts";
import type { LoginStart } from "../machine/login-start.ts";
import type { Updates } from "../machine/updates.ts";
import type { Media } from "../media/media.ts";
import {
  PreferencesError,
  type PreferencesStore,
} from "../preferences/store.ts";
import type { Previews } from "../previews/previews.ts";
import type { PromptShelf } from "../prompts/saved.ts";
import type { BackgroundChoice } from "../providers/background.ts";
import type { ExtraModelChoice } from "../providers/extra-models.ts";
import type { ProviderHost } from "../providers/host.ts";
import type { SecretStore } from "../secrets/store.ts";
import { RequestError } from "../shared/errors.ts";
import { webIsOn } from "../storage/web-switch.ts";
import type { StudioHost } from "../studios/host.ts";
import type { Rtk } from "../tools/rtk.ts";
import type { UsageDays } from "../usage/days.ts";
import type { Spending } from "../usage/spending.ts";
import type { Subscriptions } from "../usage/subscriptions.ts";
import type { WidgetHost } from "../widgets/host.ts";
import { FRAME_POLICY } from "./apart.ts";
import type { Address } from "./listen.ts";
import {
  holdPage,
  PREVIEW_COOKIE,
  pageOrigin,
  previewHost,
  sendAround,
  sendPageIn,
} from "./preview-site.ts";
import { Call, SENT } from "./router.ts";
import { sendMedia } from "./routes/files.ts";
import { apiRoutes } from "./routes.ts";
import { wantsSocket } from "./web-socket.ts";
import { parse, readJson, Streams, sendError, sendJson } from "./wire.ts";

export type HttpOptions = {
  auth: Auth;
  conversation: ConversationHost;
  providers: ProviderHost;
  preferences: PreferencesStore;
  scheduler: Scheduler;
  /** The machine's CPU and memory, now and over the last minutes. */
  load: LoadHistory;
  /** Update checks and Update now. */
  updates: Updates;
  backups: Backups;
  loginStart: LoginStart;
  /** The machine folder, and its logs, for the update script. */
  machineHome: string;
  /** The owner's folder Core uses now, and the one its next start will use (they differ after a move, until a restart). */
  folders?: () => Promise<{ folder: string; nextFolder: string }>;
  logs: string;
  /** The folder of the built web app, or undefined when another server (Vite) serves it. */
  webDist: string | undefined;
  /** The session cookie's name at the page's address: its own per machine folder (auth/auth.ts). */
  sessionCookie?: () => string;
  /** The previews of changes to Workstation. */
  previews?: Previews | undefined;
  /** Which origins may call Core, and where login links lead. */
  address: Pick<Address, "origins" | "page" | "lasting" | "showPage">;
  log: Logger;
  /** This computer's own file picker, when Core runs on a desktop. */
  picker: NativePicker | undefined;
  /** Opens checked paths in this computer's file manager, when Core runs on a desktop. */
  opener?: PathOpener | undefined;
  /** The owner's shells for the terminal panel. */
  terminals?: Terminals | undefined;
  /** The studios Core found, their routes, screens and streams. */
  studios?: StudioHost | undefined;
  /** The prompts the owner saved. */
  prompts: PromptShelf;
  /** Where the widgets sit. */
  widgets: WidgetHost;
  /** Tokens and cost per day (usage/days.ts). */
  usageDays?: UsageDays | undefined;
  /** What each subscription has used (usage/subscriptions.ts). */
  subscriptions: Subscriptions;
  /** What paid keys cost and the limits on it (usage/spending.ts). */
  spending: Spending;
  /** The image and decision models (providers/extra-models.ts). */
  extras: ExtraModelChoice;
  /** The engines for sound (media/media.ts). */
  media: Media;
  /** The Claude Code installed here, for Preferences. */
  claudeCode: Pick<ClaudeProgram, "status">;
  /** The model for Core's own small jobs (providers/background.ts). */
  background: BackgroundChoice;
  /** rtk, for Tools › Shorter command output. */
  rtk?: Rtk;
  /** The owner's secrets: names and dates out, values in only. */
  secrets?: SecretStore | undefined;
};

const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".json": "application/json",
  ".woff2": "font/woff2",
};

/** Changes that need no page key: taking it, and telling of an error in a page, which only writes to the log. */
const ANY_PAGE = new Set([PAGE_KEY_PATH, "/api/client-errors"]);

const WEB_OFF =
  "The browser version of Workstation is off. In a terminal: workstation web on";

function pathOf(req: IncomingMessage): string {
  return (req.url ?? "/").split("?")[0] ?? "/";
}

export function createHandler(options: HttpOptions) {
  const { auth, log } = options;
  const hostAllowed = (host: string | undefined): boolean =>
    host !== undefined &&
    options.address.origins().some((origin) => new URL(origin).host === host);

  const cookieName = (req: IncomingMessage) =>
    cookieAt(
      options.sessionCookie?.() ?? SESSION_COOKIE,
      req.headers.host ?? "",
      options.address.page,
    );
  const sessionOf = (req: IncomingMessage) =>
    auth.session(readCookie(req.headers.cookie, cookieName(req)));
  const streams = new Streams();
  auth.isOpen = (id) => streams.has(id);
  if (options.previews !== undefined)
    options.previews.cut = (sessions) => {
      for (const id of sessions) streams.close(id);
    };
  const answerApi = apiRoutes(
    options,
    streams,
    (req) =>
      `${previewHost(req.headers.host) === undefined ? cookieName(req) : PREVIEW_COOKIE}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0`,
  );

  const cookieFor = (
    req: IncomingMessage,
    session: string,
    expiresAt: number,
  ) =>
    `${cookieName(req)}=${session}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${Math.floor((expiresAt - Date.now()) / 1000)}`;

  async function login(
    req: IncomingMessage,
    res: ServerResponse,
    url: URL,
  ): Promise<void> {
    // The page shows why a sign-in failed; the reason goes in the address, never the code.
    const back = (reason: string) => {
      res.writeHead(303, {
        location: `/?login=${reason}`,
        "cache-control": "no-store",
      });
      res.end();
    };
    if (!auth.signIn.take()) return back("rate_limited");
    const code = url.searchParams.get("code") ?? "";
    const result = await auth.redeem(
      code,
      req.headers["user-agent"] ?? "unknown browser",
    );
    if (!result.ok) return back(result.reason);
    res.writeHead(303, {
      location: "/",
      "cache-control": "no-store",
      "set-cookie": cookieFor(req, result.session, result.expiresAt),
    });
    res.end();
    log.info(`signed in browser session ${result.id}`);
  }

  /** Whether a request may be answered: a browser's only while the browser version is on. */
  const welcome = (req: IncomingMessage): boolean =>
    webIsOn(options.machineHome) || sessionOf(req)?.kind !== undefined;

  /** What only a program that can read the owner token may ask; false when it was refused. */
  function fromOwner(req: IncomingMessage, res: ServerResponse): boolean {
    const header = req.headers.authorization ?? "";
    const token = header.startsWith("Bearer ")
      ? header.slice("Bearer ".length)
      : undefined;
    if (!auth.isOwnerToken(token)) {
      if (auth.signIn.take()) {
        sendError(res, 401, "The owner token is missing or wrong.");
      } else {
        sendError(res, 429, "Too many sign-in attempts.");
      }
      return false;
    }
    return true;
  }

  function loginLink(url: URL, res: ServerResponse): void {
    const asked = url.searchParams.get("for");
    const kind = OWN_CLIENTS.find((one) => one === asked);
    if (asked !== null && kind === undefined) {
      sendError(res, 400, `There is no sign-in for ${asked}.`);
      return;
    }
    const { code, expiresAt } = auth.issueCode(kind);
    const { page, lasting } = options.address;
    sendJson(res, 200, {
      url: `${kind === undefined ? page : lasting}/login?code=${code}`,
      expiresAt,
    } satisfies LoginLink);
  }

  /** What a browser may ask without a sign-in: to be given one, and how that stands (auth/asks.ts). */
  async function askSignIn(
    req: IncomingMessage,
    res: ServerResponse,
    path: string,
  ): Promise<void> {
    const seen = auth.isAnyoneThere();
    if (path === "/api/sign-in-asks") {
      const asked = auth.asking.take()
        ? auth.asks.ask(req.headers["user-agent"] ?? "unknown browser")
        : undefined;
      if (asked === undefined)
        return sendError(
          res,
          429,
          "Too many sign-ins are being asked for. Try again in a few minutes.",
        );
      const { secret, code, expiresAt } = asked;
      return sendJson(res, 200, {
        ...{ secret, code, expiresAt, seen },
      } satisfies AskedSignIn);
    }
    const { secret } = parse(ClaimSignIn, await readJson(req, 1024));
    const state = auth.asks.claim(secret);
    const answer: ClaimedSignIn =
      state === "allowed"
        ? { state, login: auth.issueCode(undefined, undefined, true).code }
        : state === "waiting"
          ? { state, seen }
          : { state };
    sendJson(res, 200, answer);
  }

  async function api(
    req: IncomingMessage,
    res: ServerResponse,
    url: URL,
  ): Promise<void> {
    if (req.method === "POST" && url.pathname === "/api/login-links")
      return fromOwner(req, res) ? loginLink(url, res) : undefined;
    if (req.method === "POST" && url.pathname === "/api/web") {
      if (!fromOwner(req, res)) return;
      const on = webIsOn(options.machineHome);
      sendJson(res, 200, { on });
      // Once this is answered: it may close the line it came on.
      return void setImmediate(() => void options.address.showPage(on));
    }
    if (req.method === "POST" && url.pathname === "/api/channel") {
      if (!fromOwner(req, res)) return;
      await options.preferences.reread("updates.channel");
      return sendJson(res, 200, {});
    }
    if (!welcome(req)) return sendError(res, 403, WEB_OFF);
    if (
      req.method === "POST" &&
      /^\/api\/sign-in-asks(\/claim)?$/.test(url.pathname)
    )
      return askSignIn(req, res, url.pathname);
    const media = /^\/api\/studio-media\/([\w-]+)\/([\w-]+)$/.exec(
      url.pathname,
    );
    if (req.method === "GET" && media !== null)
      return studioMedia(req, res, url, media[1] ?? "", media[2] ?? "");
    const session = sessionOf(req);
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
    const key = req.headers[PAGE_KEY];
    if (
      req.method !== "GET" &&
      !ANY_PAGE.has(url.pathname) &&
      !auth.isPage(session, typeof key === "string" ? key : undefined)
    )
      return sendError(
        res,
        403,
        "Only the page you signed in on may change things. Sign in again here with a new login link.",
      );
    // Only with the page's key: a cookie that got away cannot keep itself alive.
    if (req.method !== "GET" && !ANY_PAGE.has(url.pathname)) {
      const until = await auth.renew(session);
      const secret = readCookie(req.headers.cookie, cookieName(req));
      if (until !== undefined && secret !== undefined)
        res.setHeader("set-cookie", cookieFor(req, secret, until));
    }
    const answer = await answerApi(
      new Call(req, res, url, session, !auth.mayAnswer(session)),
    );
    if (answer !== SENT) sendJson(res, answer.status, answer.body);
  }

  /** A preview: the page round it, or the page of a changed folder in its frame (preview-site.ts). */
  async function preview(
    req: IncomingMessage,
    res: ServerResponse,
    at: NonNullable<ReturnType<typeof previewHost>>,
  ): Promise<void> {
    const shown = options.previews?.shown(at.id, res);
    if (shown === undefined || at.port !== options.previews?.port)
      return sendError(res, 404, "This preview has ended.");
    if (!at.page) return sendAround(req, res, { ...at, name: shown.name });
    if (!holdPage(req, res, at)) return;
    const url = new URL(req.url ?? "/", "http://core.invalid");
    const session = auth.session(
      readCookie(req.headers.cookie, PREVIEW_COOKIE),
      at.id,
    );
    if (url.pathname === "/login" && req.method === "GET") {
      if (session !== undefined) return sendPageIn(res, undefined);
      if (!auth.signIn.take())
        return sendError(res, 429, "Too many sign-in attempts.");
      const result = await auth.redeem(
        url.searchParams.get("code") ?? "",
        "A preview",
        at.id,
      );
      return result.ok
        ? sendPageIn(res, result.session)
        : sendError(res, 401, "Open the preview again from Workstation.");
    }
    if (session !== undefined && !webIsOn(options.machineHome) && !session.kind)
      return sendError(res, 403, WEB_OFF);
    if (!/^\/api(\/|$)/.test(url.pathname))
      return staticFile(req, res, url, shown.files);
    if (session === undefined)
      return sendError(res, 401, "Open the preview again from Workstation.");
    const origin = req.headers.origin;
    if (
      origin === undefined
        ? req.method !== "GET" || wantsSocket(req)
        : origin !== pageOrigin(at.id, at.port)
    )
      return sendError(res, 403, "Requests from other sites are refused.");
    return answerSigned(req, res, url, session);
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

  async function staticFile(
    req: IncomingMessage,
    res: ServerResponse,
    url: URL,
    dist = options.webDist,
  ): Promise<void> {
    if (dist === undefined || (req.method !== "GET" && req.method !== "HEAD")) {
      res.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
      res.end(
        dist === undefined
          ? "Core serves only the API here. Open the web dev server.\n"
          : "Not found.\n",
      );
      return;
    }
    const relative = normalize(decodeURIComponent(url.pathname)).replace(
      /^([/\\])+/,
      "",
    );
    let path = join(dist, relative);
    if (path !== dist && !path.startsWith(dist + sep))
      path = join(dist, "index.html");
    const found = await stat(path).catch(() => undefined);
    // An unknown path is a page of the app: serve the app and let it decide.
    if (found === undefined || !found.isFile()) path = join(dist, "index.html");
    if (
      dist === options.webDist &&
      path === join(dist, "index.html") &&
      !welcome(req)
    ) {
      res.writeHead(403, { "content-type": "text/plain; charset=utf-8" });
      return void res.end(`${WEB_OFF}\n`);
    }
    const body = await readFile(path).catch(() => undefined);
    if (body === undefined) {
      res.writeHead(503, { "content-type": "text/plain; charset=utf-8" });
      res.end(
        "The web app is not built. Run `pnpm --filter @workstation/web build`.\n",
      );
      return;
    }
    // The built files are nobody's secret, and a studio's frame, which has an origin of its own, loads them too.
    res.setHeader("access-control-allow-origin", "*");
    if (path === join(dist, "studio-frame.html")) {
      res.setHeader("x-frame-options", "SAMEORIGIN");
      res.setHeader("content-security-policy", FRAME_POLICY);
      res.setHeader("connection-allowlist", "(response-origin)");
      res.setHeader("x-dns-prefetch-control", "off");
    }
    const immutable = path.includes(`${sep}assets${sep}`);
    res.writeHead(200, {
      "content-type": TYPES[extname(path)] ?? "application/octet-stream",
      "cache-control": immutable
        ? "public, max-age=31536000, immutable"
        : "no-cache",
      "content-length": body.length,
    });
    res.end(req.method === "HEAD" ? undefined : body);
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
      const at = previewHost(req.headers.host);
      if (at !== undefined) return await preview(req, res, at);
      if (!hostAllowed(req.headers.host))
        return sendError(
          res,
          421,
          "Core answers only on its loopback address.",
        );
      const origin = req.headers.origin;
      if (
        ((req.method !== "GET" && req.method !== "HEAD") || wantsSocket(req)) &&
        origin !== undefined &&
        !options.address.origins().includes(origin)
      ) {
        return sendError(res, 403, "Requests from other sites are refused.");
      }
      const url = new URL(req.url ?? "/", "http://core.invalid");
      if (url.pathname === "/login" && req.method === "GET")
        return await login(req, res, url);
      if (url.pathname === "/api" || url.pathname.startsWith("/api/"))
        return await api(req, res, url);
      return await staticFile(req, res, url);
    } catch (error) {
      // Too late for an answer: a line that was open already ends instead.
      if (error instanceof RequestError && res.headersSent)
        return void req.destroy();
      if (error instanceof PreferencesError && error.current !== undefined) {
        return sendJson(res, error.status, {
          error: error.message,
          current: error.current,
        });
      }
      if (error instanceof RequestError)
        return sendError(res, error.status, error.message);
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
  };
}
