// Core's API, one entry per route: its method and path, and what it answers. A handler's value is sent as JSON, nothing
// as `{ ok: true }`, and `SENT` says it wrote the answer itself. In a path, `:n` is a number and any other name is text.
import { createReadStream } from "node:fs";
import { readFile, stat, statfs } from "node:fs/promises";
import type { IncomingMessage, ServerResponse } from "node:http";
import { cpus, freemem, homedir, hostname, loadavg, totalmem } from "node:os";
import { extname } from "node:path";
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
  ExtraModelKind,
  ForkConversation,
  LoginAnswer,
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
  SetInstructions,
  SetSecret,
  SetSkillRoots,
  SetSkills,
  SetStudio,
  SetStudioFolders,
  SetTools,
  SetWorkspaceFolders,
  StartLogin,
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
import type { SessionInfo } from "../auth/auth.ts";
import { listFolders } from "../conversation/workspace.ts";
import { RequestError } from "../errors.ts";
import { gitActivity, githubItems, projectGitHub } from "../files/git-home.ts";
import { repositorySummary } from "../files/git-summary.ts";
import { aboutInfo, listLicences } from "../machine/about.ts";
import { findCommands } from "../machine/commands.ts";
import { findOpenInApps, openIn } from "../machine/open-in.ts";
import { prunePicker } from "../providers/picker.ts";
import type { HttpOptions } from "./handler.ts";
import { parse, readJson, type Streams } from "./wire.ts";

/** Messages may carry images. */
const MAX_MESSAGE_BYTES = 64 * 1024 * 1024;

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

/** The handler wrote the response itself. */
export const SENT = Symbol("sent");

/** One request, as a handler sees it. */
export class Call {
  readonly req: IncomingMessage;
  readonly res: ServerResponse;
  readonly url: URL;
  readonly session: SessionInfo;
  constructor(
    req: IncomingMessage,
    res: ServerResponse,
    url: URL,
    session: SessionInfo,
  ) {
    this.req = req;
    this.res = res;
    this.url = url;
    this.session = session;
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

type Value<Name> = Name extends "n" ? number : string;
/** What a path's `:names` hand the handler, in order. */
type Values<Path> = Path extends `${string}:${infer Name}/${infer Rest}`
  ? [Value<Name>, ...Values<`/${Rest}`>]
  : Path extends `${string}:${infer Name}`
    ? [Value<Name>]
    : [];

type Route = {
  method: string;
  path: RegExp;
  numbers: boolean[];
  status: number;
  handle: (call: Call, ...values: never[]) => unknown;
};

const created = 201;

export function apiRoutes(
  options: HttpOptions,
  streams: Streams,
  clearCookie: () => string,
) {
  const { auth, conversation, providers, preferences, log } = options;
  const { scheduler, updates } = options;
  const routes: Route[] = [];
  const on = <Path extends string>(
    method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE",
    path: Path,
    handle: (call: Call, ...values: Values<Path>) => unknown,
    status = 200,
  ): void => {
    const names = path.match(/:\w+/g) ?? [];
    routes.push({
      method,
      path: new RegExp(
        `^${path.replace(/:\w+/g, (name) => (name === ":n" ? "(\\d+)" : "([^/]+)"))}$`,
      ),
      numbers: names.map((name) => name === ":n"),
      status,
      handle: handle as Route["handle"],
    });
  };

  const have = <T>(value: T | undefined, what: string): T => {
    if (value === undefined)
      throw new RequestError(404, `${what} are not available here.`);
    return value;
  };
  const projectOf = (id: string) => {
    const found = conversation
      .workspace()
      .projects.find((item) => item.id === id);
    if (found === undefined) throw new RequestError(404, "No such project.");
    return found;
  };

  // Sessions and the event stream.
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
    return SENT;
  });

