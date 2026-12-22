// A studio's own process: it loads the studio's Core part, gives it its context, and answers Core's calls to it. What
// needs Core (conversations, events, the log) goes over the channel; storage is files, written from here. Started by
// process.ts.
import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { Worker } from "node:worker_threads";
import type {
  RouteHandler,
  StudioContext,
  StudioRequest,
  StudioTool,
} from "@workstation/studio-api";
import { writePrivateFile } from "../storage/home.ts";
import { answerOf, dataPath } from "./helpers.ts";
import { type CoreSide, failureOf, Line, type StudioSide } from "./wire.ts";

new Worker(new URL("./watchdog.ts", import.meta.url), {
  workerData: process.ppid,
}).unref();

let about: Parameters<StudioSide["load"]>[0];
let activate: (ctx: StudioContext) => unknown;
const tools = new Map<string, StudioTool>();
const routes = new Map<string, RouteHandler>();
const settingListeners: (() => void)[] = [];
const stops: (() => void | Promise<void>)[] = [];

const mine: StudioSide = {
  load: async (given) => {
    about = given;
    const module = (await import(pathToFileURL(given.file).href)) as {
      default?: unknown;
    };
    if (typeof module.default !== "function")
      throw new Error("It has no default export activate(ctx).");
    activate = module.default as typeof activate;
  },
  activate: async () => {
    await activate(context());
    return [...tools.values()].map(({ run: _run, ...tool }) => tool);
  },
  route: async (request) => {
    const handler = routes.get(`${request.method} ${request.path}`);
    return handler === undefined ? undefined : answerOf(await handler(request));
  },
  tool: async ({ name, args, conversationId }, signal) => {
    const tool = tools.get(name);
    if (tool === undefined) throw new Error(`There is no tool ${name}.`);
    return tool.run(args as Record<string, unknown>, {
      signal,
      conversationId,
    });
  },
  folders: (folders) => {
    about.project.folders = folders;
  },
  settings: (values) => {
    about.settings = values;
    for (const listener of settingListeners) listener();
  },
  ping: () => {},
  stop: async () => {
    for (const stop of stops.reverse()) {
      try {
        await stop();
      } catch (error) {
        core.tell("log", {
          message: "stop failed",
          detail: failureOf(error),
        });
      }
    }
  },
};

const core = new Line<CoreSide>((message) => process.send?.(message), mine);
process.on("message", (message) => void core.take(message));
process.on("uncaughtException", (error) => {
  process.send?.({ call: "crashed", data: failureOf(error) }, () =>
    process.exit(1),
  );
});

function context(): StudioContext {
  const { id, folder, dataFolder, project } = about;
  const route =
    (method: StudioRequest["method"]) =>
    (path: string, handler: RouteHandler) => {
      const full = path.startsWith("/") ? path : `/${path}`;
      routes.set(`${method} ${full}`, handler);
    };
  return {
    id,
    folder,
    dataFolder,
    // Read when used: Core tells of a folder the owner adds or removes.
    project: {
      id: project.id,
      get folders() {
        return [...about.project.folders];
      },
    },
    tools: {
      register: (tool) => {
        tools.set(tool.name, tool as unknown as StudioTool);
      },
    },
    routes: {
      get: route("GET"),
      post: route("POST"),
      put: route("PUT"),
      delete: route("DELETE"),
    },
    events: {
      emit: (type, data) => core.tell("event", { type, data: data ?? null }),
    },
    conversations: {
      open: (key, title) =>
        core.ask("open", { key, ...(title === undefined ? {} : { title }) }),
      send: (key, text, options) => core.ask("send", { key, text, ...options }),
      list: () => core.ask("list", undefined),
    },
    storage: {
      read: async (name, fallback) => {
        try {
          return JSON.parse(await readFile(dataPath(dataFolder, name), "utf8"));
        } catch {
          return fallback;
        }
      },
      write: (name, value) =>
        writePrivateFile(
          dataPath(dataFolder, name),
          `${JSON.stringify(value, null, 2)}\n`,
        ),
    },
    settings: {
      get: (key) => about.settings[key] as never,
      onChange: (listener) => {
        settingListeners.push(listener);
      },
    },
    onStop: (stop) => {
      stops.push(stop);
    },
    log: (message, detail) =>
      core.tell("log", {
        message,
        ...(detail === undefined ? {} : { detail }),
      }),
  };
}
