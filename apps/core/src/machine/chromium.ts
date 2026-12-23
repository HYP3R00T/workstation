// A page in a headless Chromium with a throwaway profile, driven over the DevTools pipe: for a studio's screen that an
// agent looks at, and for screenshots of a preview (scripts/preview-screenshot.ts). It never touches the owner's own
// browser, and it is closed when the work ends, fails or runs out of time.
import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Readable, Writable } from "node:stream";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { fenced } from "../fence/fence.ts";
import { sandboxOf, tempOf } from "../fence/sandbox.ts";
import { systemProgram } from "../fence/system-programs.ts";
import { messageOf } from "../shared/errors.ts";
import { findOnPath } from "./commands.ts";

const BROWSERS = [
  "chromium",
  "chromium-browser",
  "google-chrome-stable",
  "google-chrome",
];
/** How long a browser asked to end has before it is killed. */
const END_MS = 3_000;
/** What the browser and all its pages may use together. */
const MOST_MEMORY = "1500M";

export class NoBrowser extends Error {}

type Reply = {
  id?: number;
  method?: string;
  params?: Record<string, unknown>;
  // biome-ignore lint/suspicious/noExplicitAny: each DevTools method answers in its own shape.
  result?: any;
  error?: { message?: string };
};

/** What a page asked of a server and did not get. */
export type FailedRequest = { method: string; url: string; why: string };

/** Something the page wrote to its console, or an error nothing caught. */
export type Said = { level: "error" | "warning" | "info"; text: string };

/** An error a page logged, and the file the browser names for it, when it names one. */
export type PageError = { text: string; url?: string | undefined };

export type PageOptions = {
  width: number;
  height: number;
  /** All of the work must be done in this time. */
  timeoutMs: number;
  signal?: AbortSignal | undefined;
  /** The folder of the work it is opened for, whose sandbox holds it. */
  folder?: string | undefined;
};

type Within = { of: Page; id: string; name: string };

/** The script world of in-page.js, which every document gets before its own scripts run. */
const APART = "workstation";
const IN_PAGE = readFileSync(
  fileURLToPath(import.meta.resolve("@workstation/protocol/in-page")),
  "utf8",
);
const MOST_KEPT = 200;