  // The workspace, the coordinator and its notes.
  on("GET", "/api/workspace", () => conversation.workspace());
  on("PATCH", "/api/personalization", async (c) =>
    conversation.instructions.updatePersonalization(
      await c.body(UpdatePersonalization),
    ),
  );
  on("PATCH", "/api/coordinator", async (c) =>
    conversation.coordinatorFiles.updateCoordinator(
      await c.body(UpdateCoordinator),
    ),
  );
  on("POST", "/api/coordinator/clear", () =>
    conversation.coordinators.clearCoordinator(),
  );
  on("POST", "/api/prompt-preview", async (c) =>
    conversation.prompt.promptPreview(await c.body(PromptPreviewRequest)),
  );
  on("GET", "/api/prompts", () => conversation.instructions.promptList());
  on("PUT", "/api/instructions", async (c) => {
    await conversation.instructions.setInstructions(
      (await c.body(SetInstructions)).instructions,
    );
  });
  on("POST", "/api/notes", async (c) => {
    const { scope, text } = await c.body(SaveNote);
    return conversation.notes.remember(scope, text);
  });
  on("PATCH", "/api/notes/:id", async (c, id) =>
    conversation.notes.editNote(
      id,
      (await c.body(SaveNote.pick({ text: true }))).text,
    ),
  );
  on("DELETE", "/api/notes/:id", (_, id) => conversation.notes.forget(id));
  on("POST", "/api/inbox/read", async (c) => {
    await conversation.inbox.markInboxRead(await c.body(MarkInboxRead));
  });
  on("POST", "/api/proposals/:id", async (c, id) =>
    conversation.review.decideProposal(
      id,
      (await c.body(DecideProposal)).decision,
    ),
  );
  on("PATCH", "/api/work/:id", async (c, id) =>
    conversation.work.updateWork(id, await c.body(UpdateWork)),
  );
  on("DELETE", "/api/reports", () => conversation.clearReports());
  on("POST", "/api/tasks/:n/stop", async (_, id) => {
    await conversation.runs.stopTask(id);
  });

  // Folders and files.
  on("GET", "/api/folders", (c) =>
    listFolders(c.query("path"), c.flag("files"), c.flag("hidden")),
  );
  on("GET", "/api/workspace-folders", () =>
    conversation.folders.workspaceFolders(),
  );
  on("PUT", "/api/workspace-folders", async (c) =>
    conversation.folders.setWorkspaceFolders(await c.body(SetWorkspaceFolders)),
  );
  on(
    "GET",
    "/api/picker",
    () => ({ available: options.picker !== undefined }) satisfies PickerInfo,
  );
  /** One system file picker at a time. */
  let picking = false;
  on("POST", "/api/picker", async (c) => {
    const input = await c.body(OpenPicker);
    if (options.picker === undefined)
      throw new RequestError(
        501,
        "This computer has no file picker Core can open.",
      );
    if (picking)
      throw new RequestError(409, "The file picker is already open.");
    picking = true;
    try {
      const paths = await options.picker.pick({
        kind: input.kind,
        title: input.kind === "folder" ? "Choose a folder" : "Add files",
        start: input.start,
      });
      return { paths } satisfies PickedPaths;
    } catch (error) {
      log.warn("file picker failed", { error: String(error) });
      throw new RequestError(500, "The file picker could not be opened.");
    } finally {
      picking = false;
    }
  });
  on("GET", "/api/paths", (c) =>
    conversation.folders.projectPaths(c.place(), c.query("query") ?? ""),
  );
  on("GET", "/api/files", (c) =>
    conversation.folders.projectFile(c.place(), c.query("path") ?? ""),
  );
  // An HTML file is shown in a frame of the viewer: its own page, with a policy that keeps it apart. Scripts run only
  // when asked for, and even then it has no origin, no network and no access to the app.
  on("GET", "/api/files/raw", async (c) => {
    const real = await conversation.folders.projectFileRealPath(
      c.place(),
      c.query("path") ?? "",
    );
    if (!/\.html?$/i.test(real))
      throw new RequestError(415, "Only an HTML file is sent as a page.");
    if ((await stat(real)).size > 5 * 1024 * 1024)
      throw new RequestError(413, "That page is too large to show.");
    const scripts = c.flag("scripts");
    return c.send("text/html; charset=utf-8", await readFile(real), {
      "x-frame-options": "SAMEORIGIN",
      "content-security-policy": `${scripts ? "sandbox allow-scripts" : "sandbox"}; default-src 'none'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; media-src data: blob:; frame-ancestors 'self'${scripts ? "; script-src 'unsafe-inline'" : ""}`,
    });
  });
  // A video, sound or picture in a project's folders, for a <video> or <img> in a studio's screen: sent in the ranges
  // the browser asks for, so a long video plays and seeks without being read whole.
  on("GET", "/api/files/media", async (c) => {
    const { req, res } = c;
    const real = await conversation.folders.projectFileRealPath(
      c.place(),
      c.query("path") ?? "",
    );
    const type = MEDIA_TYPES[extname(real).toLowerCase()];
    if (type === undefined)
      throw new RequestError(415, "Only video, sound and pictures are sent.");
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
        res.end();
        return SENT;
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
    if (size === 0) {
      res.end();
      return SENT;
    }
    const stream = createReadStream(real, { start, end });
    stream.on("error", () => res.destroy());
    stream.pipe(res);
    return SENT;
  });

