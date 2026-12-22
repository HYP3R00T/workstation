// Core's web address: plain HTTP for reads and sends, one SSE stream per client for live events, the login link, and
// the built web app. Every request must name a loopback host (against DNS rebinding), every API call needs a session,
// and a browser's POST must come from one of Core's own origins (against cross-site requests).
import { randomBytes } from "node:crypto";
import { createReadStream } from "node:fs";
import { readFile, stat, statfs } from "node:fs/promises";
import type { IncomingMessage, ServerResponse } from "node:http";
import { cpus, freemem, homedir, hostname, loadavg, totalmem } from "node:os";
import { extname, join, normalize, sep } from "node:path";
import {
  AnswerAsk,
  ClientError,
  CompactRequest,
  CreateConversation,
  CreateProject,
  CreateSchedule,
  CreateSection,
  CreateTerminal,
  DecideProposal,
  type ErrorBody,
  ForkConversation,
  LoginAnswer,
  type LoginLink,
  MarkInboxRead,
  ModelOptions,
  ModelRef,
  OpenCoordinator,
  OpenIn,
  OpenPicker,
  OpenSkillPath,
  OWNER_MESSAGE,
  PageQuery,
  type PickedPaths,
  type PickerInfo,
  PreferencesPatch,
  type ProjectRepositories,
  PromptPreviewRequest,
  RenameSecret,
  ResetRequest,
  RunOverrides,
  SaveAgentDef,
  SaveNote,
  SaveQuestion,
  ScheduleWhen,
  SendMessage,
  type ServerEvent,
  type Session,
  type SessionList,
  SetActiveAgent,
  SetAgentRoots,
  SetAgents,
  SetDelegationOrder,
  SetInstructions,
  SetSecret,
  SetSkillRoots,
  SetSkills,
  SetStudio,
  SetStudioFolders,
  SetTools,
  SetWorkspaceFolders,
  StartLogin,
  SwitchBranch,
  TerminalInput,
  TerminalResize,
  ThinkingChoice,
  UpdateConversation,
  UpdateCoordinator,
  UpdatePersonalization,
  UpdateProject,
  UpdateSchedule,
  UpdateSection,
  UpdateWork,
} from "@workstation/protocol";
import { z } from "zod";
import {
  type Auth,
  readCookie,
  SESSION_COOKIE,
  type SessionInfo,
} from "../auth/auth.ts";
import {
  canOpenTerminal,
  detectAgents,
  launchOf,
  openTerminal,
  runByCall,
  runById,
  runsOf,
  ScheduleError,
  type Scheduler,
} from "../builtins/kernel.ts";
import type { ConversationHost } from "../conversation/host.ts";
import { listFolders, WorkspaceError } from "../conversation/workspace.ts";
import {
  gitActivity,
  githubItems,
  projectBranches,
  projectGitHub,
  switchBranch,
} from "../files/git-home.ts";
import { repositorySummary } from "../files/git-summary.ts";
import type { NativePicker } from "../files/native-picker.ts";
import type { PathOpener } from "../files/open-path.ts";
import { TerminalError, type Terminals } from "../files/terminals.ts";
import type { Logger } from "../logging/logger.ts";
import { aboutInfo, listLicences, type Updates } from "../machine/about.ts";
import { findCommands } from "../machine/commands.ts";
import { findOpenInApps, OpenInError, openIn } from "../machine/open-in.ts";
import {
  PreferencesError,
  type PreferencesStore,
} from "../preferences/store.ts";
import { ProviderError, type ProviderHost } from "../providers/host.ts";
import { prunePicker } from "../providers/picker.ts";
import { SecretError, type SecretStore } from "../secrets/store.ts";
import { StudioError, type StudioHost } from "../studios/host.ts";
import type { Rtk } from "../tools/rtk.ts";
import type { UsageDays } from "../usage/days.ts";
import type { Subscriptions } from "../usage/subscriptions.ts";

export type HttpOptions = {
  auth: Auth;
  conversation: ConversationHost;
  providers: ProviderHost;
  preferences: PreferencesStore;
  scheduler: Scheduler;
  /** Update checks and Update now. */
  updates: Updates;
  /** The machine folder, and its logs, for the update script. */
  machineHome: string;
  /** The owner's folder Core uses now, and the one its next start will use (they differ after a move, until a restart). */
  folders?: () => Promise<{ folder: string; nextFolder: string }>;
  logs: string;
  /** The folder of the built web app, or undefined when another server (Vite) serves it. */
  webDist: string | undefined;
  /** The session cookie's name: its own per Core port, so two Cores on one host keep separate sign-ins. */
  sessionCookie?: () => string;
  /** Origins allowed to call Core: its own, and the web dev server's in development. */
  origins: () => readonly string[];
  /** Where login links point: Core itself, or the web dev server that proxies to it. */
  publicUrl: () => string;
  log: Logger;
  /** This computer's own file picker, when Core runs on a desktop. */
  picker: NativePicker | undefined;
  /** Opens checked paths in this computer's file manager, when Core runs on a desktop. */
  opener?: PathOpener | undefined;
  /** The owner's shells for the terminal panel. */
  terminals?: Terminals | undefined;
  /** The studios Core found, their routes, screens and streams. */
  studios?: StudioHost | undefined;
  /** Tokens and cost per day (usage/days.ts). */
  usageDays?: UsageDays | undefined;
  /** What each subscription has used (usage/subscriptions.ts). */
  subscriptions: Subscriptions;
  /** rtk, for Tools › Shorter command output. */
  rtk?: Rtk;
  /** The owner's secrets: names and dates out, values in only. */
  secrets?: SecretStore | undefined;
};

const MAX_BODY_BYTES = 1024 * 1024;
const MAX_MESSAGE_BYTES = 64 * 1024 * 1024;
const HEARTBEAT_MS = 10_000;

/** What `GET /api/files/media` sends, by extension. */
const MEDIA_TYPES: Record<string, string> = {
  ".mp4": "video/mp4",
  ".m4v": "video/mp4",
  ".mov": "video/quicktime",
  ".webm": "video/webm",
  ".mkv": "video/x-matroska",
  ".mp3": "audio/mpeg",
  ".m4a": "audio/mp4",
  ".wav": "audio/wav",
  ".ogg": "audio/ogg",
  ".flac": "audio/flac",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
};
/** A client this far behind is cut off; it reconnects and gets a fresh snapshot. */
const MAX_BUFFERED_BYTES = 4 * 1024 * 1024;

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

class HttpError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  const text = JSON.stringify(body);
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "content-length": Buffer.byteLength(text),
  });
  res.end(text);
}

function sendError(res: ServerResponse, status: number, message: string): void {
  sendJson(res, status, { error: message } satisfies ErrorBody);
}

async function readJson(
  req: IncomingMessage,
  maxBytes = MAX_BODY_BYTES,
): Promise<unknown> {
  if (!(req.headers["content-type"] ?? "").startsWith("application/json")) {
    throw new HttpError(415, "Send JSON with content-type application/json.");
  }
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > maxBytes)
      throw new HttpError(413, "The request body is too large.");
    chunks.push(chunk as Buffer);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new HttpError(400, "The request body is not valid JSON.");
  }
}