export class Page {
  readonly #send: (
    method: string,
    params?: object,
    // biome-ignore lint/suspicious/noExplicitAny: as above.
  ) => Promise<any>;
  /** The errors the page logged since the last `open`. */
  errors: PageError[] = [];
  /** What it wrote to its console, and what it did not get from servers, since the last `open`. */
  console: Said[] = [];
  failed: FailedRequest[] = [];
  readonly #asked = new Map<string, { method: string; url: string }>();
  /** The script worlds of each frame of the page: the page's own, and the one apart. */
  readonly #worlds = new Map<string, number>();
  readonly #apart = new Map<string, number>();
  readonly #id: string;
  /** Hears every event of the page: for the person who watches it. */
  listen:
    | ((method: string, params: Record<string, unknown>) => void)
    | undefined;
  /** The frame this is of, when it is not the whole page. */
  readonly #frame: Within | undefined;

  constructor(send: Page["send"], id: string, frame?: Within) {
    this.#send = send;
    this.#id = id;
    this.#frame = frame;
  }

  /** The frame of that name in the page, to run things in and click on as if it were the page. */
  async within(name: string): Promise<Page | undefined> {
    const { frameTree } = (await this.send("Page.getFrameTree")) as {
      frameTree: { childFrames?: { frame: { id: string; name?: string } }[] };
    };
    const id = frameTree.childFrames?.find(({ frame }) => frame.name === name)
      ?.frame.id;
    return id === undefined || !this.#worlds.has(id)
      ? undefined
      : new Page(this.#send, id, { of: this, id, name });
  }

  // biome-ignore lint/suspicious/noExplicitAny: as above.
  send(method: string, params: object = {}): Promise<any> {
    return this.#send(method, params);
  }

  /** Takes what the page says while it runs, and keeps the errors. */
  heard(method: string, params: Record<string, unknown>): void {
    if (method === "Runtime.executionContextCreated") {
      const { context } = params as {
        context: {
          id: number;
          name?: string;
          auxData?: { frameId?: string; isDefault?: boolean };
        };
      };
      const frame = context.auxData?.frameId ?? "";
      if (context.auxData?.isDefault === true)
        this.#worlds.set(frame, context.id);
      else if (context.name === APART) this.#apart.set(frame, context.id);
    }
    this.listen?.(method, params);
    // Nobody is there to answer a dialog, and an open one stops the page.
    if (method === "Page.javascriptDialogOpening")
      void this.send("Page.handleJavaScriptDialog", {
        accept: params.type === "beforeunload",
      }).catch(() => {});
    this.#keep(method, params);
    const error = errorIn(method, params);
    if (
      error !== undefined &&
      !this.errors.some(
        ({ text, url }) => text === error.text && url === error.url,
      )
    )
      this.errors.push(error);
  }

  /** Keeps what it says on the console and what it fails to load. */
  #keep(method: string, params: Record<string, unknown>): void {
    const requestId = params.requestId as string;
    if (method === "Network.requestWillBeSent") {
      const { request } = params as {
        request: { method: string; url: string };
      };
      if (this.#asked.size > 2_000) this.#asked.clear();
      this.#asked.set(requestId, { method: request.method, url: request.url });
      return;
    }
    let why: string | undefined;
    if (method === "Network.responseReceived") {
      const { status } = (params as { response: { status: number } }).response;
      if (status >= 400) why = String(status);
    }
    if (method === "Network.loadingFailed" && params.canceled !== true)
      why = String(params.blockedReason ?? params.errorText);
    if (why !== undefined) {
      const asked = this.#asked.get(requestId);
      // Every page is asked for its icon, whether it has one or not.
      if (asked !== undefined && !asked.url.endsWith("/favicon.ico"))
        this.failed = [...this.failed, { ...asked, why }].slice(-MOST_KEPT);
      return;
    }
    const said = saidIn(method, params);
    if (said !== undefined)
      this.console = [...this.console, said].slice(-MOST_KEPT);
  }

  /** The size of its window; a phone's also has touch and a page that scales. */
  async size({ width, height, phone = false }: WindowSize): Promise<void> {
    await this.send("Emulation.setDeviceMetricsOverride", {
      width,
      height,
      deviceScaleFactor: phone ? 2 : 1,
      mobile: phone,
    });
    await this.send("Emulation.setTouchEmulationEnabled", { enabled: phone });
  }

  /** Runs an expression beside the page's own scripts, which cannot reach it: there is `workstationPage`. */
  async apart<T>(expression: string): Promise<T> {
    const { of, id } = this.#frame ?? { of: this, id: this.#id };
    // While a page is being replaced there may be no world yet.
    for (let tries = 0; ; tries++)
      try {
        const contextId = of.#apart.get(id);
        if (contextId === undefined) throw new Error("The page is not there.");
        return await this.#evaluate<T>(expression, contextId);
      } catch (error) {
        if (tries === 20 || !/not there|context/i.test(messageOf(error)))
          throw error;
        await delay(100);
      }
  }

  /**
   * Calls a function of the page's own scripts' world with an element that `expression` finds in the world apart. What
   * it answers is the page's word. Undefined when the page has no such thing.
   */
  async withElement<T>(
    expression: string,
    work: string,
  ): Promise<T | undefined> {
    const contextId = this.#apart.get(this.#id);
    const executionContextId = this.#worlds.get(this.#id);
    if (contextId === undefined || executionContextId === undefined)
      return undefined;
    const { result } = await this.send("Runtime.evaluate", {
      expression,
      contextId,
    });
    if (result.objectId === undefined) return undefined;
    const { node } = await this.send("DOM.describeNode", {
      objectId: result.objectId,
    });
    const { object } = await this.send("DOM.resolveNode", {
      backendNodeId: node.backendNodeId,
      executionContextId,
    });
    const said = await this.send("Runtime.callFunctionOn", {
      objectId: object.objectId,
      functionDeclaration: work,
      returnByValue: true,
    });
    return said.exceptionDetails === undefined
      ? (said.result.value as T)
      : undefined;
  }

  /** The text of a script of the page's own site; undefined when it cannot be read. */
  loaded(url: string): Promise<string | undefined> {
    return this.apart<string | undefined>(
      `fetch(${JSON.stringify(url)}, { cache: "force-cache" }).then((answer) => answer.text()).then((text) => text.length > 5e6 ? undefined : text, () => undefined)`,
    );
  }

  /** Goes to an address as a new document, even where only its hash differs. */
  async open(url: string): Promise<void> {
    await this.send("Page.navigate", { url: "about:blank" });
    this.errors = [];
    this.console = [];
    this.failed = [];
    const { errorText } = await this.send("Page.navigate", { url });
    if (errorText) throw new Error(`The page did not open: ${errorText}.`);
  }

  async run<T>(expression: string): Promise<T> {
    const { of, id } = this.#frame ?? {};
    return this.#evaluate<T>(
      expression,
      of === undefined || id === undefined ? undefined : of.#worlds.get(id),
    );
  }

  async #evaluate<T>(expression: string, contextId?: number): Promise<T> {
    const { result, exceptionDetails } = await this.send("Runtime.evaluate", {
      expression,
      returnByValue: true,
      awaitPromise: true,
      ...(contextId === undefined ? {} : { contextId }),
    });
    if (exceptionDetails !== undefined)
      throw new Error(
        String(exceptionDetails.exception?.description ?? "Script failed."),
      );
    return result.value as T;
  }

  /** Waits until the expression is true; false when it is not within `timeoutMs`. */
  async until(expression: string, timeoutMs: number): Promise<boolean> {
    const end = Date.now() + timeoutMs;
    // While a page is being replaced there may be nothing to ask.
    while (!(await this.run<boolean>(expression).catch(() => false))) {
      if (Date.now() > end) return false;
      await delay(100);
    }
    return true;
  }

  async click(x: number, y: number): Promise<void> {
    if (this.#frame !== undefined) {
      const { of, name } = this.#frame;
      const at = await of.run<{ x: number; y: number }>(
        `(() => { const { x, y } = document.querySelector('iframe[name=${JSON.stringify(name)}]').getBoundingClientRect(); return { x, y }; })()`,
      );
      return of.click(at.x + x, at.y + y);
    }
    const at = { x, y, button: "left", clickCount: 1 };
    await this.send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y });
    await this.send("Input.dispatchMouseEvent", {
      type: "mousePressed",
      ...at,
    });
    await this.send("Input.dispatchMouseEvent", {
      type: "mouseReleased",
      ...at,
    });
  }

  /** Waits until the page has loaded and its text has stopped changing, or `timeoutMs` has passed. */
  async settle(timeoutMs = 8_000): Promise<void> {
    const end = Date.now() + timeoutMs;
    await this.until("document.readyState === 'complete'", timeoutMs);
    let before = -1;
    for (let same = 0; same < 3 && Date.now() < end; await delay(200)) {
      const size = await this.run<number>(
        "document.body?.innerText.length ?? 0",
      ).catch(() => -1);
      same = size === before ? same + 1 : 0;
      before = size;
    }
  }

  /** The page as it looks now, or a part of it, a PNG in base64. */
  async picture(clip?: object): Promise<string> {
    const { data } = await this.send("Page.captureScreenshot", {
      format: "png",
      ...(clip === undefined ? {} : { clip }),
    });
    return data;
  }
}