  // Schedules.
  on("GET", "/api/schedules", () => ({ schedules: scheduler.list() }));
  on("POST", "/api/schedules/preview", async (c) => {
    const { when } = await c.body(z.object({ when: ScheduleWhen }));
    const nextAt = scheduler.preview(when);
    return nextAt === undefined ? {} : { nextAt };
  });
  on(
    "POST",
    "/api/schedules",
    async (c) => scheduler.create(await c.body(CreateSchedule)),
    created,
  );
  on("POST", "/api/schedules/:id/run", (_, id) => scheduler.runNow(id));
  on("PATCH", "/api/schedules/:id", async (c, id) =>
    scheduler.update(id, await c.body(UpdateSchedule)),
  );
  on("DELETE", "/api/schedules/:id", async (_, id) => {
    await scheduler.remove(id);
  });

  // Agents, skills and tools: the machine's own choice.
  on("GET", "/api/agent-defs", (c) => {
    const { conversation: open, project } = c.place();
    return conversation.agents.agentCatalog(project, open);
  });
  on("PUT", "/api/agent-defs", async (c) =>
    conversation.agents.saveAgentDef(await c.body(SaveAgentDef)),
  );
  on("DELETE", "/api/agent-defs", (c) =>
    conversation.agents.deleteAgentDef(c.query("name") ?? ""),
  );
  on("PUT", "/api/agent-defs/switches", async (c) =>
    conversation.agents.setDefaultAgents(await c.body(SetAgents)),
  );
  on("PUT", "/api/agent-defs/roots", async (c) =>
    conversation.agents.setAgentRoots(await c.body(SetAgentRoots)),
  );
  on("POST", "/api/agent-defs/refresh", () => {
    conversation.agents.refreshAgents();
    return conversation.agents.agentCatalog();
  });
  on("GET", "/api/skills", (c) =>
    conversation.skills.skillCatalog(c.query("project")),
  );
  on("PUT", "/api/skills", async (c) =>
    conversation.skills.setDefaultSkills(await c.body(SetSkills)),
  );
  on("PUT", "/api/skills/roots", async (c) =>
    conversation.skills.setSkillRoots(await c.body(SetSkillRoots)),
  );
  on("POST", "/api/skills/refresh", () => {
    conversation.skills.refreshSkills();
    return conversation.skills.skillCatalog();
  });
  on("GET", "/api/skills/file", (c) => {
    const path = c.query("path") ?? "";
    const file = c.query("file");
    return file === undefined
      ? conversation.skills.skillFile(path)
      : conversation.skills.skillFileContent(path, file);
  });
  on("POST", "/api/skills/open", async (c) => {
    const input = await c.body(OpenSkillPath);
    if (options.opener === undefined)
      throw new RequestError(
        501,
        "This computer has no file manager Core can open.",
      );
    const opened = await conversation.skills.skillPathToOpen(
      input.path,
      input.file,
    );
    try {
      await options.opener.open(opened);
    } catch (error) {
      log.warn("file manager failed", { error: String(error) });
      throw new RequestError(500, "The file manager could not be opened.");
    }
    return { opened };
  });
  on("GET", "/api/tools", () => conversation.tools.toolCatalog());
  on("PUT", "/api/tools", async (c) =>
    conversation.tools.setDefaultTools(await c.body(SetTools)),
  );
  on("GET", "/api/tools/source", (c) =>
    conversation.tools.toolSource(c.query("name") ?? ""),
  );
  on(
    "GET",
    "/api/tools/rtk",
    async (c) =>
      (await (c.flag("refresh")
        ? options.rtk?.refresh()
        : options.rtk?.status())) ?? { found: false },
  );