function parse<T extends z.ZodType>(schema: T, value: unknown): z.infer<T> {
  const result = schema.safeParse(value);
  if (!result.success)
    throw new HttpError(
      400,
      result.error.issues.map((issue) => issue.message).join("; "),
    );
  return result.data;
}

function pathOf(req: IncomingMessage): string {
  return (req.url ?? "/").split("?")[0] ?? "/";
}

export function createHandler(options: HttpOptions) {
  const { auth, conversation, providers, preferences, log } = options;
  /** One system file picker at a time. */
  let picking = false;

  const hostAllowed = (host: string | undefined): boolean =>
    host !== undefined &&
    options.origins().some((origin) => new URL(origin).host === host);

  /** Open event streams per session ID, so revoking a session also cuts its streams. */
  const streams = new Map<string, Set<ServerResponse>>();
  const closeStreams = (sessionId: string) => {
    for (const res of streams.get(sessionId) ?? []) res.destroy();
    streams.delete(sessionId);
  };

  const cookieName = () => options.sessionCookie?.() ?? SESSION_COOKIE;
  const sessionOf = (req: IncomingMessage): SessionInfo | undefined =>
    auth.session(readCookie(req.headers.cookie, cookieName()));

  const clearCookie = () =>
    `${cookieName()}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0`;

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
    const maxAge = Math.floor((result.expiresAt - Date.now()) / 1000);
    res.writeHead(303, {
      location: "/",
      "cache-control": "no-store",
      "set-cookie": `${cookieName()}=${result.session}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${maxAge}`,
    });
    res.end();
    log.info(`signed in browser session ${result.id}`);
  }

  function loginLink(req: IncomingMessage, res: ServerResponse): void {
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
      return;
    }
    const { code, expiresAt } = auth.issueCode();
    sendJson(res, 200, {
      url: `${options.publicUrl()}/login?code=${code}`,
      expiresAt,
    } satisfies LoginLink);
  }

  async function events(
    req: IncomingMessage,
    res: ServerResponse,
    url: URL,
    session: SessionInfo,
  ): Promise<void> {
    // No `conversation`: the coordinator. "none", or one that does not exist: no conversation, only the rest.
    const named = url.searchParams.get("conversation");
    const asked = Number(named ?? "");
    const id =
      named === null
        ? conversation.resolve(undefined)
        : Number.isInteger(asked) && asked > 0
          ? conversation.resolve(asked)
          : undefined;
    res.writeHead(200, {
      "content-type": "text/event-stream; charset=utf-8",
      "cache-control": "no-store",
      connection: "keep-alive",
      "x-accel-buffering": "no",
    });
    res.write("retry: 1000\n\n");
    // A stream that breaks is cleaned up on close; its error must not stop Core.
    res.on("error", () => {});
    const send = (event: ServerEvent) => {
      if (res.destroyed || res.writableEnded) return;
      if (res.writableLength > MAX_BUFFERED_BYTES) {
        res.destroy();
        return;
      }
      res.write(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`);
    };
    const own = streams.get(session.id) ?? new Set<ServerResponse>();
    streams.set(session.id, own);
    own.add(res);
    const heartbeat = setInterval(() => send({ type: "ping" }), HEARTBEAT_MS);
    const unsubscribes: (() => void)[] = [];
    let closed = false;
    req.on("close", () => {
      closed = true;
      clearInterval(heartbeat);
      own.delete(res);
      for (const unsubscribe of unsubscribes) unsubscribe();
    });
    // A deleted conversation ends the stream; reconnecting to it gives no conversation.
    if (id !== undefined)
      unsubscribes.push(
        await conversation.subscribe(id, send, () => res.end()),
      );
    unsubscribes.push(
      conversation.subscribeWorkspace((workspace) =>
        send({ type: "workspace", workspace }),
      ),
    );
    unsubscribes.push(
      await providers.subscribe((state) => send({ type: "providers", state })),
    );
    send({ type: "preferences", preferences: preferences.get() });
    unsubscribes.push(
      preferences.subscribe((current) =>
        send({ type: "preferences", preferences: current }),
      ),
    );
    if (closed || res.destroyed) {
      for (const unsubscribe of unsubscribes) unsubscribe();
    }
  }

  /** The terminal panel: list, open, follow (an event stream), type into, resize and close the owner's shells. */
  async function terminal(
    req: IncomingMessage,
    res: ServerResponse,
    route: string,
    session: SessionInfo,
  ): Promise<void> {
    const shells = options.terminals;
    if (shells === undefined)
      return sendError(res, 404, "Terminals are not available here.");
    if (route === "GET /api/terminals")
      return sendJson(res, 200, { terminals: shells.list() });
    if (route === "POST /api/terminals") {
      const input = parse(CreateTerminal, await readJson(req));
      return sendJson(res, 201, await shells.create(input));
    }
    const match = /^(\w+) \/api\/terminals\/([\w-]+)(?:\/(\w+))?$/.exec(route);
    const [, method, id, action] = match ?? [];
    if (id === undefined) return sendError(res, 404, "Not found.");
    if (method === "GET" && action === "stream") {
      res.writeHead(200, {
        "content-type": "text/event-stream; charset=utf-8",
        "cache-control": "no-store",
        connection: "keep-alive",
        "x-accel-buffering": "no",
      });
      res.on("error", () => {});
      const own = streams.get(session.id) ?? new Set<ServerResponse>();
      streams.set(session.id, own);
      own.add(res);
      const stop = shells.follow(id, (event) => {
        if (res.destroyed || res.writableEnded) return;
        if (res.writableLength > MAX_BUFFERED_BYTES) {
          res.destroy();
          return;
        }
        res.write(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`);
      });
      const heartbeat = setInterval(() => {
        if (!res.destroyed) res.write(": ping\n\n");
      }, HEARTBEAT_MS);
      req.on("close", () => {
        clearInterval(heartbeat);
        own.delete(res);
        stop();
      });
      return;
    }
    if (method === "POST" && action === "input") {
      const { data } = parse(TerminalInput, await readJson(req));
      shells.write(id, data);
      return sendJson(res, 200, { ok: true });
    }
    if (method === "POST" && action === "resize") {
      const { cols, rows } = parse(TerminalResize, await readJson(req));
      shells.resize(id, cols, rows);
      return sendJson(res, 200, { ok: true });
    }
    if (method === "DELETE" && action === undefined) {
      shells.close(id);
      return sendJson(res, 200, { ok: true });
    }
    return sendError(res, 404, "Not found.");
  }

  const describe = (session: SessionInfo, current: SessionInfo): Session => ({
    id: session.id,
    client: session.client,
    createdAt: session.createdAt,
    lastSeenAt: session.lastSeenAt,
    expiresAt: session.expiresAt,
    current: session.id === current.id,
  });

  /** The studios: the list and switches, and each one's screens, routes and stream (studios/host.ts). */
  async function studioRoute(
    req: IncomingMessage,
    res: ServerResponse,
    url: URL,
    route: string,
  ): Promise<void> {
    const studios = options.studios;
    if (studios === undefined)
      return sendError(res, 404, "Studios are not available here.");
    if (route === "GET /api/studios") return sendJson(res, 200, studios.list());
    if (route === "PUT /api/studio-folders") {
      const { folders } = parse(SetStudioFolders, await readJson(req));
      return sendJson(res, 200, await studios.setFolders(folders));
    }
    const match = /^\/api\/studios\/([a-z][a-z0-9-]*)(\/.*)?$/.exec(
      url.pathname,
    );
    const [, id, rest = ""] = match ?? [];
    if (id === undefined) return sendError(res, 404, "Not found.");
    const method = req.method ?? "GET";
    if (rest === "" && method === "GET")
      return sendJson(res, 200, studios.get(id));
    if (rest === "" && method === "PUT") {
      const { enabled } = parse(SetStudio, await readJson(req));
      return sendJson(res, 200, await studios.setEnabled(id, enabled));
    }
    if (rest === "/reload" && method === "POST")
      return sendJson(res, 200, await studios.reload(id));
    if (rest === "/web.js" && method === "GET") {
      const code = studios.webCode(id);
      res.writeHead(200, {
        "content-type": "text/javascript; charset=utf-8",
        "cache-control": "no-store",
      });
      res.end(code);
      return;
    }
    if (rest === "/web.css" && method === "GET") {
      res.writeHead(200, {
        "content-type": "text/css; charset=utf-8",
        "cache-control": "no-store",
      });
      res.end(studios.webStyles(id));
      return;
    }
    if (rest === "/stream" && method === "GET") {
      const stop = studios.follow(id, (event) => {
        if (res.destroyed || res.writableEnded) return;
        if (res.writableLength > MAX_BUFFERED_BYTES) {
          res.destroy();
          return;
        }
        res.write(`event: ${event.kind}\ndata: ${JSON.stringify(event)}\n\n`);
      });
      res.writeHead(200, {
        "content-type": "text/event-stream; charset=utf-8",
        "cache-control": "no-store",
        connection: "keep-alive",
        "x-accel-buffering": "no",
      });
      res.write("retry: 1000\n\n");
      res.on("error", () => {});
      const heartbeat = setInterval(() => {
        if (!res.destroyed) res.write(": ping\n\n");
      }, HEARTBEAT_MS);
      req.on("close", () => {
        clearInterval(heartbeat);
        stop();
      });
      return;
    }
    if (rest.startsWith("/api/")) {
      if (
        method !== "GET" &&
        method !== "POST" &&
        method !== "PUT" &&
        method !== "DELETE"
      )
        return sendError(
          res,
          405,
          "Studio routes take GET, POST, PUT and DELETE.",
        );
      const hasBody =
        (req.headers["content-type"] ?? "") !== "" &&
        req.headers["content-length"] !== "0";
      const body =
        method === "GET" || !hasBody ? undefined : await readJson(req);
      const answer = await studios.call(id, {
        method,
        path: rest.slice("/api".length),
        query: Object.fromEntries(url.searchParams),
        body,
      });
      return sendJson(res, answer.status, answer.body);
    }
    return sendError(res, 404, "Not found.");
  }

  async function api(
    req: IncomingMessage,
    res: ServerResponse,
    url: URL,
  ): Promise<void> {
    const route = `${req.method} ${url.pathname}`;
    if (route === "POST /api/login-links") return loginLink(req, res);
    const session = sessionOf(req);
    if (session === undefined) {
      return sendError(res, 401, "Sign in with a login link first.");
    }
    if (route === "GET /api/session") {
      return sendJson(res, 200, describe(session, session));
    }
    if (route === "GET /api/sessions") {
      const sessions = auth.list().map((other) => describe(other, session));
      return sendJson(res, 200, { sessions } satisfies SessionList);
    }
    if (route === "POST /api/logout") {
      await auth.revoke(session.id);
      closeStreams(session.id);
      res.setHeader("set-cookie", clearCookie());
      log.info(`signed out browser session ${session.id}`);
      return sendJson(res, 200, { ok: true });
    }
    if (route === "POST /api/client-errors") {
      const error = parse(ClientError, await readJson(req));
      log.warn(`the web app failed to draw ${error.where}`, {
        message: error.message,
        ...(error.stack === undefined ? {} : { stack: error.stack }),
      });
      return sendJson(res, 200, { ok: true });
    }
    const revoke = /^DELETE \/api\/sessions\/([0-9a-f]+)$/.exec(route);
    if (revoke !== null) {
      const id = revoke[1] ?? "";
      if (!(await auth.revoke(id))) {
        return sendError(res, 404, "No such session.");
      }
      closeStreams(id);
      if (id === session.id) res.setHeader("set-cookie", clearCookie());
      log.info(`revoked browser session ${id}`);
      return sendJson(res, 200, { ok: true });
    }
    if (route === "GET /api/events") return events(req, res, url, session);
    if (route === "GET /api/workspace") {
      return sendJson(res, 200, conversation.workspace());
    }
    if (route === "PATCH /api/personalization") {
      const patch = parse(UpdatePersonalization, await readJson(req));
      return sendJson(
        res,
        200,
        await conversation.updatePersonalization(patch),
      );
    }
    if (route === "PATCH /api/coordinator") {
      const patch = parse(UpdateCoordinator, await readJson(req));
      return sendJson(res, 200, await conversation.updateCoordinator(patch));
    }
    if (route === "POST /api/prompt-preview") {
      const input = parse(PromptPreviewRequest, await readJson(req));
      return sendJson(res, 200, await conversation.promptPreview(input));
    }
    if (route === "POST /api/notes") {
      const input = parse(SaveNote, await readJson(req));
      return sendJson(
        res,
        200,
        await conversation.remember(input.scope, input.text),
      );
    }
    const note = /^(PATCH|DELETE) \/api\/notes\/([\w-]+)$/.exec(route);
    if (note !== null) {
      const id = note[2] ?? "";
      if (note[1] === "DELETE")
        return sendJson(res, 200, await conversation.forget(id));
      const { text } = parse(
        SaveNote.pick({ text: true }),
        await readJson(req),
      );
      return sendJson(res, 200, await conversation.editNote(id, text));
    }
    if (route === "POST /api/coordinator/clear") {
      return sendJson(res, 200, await conversation.clearCoordinator());
    }
    if (route === "GET /api/folders") {
      const path = url.searchParams.get("path") ?? undefined;
      const files = url.searchParams.get("files") === "1";
      const hidden = url.searchParams.get("hidden") === "1";
      return sendJson(res, 200, await listFolders(path, files, hidden));
    }
    if (route === "GET /api/picker") {
      const info: PickerInfo = { available: options.picker !== undefined };
      return sendJson(res, 200, info);
    }
    if (route === "POST /api/picker") {
      const input = parse(OpenPicker, await readJson(req));
      if (options.picker === undefined)
        throw new HttpError(
          501,
          "This computer has no file picker Core can open.",
        );
      if (picking) throw new HttpError(409, "The file picker is already open.");
      picking = true;
      try {
        const paths = await options.picker.pick({
          kind: input.kind,
          title: input.kind === "folder" ? "Choose a folder" : "Add files",
          start: input.start,
        });
        const body: PickedPaths = { paths };
        return sendJson(res, 200, body);
      } catch (error) {
        log.warn("file picker failed", { error: String(error) });
        throw new HttpError(500, "The file picker could not be opened.");
      } finally {
        picking = false;
      }
    }
    if (route === "PUT /api/instructions") {
      const { instructions } = parse(SetInstructions, await readJson(req));
      await conversation.setInstructions(instructions);
      return sendJson(res, 200, { ok: true });
    }
    if (route === "GET /api/prompts") {
      return sendJson(res, 200, conversation.promptList());
    }
    const finalPrompt = /^GET \/api\/conversations\/(\d+)\/prompt$/.exec(route);
    if (finalPrompt !== null) {
      return sendJson(
        res,
        200,
        await conversation.finalPrompt(Number(finalPrompt[1])),
      );
    }
    if (route === "GET /api/paths") {
      const conversationId = url.searchParams.get("conversation");
      const project = url.searchParams.get("project");
      return sendJson(
        res,
        200,
        await conversation.projectPaths(
          {
            ...(conversationId === null
              ? {}
              : { conversation: Number(conversationId) }),
            ...(project === null ? {} : { project }),
          },
          url.searchParams.get("query") ?? "",
        ),
      );
    }
    if (route === "GET /api/files/media") {
      // A video, sound or picture in a project's folders, for a <video> or <img> in a studio's screen: sent in the
      // ranges the browser asks for, so a long video plays and seeks without being read whole.
      const conversationId = url.searchParams.get("conversation");
      const project = url.searchParams.get("project");
      const real = await conversation.projectFileRealPath(
        {
          ...(conversationId === null
            ? {}
            : { conversation: Number(conversationId) }),
          ...(project === null ? {} : { project }),
        },
        url.searchParams.get("path") ?? "",
      );
      const type = MEDIA_TYPES[extname(real).toLowerCase()];
      if (type === undefined)
        throw new HttpError(415, "Only video, sound and pictures are sent.");
      const size = (await stat(real)).size;
      const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? "");
      let start = 0;
      let end = size - 1;
      if (range !== null) {
        if (range[1] === "" && range[2] !== "")
          start = Math.max(0, size - Number(range[2]));
        else {
          start = Number(range[1] || 0);
          if (range[2] !== "") end = Math.min(end, Number(range[2]));
        }
        if (start > end || start >= size) {
          res.writeHead(416, { "content-range": `bytes */${size}` });
          return void res.end();
        }
      }
      res.writeHead(range === null ? 200 : 206, {
        "content-type": type,
        "content-length": end - start + 1,
        "accept-ranges": "bytes",
        "cache-control": "no-store",
        ...(range === null
          ? {}
          : { "content-range": `bytes ${start}-${end}/${size}` }),
      });
      if (req.method === "HEAD" || size === 0) return void res.end();
      const stream = createReadStream(real, { start, end });
      stream.on("error", () => res.destroy());
      stream.pipe(res);
      return;
    }
    if (route === "GET /api/files" || route === "GET /api/files/raw") {
      const conversationId = url.searchParams.get("conversation");
      const project = url.searchParams.get("project");
      const input = {
        ...(conversationId === null
          ? {}
          : { conversation: Number(conversationId) }),
        ...(project === null ? {} : { project }),
      };
      const path = url.searchParams.get("path") ?? "";
      if (route === "GET /api/files")
        return sendJson(res, 200, await conversation.projectFile(input, path));
      // An HTML file is shown in a frame of the viewer: its own page, with a policy that keeps it apart. Scripts run
      // only when asked for, and even then it has no origin, no network and no access to the app.
      const real = await conversation.projectFileRealPath(input, path);
      if (!/\.html?$/i.test(real))
        throw new HttpError(415, "Only an HTML file is sent as a page.");
      const scripts = url.searchParams.get("scripts") === "1";
      if ((await stat(real)).size > 5 * 1024 * 1024)
        throw new HttpError(413, "That page is too large to show.");
      const body = await readFile(real);
      res.writeHead(200, {
        "content-type": "text/html; charset=utf-8",
        "content-length": body.length,
        "cache-control": "no-store",
        "x-frame-options": "SAMEORIGIN",
        "content-security-policy": `${scripts ? "sandbox allow-scripts" : "sandbox"}; default-src 'none'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; media-src data: blob:; frame-ancestors 'self'${scripts ? "; script-src 'unsafe-inline'" : ""}`,
      });
      return void res.end(body);
    }
    if (route === "GET /api/schedules")
      return sendJson(res, 200, { schedules: options.scheduler.list() });
    if (route === "POST /api/schedules/preview") {
      const { when } = parse(
        z.object({ when: ScheduleWhen }),
        await readJson(req),
      );
      const nextAt = options.scheduler.preview(when);
      return sendJson(res, 200, nextAt === undefined ? {} : { nextAt });
    }
    if (route === "POST /api/schedules") {
      const input = parse(CreateSchedule, await readJson(req));
      return sendJson(res, 201, await options.scheduler.create(input));
    }
    const runNow = /^POST \/api\/schedules\/([\w-]+)\/run$/.exec(route);
    if (runNow !== null)
      return sendJson(
        res,
        200,
        await options.scheduler.runNow(runNow[1] ?? ""),
      );
    const scheduleRoute = /^(PATCH|DELETE) \/api\/schedules\/([\w-]+)$/.exec(
      route,
    );
    if (scheduleRoute !== null) {
      const id = scheduleRoute[2] ?? "";
      if (scheduleRoute[1] === "DELETE") {
        await options.scheduler.remove(id);
        return sendJson(res, 200, { ok: true });
      }
      const patch = parse(UpdateSchedule, await readJson(req));
      return sendJson(res, 200, await options.scheduler.update(id, patch));
    }
    if (route === "GET /api/delegation")
      return sendJson(res, 200, conversation.delegationState());
    if (route === "PUT /api/delegation") {
      const input = parse(SetDelegationOrder, await readJson(req));
      return sendJson(res, 200, await conversation.setDelegationOrder(input));
    }
    if (route === "GET /api/agent-defs") {
      const project = url.searchParams.get("project") ?? undefined;
      const open = url.searchParams.get("conversation");
      return sendJson(
        res,
        200,
        await conversation.agentCatalog(
          project,
          open === null ? undefined : Number(open),
        ),
      );
    }
    if (route === "PUT /api/agent-defs/switches") {
      const change = parse(SetAgents, await readJson(req));
      return sendJson(res, 200, await conversation.setDefaultAgents(change));
    }
    if (route === "PUT /api/agent-defs/roots") {
      const change = parse(SetAgentRoots, await readJson(req));
      return sendJson(res, 200, await conversation.setAgentRoots(change));
    }
    if (route === "POST /api/agent-defs/refresh") {
      conversation.refreshAgents();
      return sendJson(res, 200, await conversation.agentCatalog());
    }
    if (route === "PUT /api/agent-defs") {
      const input = parse(SaveAgentDef, await readJson(req));
      return sendJson(res, 200, await conversation.saveAgentDef(input));
    }
    if (route === "DELETE /api/agent-defs") {
      return sendJson(
        res,
        200,
        await conversation.deleteAgentDef(url.searchParams.get("name") ?? ""),
      );
    }
    if (route === "GET /api/skills") {
      const project = url.searchParams.get("project") ?? undefined;
      return sendJson(res, 200, await conversation.skillCatalog(project));
    }
    if (route === "PUT /api/skills") {
      const change = parse(SetSkills, await readJson(req));
      return sendJson(res, 200, await conversation.setDefaultSkills(change));
    }
    if (route === "POST /api/skills/refresh") {
      conversation.refreshSkills();
      return sendJson(res, 200, await conversation.skillCatalog());
    }
    if (route === "GET /api/workspace-folders")
      return sendJson(res, 200, await conversation.workspaceFolders());
    if (route === "PUT /api/workspace-folders") {
      const change = parse(SetWorkspaceFolders, await readJson(req));
      return sendJson(res, 200, await conversation.setWorkspaceFolders(change));
    }
    if (route === "PUT /api/skills/roots") {
      const change = parse(SetSkillRoots, await readJson(req));
      return sendJson(res, 200, await conversation.setSkillRoots(change));
    }
    if (route === "GET /api/skills/file") {
      const path = url.searchParams.get("path") ?? "";
      const file = url.searchParams.get("file");
      return sendJson(
        res,
        200,
        file === null
          ? await conversation.skillFile(path)
          : await conversation.skillFileContent(path, file),
      );
    }
    if (route === "POST /api/skills/open") {
      const input = parse(OpenSkillPath, await readJson(req));
      if (options.opener === undefined)
        throw new HttpError(
          501,
          "This computer has no file manager Core can open.",
        );
      const target = await conversation.skillPathToOpen(input.path, input.file);
      try {
        await options.opener.open(target);
      } catch (error) {
        log.warn("file manager failed", { error: String(error) });
        throw new HttpError(500, "The file manager could not be opened.");
      }
      return sendJson(res, 200, { opened: target });
    }
    const coordinatorOpen =
      /^POST \/api\/projects\/([0-9a-f-]{36})\/coordinator$/.exec(route);
    if (coordinatorOpen !== null) {
      const input = parse(OpenCoordinator, await readJson(req));
      return sendJson(
        res,
        200,
        await conversation.openProjectCoordinator(
          coordinatorOpen[1] ?? "",
          input,
        ),
      );
    }
    const coordinatorClear =
      /^POST \/api\/projects\/([0-9a-f-]{36})\/coordinator\/clear$/.exec(route);
    if (coordinatorClear !== null)
      return sendJson(
        res,
        200,
        await conversation.clearProjectCoordinator(coordinatorClear[1] ?? ""),
      );
    const projectSkills = /^PUT \/api\/projects\/([0-9a-f-]{36})\/skills$/.exec(
      route,
    );
    if (projectSkills !== null) {
      const change = parse(SetSkills, await readJson(req));
      return sendJson(
        res,
        200,
        await conversation.setProjectSkills(projectSkills[1] ?? "", change),
      );
    }
    const projectAgents = /^PUT \/api\/projects\/([0-9a-f-]{36})\/agents$/.exec(
      route,
    );
    if (projectAgents !== null) {
      const change = parse(SetAgents, await readJson(req));
      return sendJson(
        res,
        200,
        await conversation.setProjectAgents(projectAgents[1] ?? "", change),
      );
    }
    const conversationAgents = /^PUT \/api\/conversations\/(\d+)\/agents$/.exec(
      route,
    );
    if (conversationAgents !== null) {
      const id = Number(conversationAgents[1]);
      const change = parse(SetAgents, await readJson(req));
      await conversation.setConversationAgents(id, change);
      return sendJson(res, 200, await conversation.setup(id));
    }
    const conversationAgent =
      /^(GET|PUT) \/api\/conversations\/(\d+)\/agent$/.exec(route);
    if (conversationAgent !== null) {
      const id = Number(conversationAgent[2]);
      if (conversationAgent[1] === "GET")
        return sendJson(res, 200, {
          agent: (await conversation.activeAgent(id)) ?? null,
        });
      const input = parse(SetActiveAgent, await readJson(req));
      return sendJson(res, 200, {
        agent: (await conversation.setActiveAgent(id, input)) ?? null,
      });
    }
    const conversationSkills = /^PUT \/api\/conversations\/(\d+)\/skills$/.exec(
      route,
    );
    if (conversationSkills !== null) {
      const id = Number(conversationSkills[1]);
      const change = parse(SetSkills, await readJson(req));
      await conversation.setConversationSkills(id, change);
      return sendJson(res, 200, await conversation.setup(id));
    }
    if (route === "GET /api/tools/source") {
      const name = url.searchParams.get("name") ?? "";
      return sendJson(res, 200, await conversation.toolSource(name));
    }
    if (route === "GET /api/tools") {
      return sendJson(res, 200, conversation.toolCatalog());
    }
    if (route === "PUT /api/tools") {
      const change = parse(SetTools, await readJson(req));
      return sendJson(res, 200, await conversation.setDefaultTools(change));
    }
    const projectTools = /^PUT \/api\/projects\/([0-9a-f-]{36})\/tools$/.exec(
      route,
    );
    if (projectTools !== null) {
      const change = parse(SetTools, await readJson(req));
      return sendJson(
        res,
        200,
        await conversation.setProjectTools(projectTools[1] ?? "", change),
      );
    }
    if (route === "POST /api/projects") {
      const input = parse(CreateProject, await readJson(req));
      return sendJson(res, 201, await conversation.createProject(input));
    }
    if (route === "GET /api/git/activity") {
      const count = Math.min(
        90,
        Math.max(1, Number(url.searchParams.get("days") ?? 14) || 14),
      );
      const folders = conversation
        .workspace()
        .projects.flatMap((item) => item.folders);
      return sendJson(res, 200, await gitActivity(folders, count));
    }
    const projectGithub = /^GET \/api\/projects\/([0-9a-f-]{36})\/github$/.exec(
      route,
    );
    if (projectGithub !== null) {
      const workspace = conversation.workspace();
      const found = workspace.projects.find(
        (item) => item.id === projectGithub[1],
      );
      if (found === undefined) return sendError(res, 404, "No such project.");
      const folder = found.folders[0];
      if (folder === undefined) return sendJson(res, 200, { items: [] });
      // A pull request from a worker's branch links back to that worker's conversation.
      const branches = new Map<string, number>();
      for (const item of workspace.conversations)
        if (item.checkout !== undefined)
          branches.set(item.checkout.branch, item.id);
      return sendJson(res, 200, await projectGitHub(folder, branches));
    }
    if (route === "GET /api/github/pulls" || route === "GET /api/github/issues")
      return sendJson(
        res,
        200,
        await githubItems(route.endsWith("pulls") ? "pulls" : "issues"),
      );
    const branches =
      /^(GET|POST) \/api\/projects\/([0-9a-f-]{36})\/branches(\/switch)?$/.exec(
        route,
      );
    if (branches !== null) {
      const [, method, id, change] = branches;
      const found = conversation
        .workspace()
        .projects.find((item) => item.id === id);
      if (found === undefined) return sendError(res, 404, "No such project.");
      if (method === "GET" && change === undefined) {
        const list = await projectBranches(found.folders);
        if (list === undefined)
          return sendError(res, 404, "This project's folder is not in git.");
        return sendJson(res, 200, list);
      }
      if (method === "POST" && change !== undefined) {
        const input = parse(SwitchBranch, await readJson(req));
        const problem = await switchBranch(found.folders, input.name);
        if (problem !== undefined) return sendError(res, 409, problem);
        return sendJson(res, 200, await projectBranches(found.folders));
      }
    }
    const repositories =
      /^GET \/api\/projects\/([0-9a-f-]{36})\/repositories$/.exec(route);
    if (repositories !== null) {
      const found = conversation
        .workspace()
        .projects.find((item) => item.id === repositories[1]);
      if (found === undefined) return sendError(res, 404, "No such project.");
      const summaries = await Promise.all(
        found.folders.map((folder) => repositorySummary(folder)),
      );
      return sendJson(res, 200, {
        repositories: summaries.filter((item) => item !== undefined),
      } satisfies ProjectRepositories);
    }
    const project = /^(PATCH|DELETE) \/api\/projects\/([0-9a-f-]{36})$/.exec(
      route,
    );
    if (project !== null) {
      const [, method, id = ""] = project;
      if (method === "DELETE") {
        await conversation.deleteProject(id);
        await options.secrets?.removeProject(id);
        return sendJson(res, 200, { ok: true });
      }
      const patch = parse(UpdateProject, await readJson(req));
      return sendJson(res, 200, await conversation.updateProject(id, patch));
    }
    const newSection = /^POST \/api\/projects\/([0-9a-f-]{36})\/sections$/.exec(
      route,
    );
    if (newSection !== null) {
      const input = parse(CreateSection, await readJson(req));
      return sendJson(
        res,
        201,
        await conversation.createSection(newSection[1] ?? "", input),
      );
    }
    const section = /^(PATCH|DELETE) \/api\/sections\/([0-9a-f-]{36})$/.exec(
      route,
    );
    if (section !== null) {
      const [, method, id = ""] = section;
      if (method === "DELETE") {
        await conversation.deleteSection(id);
        return sendJson(res, 200, { ok: true });
      }
      const patch = parse(UpdateSection, await readJson(req));
      return sendJson(res, 200, await conversation.updateSection(id, patch));
    }
    if (route === "POST /api/conversations") {
      // Its first message may carry images.
      const input = parse(
        CreateConversation,
        await readJson(req, MAX_MESSAGE_BYTES),
      );
      return sendJson(
        res,
        201,
        await conversation.createConversation(input, OWNER_MESSAGE),
      );
    }
    const image =
      /^GET \/api\/conversations\/(\d+)\/messages\/(\d+)\/images\/(\d+)$/.exec(
        route,
      );
    if (image !== null) {
      const found = await conversation.image(
        Number(image[1]),
        Number(image[2]),
        Number(image[3]),
      );
      if (found === undefined) return sendError(res, 404, "No such image.");
      res.writeHead(200, {
        "content-type": found.mimeType,
        "content-length": found.bytes.length,
        "cache-control": "private, max-age=31536000, immutable",
      });
      res.end(found.bytes);
      return;
    }
    if (
      route.endsWith(" /api/terminals") ||
      /^\S+ \/api\/terminals\//.test(route)
    )
      return terminal(req, res, route, session);
    if (route === "GET /api/secrets" || route.includes(" /api/secrets/")) {
      const secrets = options.secrets;
      if (secrets === undefined)
        return sendError(res, 404, "Secrets are not available here.");
      // `?project=` names a project's own secrets; without it, the machine's.
      const scope = url.searchParams.get("project") ?? undefined;
      if (
        scope !== undefined &&
        !(await conversation.workspace()).projects.some(
          (item) => item.id === scope,
        )
      )
        return sendError(res, 404, "No such project.");
      if (route === "GET /api/secrets")
        return sendJson(res, 200, { secrets: secrets.list(scope) });
      const match = /^(PUT|PATCH|DELETE) \/api\/secrets\/([A-Za-z0-9_]+)$/.exec(
        route,
      );
      const [, method, name] = match ?? [];
      if (name === undefined) return sendError(res, 404, "Not found.");
      if (method === "PUT") {
        const { value } = parse(SetSecret, await readJson(req));
        return sendJson(res, 200, await secrets.set(name, value, scope));
      }
      if (method === "PATCH") {
        const { name: to } = parse(RenameSecret, await readJson(req));
        return sendJson(res, 200, await secrets.rename(name, to, scope));
      }
      await secrets.remove(name, scope);
      return sendJson(res, 200, { ok: true });
    }
    if (
      route === "GET /api/studios" ||
      route.startsWith(`${req.method} /api/studio`)
    )
      return studioRoute(req, res, url, route);
    if (route === "POST /api/inbox/read") {
      const { ids } = parse(MarkInboxRead, await readJson(req));
      await conversation.markInboxRead(ids);
      return sendJson(res, 200, { ok: true });
    }
    const proposal = /^POST \/api\/proposals\/([A-Za-z0-9-]+)$/.exec(route);
    if (proposal !== null) {
      const { decision } = parse(DecideProposal, await readJson(req));
      return sendJson(
        res,
        200,
        await conversation.decideProposal(proposal[1] as string, decision),
      );
    }
    const work = /^PATCH \/api\/work\/([A-Za-z0-9-]+)$/.exec(route);
    if (work !== null) {
      const patch = parse(UpdateWork, await readJson(req));
      return sendJson(
        res,
        200,
        await conversation.updateWork(work[1] as string, patch),
      );
    }
    if (route === "DELETE /api/reports") {
      conversation.clearReports();
      return sendJson(res, 200, { ok: true });
    }
    const stopTask = /^POST \/api\/tasks\/(\d+)\/stop$/.exec(route);
    if (stopTask !== null) {
      await conversation.stopTask(Number(stopTask[1]));
      return sendJson(res, 200, { ok: true });
    }
    // The machine's load for the status bar: CPU from the one-minute load average, memory in use.
    if (route === "GET /api/about")
      return sendJson(res, 200, {
        ...(await aboutInfo()),
        ...(options.folders === undefined ? {} : await options.folders()),
      });
    // Updates: the last check (the status bar's), a check now, and Update now, which runs apart from Core.
    if (route === "GET /api/about/updates")
      return sendJson(res, 200, await options.updates.state());
    if (route === "POST /api/about/updates")
      return sendJson(res, 200, await options.updates.check());
    if (route === "POST /api/about/update")
      return sendJson(
        res,
        202,
        await options.updates.run(options.machineHome, options.logs),
      );
    if (route === "GET /api/licences")
      return sendJson(res, 200, { licences: await listLicences() });
    if (route === "GET /api/open-in")
      return sendJson(res, 200, await findOpenInApps());
    if (route === "POST /api/open-in") {
      const { kind, folder } = parse(OpenIn, await readJson(req));
      // Only a folder the workspace knows: a project's, the coordinator's, or a conversation's own or checkout.
      const workspace = await conversation.workspace();
      const known = new Set<string>([
        ...workspace.projects.flatMap((item) => item.folders),
        ...(await conversation.workspaceFolders()).folders.map(
          (item) => item.path,
        ),
        ...workspace.conversations.flatMap((item) => [
          ...(item.folder === undefined ? [] : [item.folder]),
          ...(item.checkout === undefined ? [] : [item.checkout.path]),
        ]),
        // The coordinator's own folder and each project's in the Workstation folder (notes.md, lead.md).
        ...conversation.ownFolders(),
      ]);
      if (!known.has(folder))
        return sendError(
          res,
          400,
          "Open a project's or a conversation's folder.",
        );
      const app = await openIn(
        kind,
        folder,
        String(preferences.value("openIn.editor") ?? ""),
        String(preferences.value("openIn.terminal") ?? ""),
      );
      return sendJson(res, 200, app);
    }
    if (route === "GET /api/tools/rtk") {
      const status = await (url.searchParams.get("refresh") === "1"
        ? options.rtk?.refresh()
        : options.rtk?.status());
      return sendJson(res, 200, status ?? { found: false });
    }
    if (route === "GET /api/machine/commands") {
      return sendJson(res, 200, { commands: await findCommands() });
    }
    if (route === "GET /api/machine") {
      // The disk that holds the home folder, where projects and Workstation's own data usually live.
      const disk = await statfs(homedir()).catch(() => undefined);
      return sendJson(res, 200, {
        hostname: hostname(),
        cores: cpus().length,
        ...(disk === undefined
          ? {}
          : {
              diskUsed: (disk.blocks - disk.bfree) * disk.bsize,
              diskTotal: disk.blocks * disk.bsize,
            }),
        cpu: Math.min(
          100,
          Math.round(((loadavg()[0] ?? 0) / Math.max(1, cpus().length)) * 100),
        ),
        memoryUsed: totalmem() - freemem(),
        memoryTotal: totalmem(),
      });
    }
    if (route === "GET /api/usage/breakdown")
      return sendJson(res, 200, await conversation.usageBreakdown());
    if (route === "GET /api/usage/subscriptions")
      return sendJson(res, 200, {
        subscriptions: await options.subscriptions.list(
          (await providers.state()).providers
            .filter((provider) => provider.connected === "oauth")
            .map((provider) => provider.id),
        ),
      });
    if (route === "GET /api/usage/days") {
      const count = Math.min(
        366,
        Math.max(1, Number(url.searchParams.get("count") ?? 14) || 14),
      );
      return sendJson(res, 200, {
        days: (await options.usageDays?.list(count)) ?? [],
      });
    }
    if (route === "GET /api/usage") {
      return sendJson(res, 200, await conversation.usage());
    }
    // The routing model: the decision models of signed-in providers, and the decisions kept (conversation/routing.ts).
    if (route === "GET /api/routing") {
      const models = await providers.models
        .getAvailableOfType("classifier")
        .catch(() => []);
      return sendJson(res, 200, {
        models: models.map((model) => ({
          provider: model.provider,
          id: model.id,
          name: model.name,
          free: model.cost.input === 0 && model.cost.output === 0,
        })),
        decisions: (await conversation.routingDecisions()).slice(-500),
      });
    }
    // Delegated runs: the coding agents found on the machine, and a conversation's runs (delegate/tool.ts).
    const delegates = /^GET \/api\/conversations\/(\d+)\/delegates$/.exec(
      route,
    );
    if (delegates !== null)
      return sendJson(res, 200, {
        agents: await detectAgents(),
        runs: runsOf(Number(delegates[1])),
        terminal: canOpenTerminal(),
      });
    const delegateCall = /^GET \/api\/delegates\/calls\/([^/]+)$/.exec(route);
    if (delegateCall !== null)
      return sendJson(res, 200, {
        run: runByCall(decodeURIComponent(delegateCall[1] ?? "")),
        terminal: canOpenTerminal(),
      });
    // Opens a run's session in a terminal window. Core runs only the command it built for that run.
    const delegateTerminal = /^POST \/api\/delegates\/([\w-]+)\/terminal$/.exec(
      route,
    );
    if (delegateTerminal !== null) {
      const id = delegateTerminal[1] ?? "";
      const run = runById(id);
      const launch = launchOf(id);
      if (run === undefined || launch === undefined)
        return sendError(res, 404, "No such run, or it has no session yet.");
      if (run.status === "running")
        return sendError(
          res,
          409,
          "It is still running: an agent's session opens in a terminal once its run has ended.",
        );
      if (!canOpenTerminal())
        return sendError(res, 409, "Core cannot open a terminal here.");
      openTerminal(launch);
      return sendJson(res, 200, { ok: true });
    }
    // Subagents: the children a conversation's calls own, and their transcripts, read-only.
    const agents = /^GET \/api\/conversations\/(\d+)\/agents$/.exec(route);
    if (agents !== null)
      return sendJson(res, 200, await conversation.agents(Number(agents[1])));
    const agentPage = /^GET \/api\/agents\/(\d+)\/messages$/.exec(route);
    if (agentPage !== null) {
      const query = parse(PageQuery, Object.fromEntries(url.searchParams));
      return sendJson(
        res,
        200,
        await conversation.agentPage(
          Number(agentPage[1]),
          query.before,
          query.limit,
        ),
      );
    }
    // One question set aside for later, or reopened: nothing reaches the work waiting on it.
    const saveAsk =
      /^POST \/api\/conversations\/(\d+)\/asks\/([^/]+)\/save$/.exec(route);
    if (saveAsk !== null) {
      const { saved } = parse(SaveQuestion, await readJson(req));
      await conversation.saveQuestion(
        Number(saveAsk[1]),
        decodeURIComponent(saveAsk[2] ?? ""),
        saved,
      );
      return sendJson(res, 200, { ok: true });
    }
    // Durable's other controls on one conversation (docs/discovery/durable-coverage.md).
    const control =
      /^(POST|PUT|DELETE) \/api\/conversations\/(\d+)\/(continue|compact|reset|fork|run|answer|queued\/\d+)$/.exec(
        route,
      );
    if (control !== null) {
      const [, method, raw = "", action = ""] = control;
      const id = Number(raw);
      if (method === "POST" && action === "continue") {
        await conversation.continue(id);
        return sendJson(res, 200, { ok: true });
      }
      if (method === "POST" && action === "compact") {
        const compacted = await conversation.compact(
          id,
          parse(CompactRequest, await readJson(req)),
        );
        return sendJson(res, 200, { compacted });
      }
      if (method === "POST" && action === "reset") {
        await conversation.reset(id, parse(ResetRequest, await readJson(req)));
        return sendJson(res, 200, { ok: true });
      }
      if (method === "POST" && action === "answer") {
        await conversation.answer(id, parse(AnswerAsk, await readJson(req)));
        return sendJson(res, 200, { ok: true });
      }
      if (method === "PUT" && action === "run") {
        const overrides = parse(RunOverrides, await readJson(req));
        return sendJson(res, 200, await conversation.setRun(id, overrides));
      }
      if (method === "POST" && action === "fork") {
        const input = parse(ForkConversation, await readJson(req));
        return sendJson(res, 201, await conversation.fork(id, input));
      }
      if (method === "DELETE" && action.startsWith("queued/")) {
        const withdrawn = await conversation.withdraw(
          id,
          Number(action.slice("queued/".length)),
        );
        return withdrawn
          ? sendJson(res, 200, { ok: true })
          : sendError(res, 409, "That message was already sent to the agent.");
      }
    }
    const one =
      /^(GET|POST|PUT|PATCH|DELETE) \/api\/conversations\/(\d+)(\/messages|\/messages\/\d+|\/stop|\/model|\/thinking|\/tools|\/setup)?$/.exec(
        route,
      );
    if (one !== null) {
      const [, method, raw = "", action = ""] = one;
      const id = Number(raw);
      if (method === "PATCH" && action === "") {
        const patch = parse(UpdateConversation, await readJson(req));
        return sendJson(
          res,
          200,
          await conversation.updateConversation(id, patch),
        );
      }
      if (method === "PUT" && action === "/model") {
        const model = parse(ModelRef, await readJson(req));
        await providers.checkModel(model);
        return sendJson(
          res,
          200,
          await conversation.setConversationModel(id, model),
        );
      }
      if (method === "PUT" && action === "/thinking") {
        const { level } = parse(ThinkingChoice, await readJson(req));
        return sendJson(
          res,
          200,
          await conversation.setConversationThinking(id, level),
        );
      }
      if (method === "PUT" && action === "/tools") {
        const change = parse(SetTools, await readJson(req));
        await conversation.setConversationTools(id, change);
        return sendJson(res, 200, await conversation.setup(id));
      }
      if (method === "GET" && action === "/setup") {
        return sendJson(res, 200, await conversation.setup(id));
      }
      if (method === "DELETE" && action === "") {
        await conversation.deleteConversation(
          id,
          url.searchParams.get("files") === "1",
        );
        return sendJson(res, 200, { ok: true });
      }
      if (method === "GET" && action === "/messages") {
        const query = parse(PageQuery, Object.fromEntries(url.searchParams));
        return sendJson(
          res,
          200,
          await conversation.page(id, query.before, query.limit),
        );
      }
      if (method === "POST" && action === "/messages") {
        // Messages may carry images.
        const message = parse(
          SendMessage,
          await readJson(req, MAX_MESSAGE_BYTES),
        );
        // Only the owner signs in, so what comes in over HTTP is theirs; no client can name another sender.
        return sendJson(
          res,
          200,
          await conversation.send(id, message, OWNER_MESSAGE),
        );
      }
      if (method === "POST" && action === "/stop") {
        await conversation.stop(id);
        log.info(`stopped the answer in conversation ${id}`);
        return sendJson(res, 200, { ok: true });
      }
      if (method === "GET" && action.startsWith("/messages/")) {
        const item = await conversation.item(
          id,
          Number(action.slice("/messages/".length)),
        );
        return item === undefined
          ? sendError(res, 404, "No such message.")
          : sendJson(res, 200, item);
      }
    }
    if (route === "GET /api/preferences") {
      return sendJson(res, 200, preferences.get());
    }
    if (route === "PATCH /api/preferences") {
      const patch = parse(PreferencesPatch, await readJson(req));
      return sendJson(res, 200, await preferences.patch(patch));
    }
    if (route === "GET /api/providers") {
      return sendJson(res, 200, await providers.state());
    }
    if (route === "PUT /api/model-options") {
      await providers.chooseOptions(parse(ModelOptions, await readJson(req)));
      return sendJson(res, 200, await providers.state());
    }
    if (route === "PUT /api/thinking") {
      const { level } = parse(ThinkingChoice, await readJson(req));
      await providers.chooseThinking(level);
      return sendJson(res, 200, await providers.state());
    }
    if (route === "PUT /api/model") {
      await providers.chooseModel(parse(ModelRef, await readJson(req)));
      return sendJson(res, 200, await providers.state());
    }
    const provider =
      /^(GET|POST|DELETE) \/api\/providers\/([a-z0-9-]+)\/(models|login|credential)$/.exec(
        route,
      );
    if (provider !== null) {
      const [, method, id = "", action] = provider;
      if (method === "GET" && action === "models") {
        return sendJson(res, 200, { models: providers.modelsOf(id) });
      }
      if (method === "POST" && action === "login") {
        const start = parse(StartLogin, await readJson(req));
        return sendJson(res, 200, await providers.startLogin(id, start.method));
      }
      if (method === "DELETE" && action === "credential") {
        await providers.disconnect(id);
        // The provider's models leave the model picker with it.
        await prunePicker(preferences, providers);
        return sendJson(res, 200, await providers.state());
      }
    }
    const login =
      /^(POST|DELETE) \/api\/logins\/([0-9a-f-]{36})(\/answer|\/cancel)?$/.exec(
        route,
      );
    if (login !== null) {
      const [, method, id = "", action] = login;
      if (method === "POST" && action === "/answer") {
        const answer = parse(LoginAnswer, await readJson(req));
        providers.answer(id, answer.promptId, answer.value);
        return sendJson(res, 200, { ok: true });
      }
      if (method === "POST" && action === "/cancel") {
        providers.cancel(id);
        return sendJson(res, 200, { ok: true });
      }
      if (method === "DELETE" && action === undefined) {
        providers.dismiss(id);
        return sendJson(res, 200, { ok: true });
      }
    }
    sendError(res, 404, "No such endpoint.");
  }

  async function staticFile(
    req: IncomingMessage,
    res: ServerResponse,
    url: URL,
  ): Promise<void> {
    const dist = options.webDist;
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
    const body = await readFile(path).catch(() => undefined);
    if (body === undefined) {
      res.writeHead(503, { "content-type": "text/plain; charset=utf-8" });
      res.end("The web app is not built. Run `mise run build`.\n");
      return;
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
      "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; frame-ancestors 'none'",
    );
    try {
      if (!hostAllowed(req.headers.host))
        return sendError(
          res,
          421,
          "Core answers only on its loopback address.",
        );
      const origin = req.headers.origin;
      if (
        req.method !== "GET" &&
        req.method !== "HEAD" &&
        origin !== undefined &&
        !options.origins().includes(origin)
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
      if (error instanceof PreferencesError && error.current !== undefined) {
        return sendJson(res, error.status, {
          error: error.message,
          current: error.current,
        });
      }
      if (
        error instanceof HttpError ||
        error instanceof WorkspaceError ||
        error instanceof ProviderError ||
        error instanceof PreferencesError ||
        error instanceof ScheduleError ||
        error instanceof TerminalError ||
        error instanceof SecretError ||
        error instanceof OpenInError ||
        error instanceof StudioError
      )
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
      else res.destroy();
    }
  };
}