export type WindowSize = {
  width: number;
  height: number;
  phone?: boolean | undefined;
};

/** What a DevTools event says of the page's console, except what `failed` has. */
function saidIn(
  method: string,
  params: Record<string, unknown>,
): Said | undefined {
  if (method === "Runtime.consoleAPICalled") {
    const { type, args } = params as {
      type: string;
      args: { value?: unknown; description?: string }[];
    };
    const text = args
      .map((arg) =>
        typeof arg.value === "object" && arg.value !== null
          ? JSON.stringify(arg.value)
          : String(arg.value ?? arg.description ?? "undefined"),
      )
      .join(" ");
    return {
      level:
        type === "error" || type === "assert"
          ? "error"
          : type === "warning"
            ? "warning"
            : "info",
      text,
    };
  }
  if (method === "Log.entryAdded") {
    const { entry } = params as {
      entry: { level: string; source: string; text: string };
    };
    if (entry.source === "network") return undefined;
    return {
      level:
        entry.level === "error" || entry.level === "warning"
          ? entry.level
          : "info",
      text: entry.text.trim(),
    };
  }
  const error = errorIn(method, params);
  return error && { level: "error", text: error.text };
}

/** The error a DevTools event tells of, if it does. */
function errorIn(
  method: string,
  params: Record<string, unknown>,
): PageError | undefined {
  if (method === "Runtime.exceptionThrown") {
    const { exceptionDetails: details } = params as {
      exceptionDetails: { text: string; exception?: { description?: string } };
    };
    return { text: details.exception?.description ?? details.text };
  }
  if (method === "Runtime.consoleAPICalled" && params.type === "error")
    return {
      text: (params.args as { value?: unknown; description?: string }[])
        .map((arg) => arg.description ?? String(arg.value ?? ""))
        .join(" "),
    };
  if (method === "Log.entryAdded") {
    const { entry } = params as {
      entry: { level: string; text: string; url?: string };
    };
    if (entry.level === "error")
      return { text: entry.text.trim(), url: entry.url };
  }
  return undefined;
}