  // Projects and sections.
  on(
    "POST",
    "/api/projects",
    async (c) =>
      conversation.projects.createProject(await c.body(CreateProject)),
    created,
  );
  on("PATCH", "/api/projects/:id", async (c, id) =>
    conversation.projects.updateProject(id, await c.body(UpdateProject)),
  );
  on("DELETE", "/api/projects/:id", async (_, id) => {
    await conversation.projects.deleteProject(id);
    await options.secrets?.removeProject(id);
  });
  on("POST", "/api/projects/:id/coordinator", async (c, id) =>
    conversation.coordinators.openProjectCoordinator(
      id,
      await c.body(OpenCoordinator),
    ),
  );
  on("POST", "/api/projects/:id/coordinator/clear", (_, id) =>
    conversation.coordinators.clearProjectCoordinator(id),
  );
  on("PUT", "/api/projects/:id/skills", async (c, id) =>
    conversation.skills.setProjectSkills(id, await c.body(SetSkills)),
  );
  on("PUT", "/api/projects/:id/agents", async (c, id) =>
    conversation.agents.setProjectAgents(id, await c.body(SetAgents)),
  );
  on("PUT", "/api/projects/:id/tools", async (c, id) =>
    conversation.tools.setProjectTools(id, await c.body(SetTools)),
  );
  on(
    "POST",
    "/api/projects/:id/sections",
    async (c, id) =>
      conversation.projects.createSection(id, await c.body(CreateSection)),
    created,
  );
  on("PATCH", "/api/sections/:id", async (c, id) =>
    conversation.projects.updateSection(id, await c.body(UpdateSection)),
  );
  on("DELETE", "/api/sections/:id", async (_, id) => {
    await conversation.projects.deleteSection(id);
  });
  on("GET", "/api/projects/:id/repositories", async (_, id) => {
    const found = await Promise.all(
      projectOf(id).folders.map((folder) => repositorySummary(folder)),
    );
    return {
      repositories: found.filter((item) => item !== undefined),
    } satisfies ProjectRepositories;
  });
  on("GET", "/api/projects/:id/github", (_, id) => {
    const folder = projectOf(id).folders[0];
    if (folder === undefined) return { items: [] };
    // A pull request from a worker's branch links back to that worker's conversation.
    const branches = new Map<string, number>();
    for (const item of conversation.workspace().conversations)
      if (item.checkout !== undefined)
        branches.set(item.checkout.branch, item.id);
    return projectGitHub(folder, branches);
  });
  on("GET", "/api/git/activity", (c) =>
    gitActivity(
      conversation.workspace().projects.flatMap((item) => item.folders),
      c.count("days", 90),
    ),
  );
  on("GET", "/api/github/pulls", () => githubItems("pulls"));
  on("GET", "/api/github/issues", () => githubItems("issues"));

