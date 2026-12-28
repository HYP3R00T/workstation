// A studio's own process: it loads the studio's Core part, gives it its context, and answers Core's calls to it. What
// needs Core (conversations, events, the log) goes over the channel; storage is files, written from here. Started by
// process.ts.
import { readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { Worker } from "node:worker_threads";
import type {
  RouteHandler,
  StudioContext,
  StudioJob,
  StudioRequest,
  StudioTool,
} from "@workstation/studio-api";
import { STUDIO_DATABASE } from "../../../base/storage/database-copy.ts";
import { writePrivateFile } from "../../../base/storage/home.ts";
import { dataPath, STUDIO_DATES } from "../data-files.ts";
import { answerOf, Routes } from "../process/routes.ts";
import {
  type CoreSide,
  DATA_CHANGED,
  failureOf,
  Line,
  type StudioSide,
} from "../process/wire.ts";
import { studioDatabase } from "./database.ts";
import { Jobs, STUDIO_JOBS } from "./jobs.ts";
import { OwnEngines } from "./own-engines.ts";
import { Steps } from "./steps.ts";

// Inside a fence it is the fence that ends it with Core, for less than a thread costs.
if (process.env.WORKSTATION_ALONE !== undefined) {
  delete process.env.WORKSTATION_ALONE;
  new Worker(new URL("./watchdog.ts", import.meta.url), {
    workerData: process.ppid,
  }).unref();
}

let about: Parameters<StudioSide["load"]>[0];
let activate: (ctx: StudioContext) => unknown;
const tools = new Map<string, StudioTool>();
const engines = new OwnEngines();
const routes = new Routes();
const steps = new Steps();
let database: ReturnType<typeof studioDatabase> | undefined;
let jobs: Jobs | undefined;
let telling: NodeJS.Immediate | undefined;
/** Tells the screens once for all that changes in one go. */
const changed = () => {
  if (telling !== undefined) return;
  telling = setImmediate(() => {
    telling = undefined;
    core.tell("event", { type: DATA_CHANGED, data: null });
  });
};
const offers = new Map<string, (args: never) => unknown>();
const otherListeners: ((studio: string) => void)[] = [];
const settingListeners: (() => void)[] = [];
const stops: (() => void | Promise<void>)[] = [];
const rhythms = new Map<string, { every: number; work: () => unknown }>();
/** What keeps a process going besides its line to Core: timers, programs, watched files, connections. */
const BUSY = /Timeout|Immediate|Process|FS|Stat|TCP|UDP|HTTP|TLS|Zlib|DNS|Addr/;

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
    steps.apart(() => jobs?.begin());
    return {
      tools: [...tools.values()].map(({ run: _run, ...tool }) => tool),
      engines: engines.infos(),
      rhythms: [...rhythms].map(([name, { every }]) => ({ name, every })),
    };
  },
  rhythm: async (name) => {
    await steps.apart(() => rhythms.get(name)?.work());
  },
  rest: () => ({
    idle:
      !core.waits &&
      jobs?.list().every(({ endedAt }) => endedAt !== undefined) !== false &&
      !process.getActiveResourcesInfo().some((name) => BUSY.test(name)),
    changedAt: steps.changedAt,
  }),
  route: async (request) => {
    const found = routes.find(request.method, request.path);
    if (found === undefined) return undefined;
    const { value } = await steps.during({ label: "", by: "person" }, () =>
      found.handler({ ...request, params: found.params }),
    );
    return answerOf(value);
  },
  tool: async ({ name, args, conversationId }, signal) => {
    const tool = tools.get(name);
    if (tool === undefined) throw new Error(`There is no tool ${name}.`);
    const { value, step } = await steps.during(
      {
        label: tool.label ?? tool.name,
        by: conversationId === undefined ? "person" : "agent",
      },
      async () => {
        const said = await tool.run(args as Record<string, unknown>, {
          signal,
          conversationId,
        });
        if (typeof said === "string") return { text: said };
        const { undo, ...result } = said;
        if (undo !== undefined) steps.now?.back.push(undo);
        return result;
      },
    );
    return { ...value, ...(step === undefined ? {} : { step: step.id }) };
  },
  engine: (call, signal) => engines.run(call, signal),
  offer: async ({ name, args, by }) => {
    const answer = offers.get(name);
    if (answer === undefined)
      throw new Error(`Its code has no answer for ${name}.`);
    const { value } = await steps.during(
      { label: `${name}, for ${by}`, by: "studio" },
      async () => answer(args as never),
    );
    return value ?? null;
  },
  other: (studio) => {
    for (const listener of otherListeners) listener(studio);
    // Named, so that Core does not take it for a change of its own and tell others in turn.
    core.tell("event", { type: DATA_CHANGED, data: { studio } });
  },
  undo: async (which) => {
    const done = await steps.undo(which);
    return (
      done && { label: done.label, ...(done.step && { step: done.step.id }) }
    );
  },
  folders: (folders) => {
    about.project.folders = folders;
  },
  settings: (values) => {
    about.settings = values;
    for (const listener of settingListeners) listener();
  },
  stopJob: async (id) => (await jobs?.stop(id)) === true,
  ping: () => {},
  stop: async () => {
    // Its database closes last, when its own `onStop` has written what it wants to.
    stops.unshift(() => database?.close());
    // Its jobs end first, while everything they use is there.
    stops.push(async () => jobs?.close());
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

/** Puts a stored file back as it was, unless something else changed it since. Undefined is no file. */
function putBack(
  path: string,
  before: string | undefined,
  after: string | undefined,
) {
  return async (): Promise<void> => {
    if ((await readFile(path, "utf8").catch(() => undefined)) !== after)
      throw new Error("It changed since, so it cannot be undone.");
    if (before === undefined) await rm(path);
    else await writePrivateFile(path, before);
    steps.now?.back.push(putBack(path, after, before));
    changed();
  };
}

function context(): StudioContext {
  const { id, folder, dataFolder, project } = about;
  database = studioDatabase(join(dataFolder, STUDIO_DATABASE), steps, changed);
  const work = new Jobs(
    join(dataFolder, STUDIO_JOBS),
    (list, ended) =>
      core.tell("jobs", { list, ...(ended === undefined ? {} : { ended }) }),
    {
      warn: (message, fields) =>
        core.tell("log", {
          message,
          ...(fields && { detail: failureOf(fields.error) }),
        }),
    },
    (since) => core.ask("admits", since),
  );
  jobs = work;
  const route =
    (method: StudioRequest["method"]) =>
    (path: string, handler: RouteHandler) =>
      routes.add(method, path, handler);
  const storage: StudioContext["storage"] = {
    read: async (name, fallback) => {
      try {
        return JSON.parse(await readFile(dataPath(dataFolder, name), "utf8"));
      } catch {
        return fallback;
      }
    },
    write: async (name, value) => {
      const path = dataPath(dataFolder, name);
      const now = `${JSON.stringify(value, null, 2)}\n`;
      const step = steps.now;
      const before = await readFile(path, "utf8").catch(() => undefined);
      await writePrivateFile(path, now);
      step?.back.push(putBack(path, before, now));
      changed();
    },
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
      patch: route("PATCH"),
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
    models: {
      ask: (prompt, options) => core.ask("ask", { prompt, ...options }),
      decide: async (about, questions) =>
        (await core.ask("decide", { about, questions })) as never,
      hear: ({ data, type }, options) =>
        core.ask("hear", {
          sound: Buffer.from(data).toString("base64"),
          type,
          ...options,
        }),
      speak: async (text, options) => {
        const { sound, type } = await core.ask("speak", { text, ...options });
        return { data: new Uint8Array(Buffer.from(sound, "base64")), type };
      },
    },
    engines: { add: (engine) => engines.add(engine) },
    dates: { set: (dates) => storage.write(STUDIO_DATES, dates) },
    storage,
    db: database,
    jobs: {
      register: (job) => work.register(job as StudioJob<unknown, unknown>),
      start: (name, args, label) =>
        steps.apart(() => work.start(name, args, label)),
      stop: (id) => work.stop(id),
      list: () => work.list(),
    },
    every: (name, ms, work) => {
      rhythms.set(name, { every: ms, work });
    },
    offers: {
      add: (name, answer) => {
        offers.set(name, answer);
      },
    },
    studios: {
      call: (studio, offer, args = null) =>
        core.ask("use", { studio, offer, args }) as Promise<never>,
      onChange: (listener) => {
        otherListeners.push(listener);
      },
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