/** A page in a browser of its own that stays open until it is closed. */
export type OpenPage = {
  page: Page;
  /** Rejects when the browser ends or is stopped; whatever waits on the page then fails with the same error. */
  stopped: Promise<never>;
  stop: (why: string) => void;
  /** Ends the browser and removes its profile. */
  close: () => Promise<void>;
};

/** Runs the browser in a systemd scope with a memory limit, where there is a systemd to ask. */
function limited(command: string): [string, string[]] {
  const runtime = process.env.XDG_RUNTIME_DIR;
  const scope = systemProgram("systemd-run");
  if (
    scope === undefined ||
    runtime === undefined ||
    !existsSync(join(runtime, "systemd", "private"))
  )
    return [command, []];
  return [
    scope,
    [
      "--user",
      "--scope",
      "--quiet",
      "--collect",
      `--property=MemoryMax=${MOST_MEMORY}`,
      "--property=MemorySwapMax=0",
      command,
    ],
  ];
}

export async function openPage({
  width,
  height,
  folder,
}: Pick<PageOptions, "width" | "height" | "folder">): Promise<OpenPage> {
  const command = (
    await Promise.all(BROWSERS.map((name) => findOnPath(name)))
  ).find((path) => path !== undefined);
  if (command === undefined)
    throw new NoBrowser("Neither Chromium nor Chrome is installed here.");
  const sandbox = sandboxOf(folder);
  const profile = await mkdtemp(
    join(sandbox === undefined ? tmpdir() : tempOf(sandbox), "ws-page-"),
  );
  const [inside, fence] = fenced(command, [], { folder });
  const [program, before] = limited(inside);
  const browser = spawn(
    program,
    [
      ...before,
      ...fence,
      "--headless",
      "--remote-debugging-pipe",
      `--user-data-dir=${profile}`,
      "--no-first-run",
      "--disable-background-networking",
      // A frame with an origin of its own stays in the page's process, so what it logs is heard with the page's.
      "--disable-features=IsolateSandboxedIframes",
      "about:blank",
    ],
    {
      stdio: ["ignore", "ignore", "ignore", "pipe", "pipe"],
      env: {
        ...process.env,
        XDG_CONFIG_HOME: profile,
        CHROMIUM_USER_FLAGS: "",
        // With a desktop to ask, Chromium moves itself into a group of its own, out of the memory limit.
        DBUS_SESSION_BUS_ADDRESS: "disabled:",
      },
    },
  );
  const ended = new Promise<void>((done) => {
    browser.once("exit", () => done());
    browser.once("error", () => done());
  });
  const stopped = Promise.withResolvers<never>();
  // Whoever waits on it hears of it; nobody may be waiting.
  stopped.promise.catch(() => {});
  void ended.then(() => stopped.reject(new Error("The browser ended.")));
  const close = async () => {
    stopped.reject(new Error("The browser is closed."));
    browser.kill();
    const kill = setTimeout(() => browser.kill("SIGKILL"), END_MS);
    await ended;
    clearTimeout(kill);
    await rm(profile, { recursive: true, force: true, maxRetries: 3 });
  };

  const input = browser.stdio[3] as Writable;
  const output = (browser.stdio[4] as Readable).setEncoding("utf8");
  input.on("error", () => {});
  output.on("error", () => {});
  const waiting = new Map<number, (reply: Reply) => void>();
  let sent = 0;
  const send = async (method: string, params: object, sessionId?: string) => {
    const id = ++sent;
    const reply = new Promise<Reply>((resolve) => waiting.set(id, resolve));
    input.write(`${JSON.stringify({ id, method, params, sessionId })}\0`);
    const { result, error } = await Promise.race([reply, stopped.promise]);
    if (error !== undefined)
      throw new Error(`Chromium could not ${method}: ${error.message}`);
    return result;
  };
  let page: Page | undefined;
  // Replies and events are NUL-delimited JSON.
  let rest = "";
  output.on("data", (chunk: string) => {
    const frames = (rest + chunk).split("\0");
    rest = frames.pop() ?? "";
    for (const frame of frames) {
      const reply = JSON.parse(frame) as Reply;
      if (reply.id !== undefined) {
        waiting.get(reply.id)?.(reply);
        waiting.delete(reply.id);
      } else if (reply.method !== undefined)
        page?.heard(reply.method, reply.params ?? {});
    }
  });
  try {
    const { targetId } = await send("Target.createTarget", {
      url: "about:blank",
    });
    const { sessionId } = await send("Target.attachToTarget", {
      targetId,
      flatten: true,
    });
    page = new Page(
      (method, params = {}) => send(method, params, sessionId),
      targetId,
    );
    await send("Browser.setDownloadBehavior", { behavior: "deny" });
    await page.send("Page.enable");
    await page.send("Page.addScriptToEvaluateOnNewDocument", {
      source: IN_PAGE,
      worldName: APART,
    });
    await page.send("Runtime.enable");
    await page.send("Log.enable");
    await page.send("Network.enable");
    await page.size({ width, height });
    return {
      page,
      stopped: stopped.promise,
      stop: (why) => stopped.reject(new Error(why)),
      close,
    };
  } catch (error) {
    await close();
    throw error;
  }
}

/** Runs `work` on an open page, for at most `timeoutMs`. What stops it stops the page for good. */
export async function onPage<T>(
  { page, stopped, stop }: OpenPage,
  { timeoutMs, signal }: Pick<PageOptions, "timeoutMs" | "signal">,
  work: (page: Page) => Promise<T>,
): Promise<T> {
  const limit = setTimeout(
    () => stop(`The page took longer than ${timeoutMs / 1000} seconds.`),
    timeoutMs,
  );
  const abort = () => stop("Stopped.");
  signal?.addEventListener("abort", abort, { once: true });
  if (signal?.aborted) abort();
  try {
    return await Promise.race([work(page), stopped]);
  } finally {
    clearTimeout(limit);
    signal?.removeEventListener("abort", abort);
  }
}

/** Opens a page, does `work` with it, and closes the browser whatever happens. */
export async function withPage<T>(
  options: PageOptions,
  work: (page: Page) => Promise<T>,
): Promise<T> {
  const open = await openPage(options);
  try {
    return await onPage(open, options, work);
  } finally {
    await open.close();
  }
}