  // Conversations. Only the owner signs in, so what comes in over HTTP is theirs; no client can name another sender.
  on(
    "POST",
    "/api/conversations",
    async (c) =>
      conversation.conversations.createConversation(
        await c.body(CreateConversation, MAX_MESSAGE_BYTES),
        OWNER_MESSAGE,
      ),
    created,
  );
  on("PATCH", "/api/conversations/:n", async (c, id) =>
    conversation.conversations.updateConversation(
      id,
      await c.body(UpdateConversation),
    ),
  );
  on("DELETE", "/api/conversations/:n", async (c, id) => {
    await conversation.conversations.deleteConversation(id, c.flag("files"));
  });
  on("GET", "/api/conversations/:n/messages", (c, id) => {
    const { before, limit } = parse(
      PageQuery,
      Object.fromEntries(c.url.searchParams),
    );
    return conversation.channels.page(id, before, limit);
  });
  on("POST", "/api/conversations/:n/messages", async (c, id) =>
    conversation.messages.send(
      id,
      await c.body(SendMessage, MAX_MESSAGE_BYTES),
      OWNER_MESSAGE,
    ),
  );
  on("GET", "/api/conversations/:n/messages/:n", async (_, id, entry) => {
    const item = await conversation.channels.item(id, entry);
    if (item === undefined) throw new RequestError(404, "No such message.");
    return item;
  });
  on(
    "GET",
    "/api/conversations/:n/messages/:n/images/:n",
    async (c, id, entry, index) => {
      const found = await conversation.channels.image(id, entry, index);
      if (found === undefined) throw new RequestError(404, "No such image.");
      return c.send(found.mimeType, found.bytes, {
        "cache-control": "private, max-age=31536000, immutable",
      });
    },
  );
  on("GET", "/api/conversations/:n/prompt", (_, id) =>
    conversation.prompt.finalPrompt(id),
  );
  on("GET", "/api/conversations/:n/setup", (_, id) =>
    conversation.prompt.setup(id),
  );
  on("PUT", "/api/conversations/:n/model", async (c, id) => {
    const model = await c.body(ModelRef);
    await providers.checkModel(model);
    return conversation.models.setConversationModel(id, model);
  });
  on("PUT", "/api/conversations/:n/thinking", async (c, id) =>
    conversation.models.setConversationThinking(
      id,
      (await c.body(ThinkingChoice)).level,
    ),
  );
  on("PUT", "/api/conversations/:n/tools", async (c, id) => {
    await conversation.tools.setConversationTools(id, await c.body(SetTools));
    return conversation.prompt.setup(id);
  });
  on("PUT", "/api/conversations/:n/skills", async (c, id) => {
    await conversation.skills.setConversationSkills(
      id,
      await c.body(SetSkills),
    );
    return conversation.prompt.setup(id);
  });
  on("PUT", "/api/conversations/:n/agents", async (c, id) => {
    await conversation.agents.setConversationAgents(
      id,
      await c.body(SetAgents),
    );
    return conversation.prompt.setup(id);
  });
  on("GET", "/api/conversations/:n/agent", async (_, id) => ({
    agent: (await conversation.activeAgent.activeAgent(id)) ?? null,
  }));
  on("PUT", "/api/conversations/:n/agent", async (c, id) => ({
    agent:
      (await conversation.activeAgent.setActiveAgent(
        id,
        await c.body(SetActiveAgent),
      )) ?? null,
  }));
  on("POST", "/api/conversations/:n/stop", async (_, id) => {
    await conversation.messages.stop(id);
    log.info(`stopped the answer in conversation ${id}`);
  });
  on("POST", "/api/conversations/:n/continue", (_, id) =>
    conversation.messages.continue(id),
  );
  on("POST", "/api/conversations/:n/compact", async (c, id) => ({
    compacted: await conversation.messages.compact(
      id,
      await c.body(CompactRequest),
    ),
  }));
  on("POST", "/api/conversations/:n/reset", async (c, id) =>
    conversation.messages.reset(id, await c.body(ResetRequest)),
  );
  on("POST", "/api/conversations/:n/answer", async (c, id) =>
    conversation.questions.answer(id, await c.body(AnswerAsk)),
  );
  on("PUT", "/api/conversations/:n/run", async (c, id) =>
    conversation.conversations.setRun(id, await c.body(RunOverrides)),
  );
  on(
    "POST",
    "/api/conversations/:n/fork",
    async (c, id) =>
      conversation.conversations.fork(id, await c.body(ForkConversation)),
    created,
  );
  on("DELETE", "/api/conversations/:n/queued/:n", async (_, id, queued) => {
    if (!(await conversation.messages.withdraw(id, queued)))
      throw new RequestError(
        409,
        "That message was already sent to the agent.",
      );
  });
  // One question set aside for later, or reopened: nothing reaches the work waiting on it.
  on("POST", "/api/conversations/:n/asks/:call/save", async (c, id, call) => {
    await conversation.questions.saveQuestion(
      id,
      decodeURIComponent(call),
      (await c.body(SaveQuestion)).saved,
    );
  });
  // Subagents: the children a conversation's calls own, and their transcripts, read-only.
  on("GET", "/api/conversations/:n/agents", (_, id) =>
    conversation.subagents.agents(id),
  );
  on("GET", "/api/agents/:n/messages", (c, id) => {
    const { before, limit } = parse(
      PageQuery,
      Object.fromEntries(c.url.searchParams),
    );
    return conversation.subagents.agentPage(id, before, limit);
  });

  // The owner's shells, for the terminal panel.
  const shells = () => have(options.terminals, "Terminals");
  on("GET", "/api/terminals", () => ({ terminals: shells().list() }));
  on(
    "POST",
    "/api/terminals",
    async (c) => shells().create(await c.body(CreateTerminal)),
    created,
  );
  on("GET", "/api/terminals/:id/stream", (c, id) => {
    const terminals = shells();
    const stream = streams.open(c.req, c.res, c.session.id);
    stream.onClose(
      terminals.follow(id, (event) => stream.send(event.type, event)),
    );
    return SENT;
  });
  on("POST", "/api/terminals/:id/input", async (c, id) => {
    shells().write(id, (await c.body(TerminalInput)).data);
  });
  on("POST", "/api/terminals/:id/resize", async (c, id) => {
    const { cols, rows } = await c.body(TerminalResize);
    shells().resize(id, cols, rows);
  });
  on("DELETE", "/api/terminals/:id", (_, id) => {
    shells().close(id);
  });

  // Secrets: `?project=` names a project's own; without it, the machine's.
  const secrets = (c: Call) => {
    const store = have(options.secrets, "Secrets");
    const scope = c.query("project");
    if (scope !== undefined) projectOf(scope);
    return { store, scope };
  };
  on("GET", "/api/secrets", (c) => {
    const { store, scope } = secrets(c);
    return { secrets: store.list(scope) };
  });
  on("PUT", "/api/secrets/:name", async (c, name) => {
    const { store, scope } = secrets(c);
    return store.set(name, (await c.body(SetSecret)).value, scope);
  });
  on("PATCH", "/api/secrets/:name", async (c, name) => {
    const { store, scope } = secrets(c);
    return store.rename(name, (await c.body(RenameSecret)).name, scope);
  });
  on("DELETE", "/api/secrets/:name", async (c, name) => {
    const { store, scope } = secrets(c);
    await store.remove(name, scope);
  });

  // Studios: the list and switches, and each one's screens, routes and stream (studios/host.ts).
  const studios = () => have(options.studios, "Studios");
  on("GET", "/api/studios", () => studios().list());
  on("PUT", "/api/studio-folders", async (c) =>
    studios().setFolders((await c.body(SetStudioFolders)).folders),
  );
  on("GET", "/api/studios/:id", (_, id) => studios().get(id));
  on("PUT", "/api/studios/:id", async (c, id) =>
    studios().setEnabled(id, (await c.body(SetStudio)).enabled),
  );
  on("POST", "/api/studios/:id/reload", (_, id) => studios().reload(id));
  on("GET", "/api/studios/:id/web.js", (c, id) =>
    c.send("text/javascript; charset=utf-8", studios().webCode(id)),
  );
  on("GET", "/api/studios/:id/web.css", (c, id) =>
    c.send("text/css; charset=utf-8", studios().webStyles(id)),
  );
  on("GET", "/api/studios/:id/stream", (c, id) => {
    const host = studios();
    host.get(id);
    const stream = streams.open(c.req, c.res, c.session.id);
    stream.onClose(host.follow(id, (event) => stream.send(event.kind, event)));
    return SENT;
  });

  // This machine: about, updates, load, usage, and opening a folder elsewhere.
  on("GET", "/api/about", async () => ({
    ...(await aboutInfo()),
    ...(await options.folders?.()),
  }));
  on("GET", "/api/licences", async () => ({ licences: await listLicences() }));
  // Updates: the last check (the status bar's), a check now, and Update now, which runs apart from Core.
  on("GET", "/api/about/updates", () => updates.state());
  on("POST", "/api/about/updates", () => updates.check());
  on(
    "POST",
    "/api/about/update",
    () => updates.run(options.machineHome, options.logs),
    202,
  );
  on("GET", "/api/open-in", () => findOpenInApps());
  on("POST", "/api/open-in", async (c) => {
    const { kind, folder } = await c.body(OpenIn);
    // Only a folder the workspace knows: a project's, the coordinator's, or a conversation's own or checkout.
    const workspace = conversation.workspace();
    const known = [
      ...workspace.projects.flatMap((item) => item.folders),
      ...(await conversation.folders.workspaceFolders()).folders.map(
        (item) => item.path,
      ),
      ...workspace.conversations.flatMap((item) => [
        item.folder,
        item.checkout?.path,
      ]),
      // The coordinator's own folder and each project's in the Workstation folder (notes.md, lead.md).
      ...conversation.coordinatorFiles.ownFolders(),
    ];
    if (!known.includes(folder))
      throw new RequestError(
        400,
        "Open a project's or a conversation's folder.",
      );
    return openIn(
      kind,
      folder,
      String(preferences.value("openIn.editor") ?? ""),
      String(preferences.value("openIn.terminal") ?? ""),
    );
  });
  on("GET", "/api/machine/commands", async () => ({
    commands: await findCommands(),
  }));
  // The machine's load for the status bar: CPU from the one-minute load average, memory in use.
  on("GET", "/api/machine", async () => {
    // The disk that holds the home folder, where projects and Workstation's own data usually live.
    const disk = await statfs(homedir()).catch(() => undefined);
    const cores = cpus().length;
    return {
      hostname: hostname(),
      cores,
      ...(disk === undefined
        ? {}
        : {
            diskUsed: (disk.blocks - disk.bfree) * disk.bsize,
            diskTotal: disk.blocks * disk.bsize,
          }),
      cpu: Math.min(
        100,
        Math.round(((loadavg()[0] ?? 0) / Math.max(1, cores)) * 100),
      ),
      memoryUsed: totalmem() - freemem(),
      memoryTotal: totalmem(),
    };
  });
  on("GET", "/api/activity", (c) => ({
    events: conversation.runs.activityLog?.list(c.count("count", 1000)) ?? [],
  }));
  on("GET", "/api/usage", () => conversation.usage.usage());
  on("GET", "/api/usage/breakdown", () => conversation.usage.usageBreakdown());
  on("GET", "/api/usage/subscriptions", async () => ({
    subscriptions: await options.subscriptions.list(
      (await providers.state()).providers
        .filter((provider) => provider.connected === "oauth")
        .map((provider) => provider.id),
    ),
  }));
  on("GET", "/api/usage/days", async (c) => ({
    days: (await options.usageDays?.list(c.count("count", 366))) ?? [],
  }));

  // Preferences, models and provider sign-ins.
  on("GET", "/api/preferences", () => preferences.get());
  on("PATCH", "/api/preferences", async (c) =>
    preferences.patch(await c.body(PreferencesPatch)),
  );
  on("GET", "/api/providers", () => providers.state());
  on("PUT", "/api/model", async (c) => {
    await providers.chooseModel(await c.body(ModelRef));
    return providers.state();
  });
  on("PUT", "/api/model-options", async (c) => {
    await providers.chooseOptions(await c.body(ModelOptions));
    return providers.state();
  });
  on("PUT", "/api/thinking", async (c) => {
    await providers.chooseThinking((await c.body(ThinkingChoice)).level);
    return providers.state();
  });
  on("GET", "/api/extra-models/:id", (_, kind) => {
    const known = ExtraModelKind.safeParse(kind);
    if (!known.success) throw new RequestError(404, "No such kind of model.");
    return options.extras.list(known.data);
  });
  on("GET", "/api/providers/:id/models", async (_, id) => ({
    models: await providers.catalogOf(id),
  }));
  on("POST", "/api/providers/:id/login", async (c, id) =>
    providers.startLogin(id, (await c.body(StartLogin)).method),
  );
  on("DELETE", "/api/providers/:id/credential", async (_, id) => {
    await providers.disconnect(id);
    // The provider's models leave the model picker with it.
    await prunePicker(preferences, providers);
    return providers.state();
  });
  on("POST", "/api/logins/:id/answer", async (c, id) => {
    const { promptId, value } = await c.body(LoginAnswer);
    providers.answer(id, promptId, value);
  });
  on("POST", "/api/logins/:id/cancel", (_, id) => {
    providers.cancel(id);
  });
  on("DELETE", "/api/logins/:id", (_, id) => {
    providers.dismiss(id);
  });

  /** A studio's own routes, whatever paths it declared. */
  const studioCall = async (call: Call, id: string, path: string) => {
    const { method = "GET", headers } = call.req;
    if (
      method !== "GET" &&
      method !== "POST" &&
      method !== "PUT" &&
      method !== "DELETE"
    )
      throw new RequestError(
        405,
        "Studio routes take GET, POST, PUT and DELETE.",
      );
    const hasBody =
      (headers["content-type"] ?? "") !== "" &&
      headers["content-length"] !== "0";
    return studios().call(id, {
      method,
      path,
      query: Object.fromEntries(call.url.searchParams),
      body: method === "GET" || !hasBody ? undefined : await readJson(call.req),
    });
  };

  /** Answers one signed-in request: the status and body to send, or `SENT`. */
  return async (
    call: Call,
  ): Promise<{ status: number; body: unknown } | typeof SENT> => {
    const path = call.url.pathname;
    const studio = /^\/api\/studios\/([^/]+)\/api(\/.*)$/.exec(path);
    if (studio !== null)
      return studioCall(call, studio[1] as string, studio[2] as string);
    for (const route of routes) {
      if (route.method !== call.req.method) continue;
      const match = route.path.exec(path);
      if (match === null) continue;
      const values = route.numbers.map((number, index) =>
        number ? Number(match[index + 1]) : match[index + 1],
      );
      const body = await route.handle(call, ...(values as never[]));
      return body === SENT
        ? SENT
        : { status: route.status, body: body ?? { ok: true } };
    }
    throw new RequestError(404, "No such endpoint.");
  };
}
