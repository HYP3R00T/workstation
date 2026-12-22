// A page in a headless Chromium with a throwaway profile, driven over the DevTools pipe: for a studio's screen that an
// agent looks at, and for screenshots of a preview (scripts/preview-screenshot.ts). It never touches the owner's own
// browser, and it is closed when the work ends, fails or runs out of time.
import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Readable, Writable } from "node:stream";
import { setTimeout as delay } from "node:timers/promises";
import { findOnPath } from "./commands.ts";

const BROWSERS = [
  "chromium",
  "chromium-browser",
  "google-chrome-stable",
  "google-chrome",
];
/** How long a browser asked to end has before it is killed. */
const END_MS = 3_000;

export class NoBrowser extends Error {}

type Reply = {
  id?: number;
  method?: string;
  params?: Record<string, unknown>;
  // biome-ignore lint/suspicious/noExplicitAny: each DevTools method answers in its own shape.
  result?: any;
  error?: { message?: string };
};

/** An error a page logged, and the file the browser names for it, when it names one. */
export type PageError = { text: string; url?: string | undefined };

export type PageOptions = {
  width: number;
  height: number;
  /** All of the work must be done in this time. */
  timeoutMs: number;
  signal?: AbortSignal | undefined;
};

export class Page {
  readonly #send: (
    method: string,
    params?: object,
    // biome-ignore lint/suspicious/noExplicitAny: as above.
  ) => Promise<any>;
  /** The errors the page logged since the last `open`. */
  errors: PageError[] = [];

  constructor(send: Page["send"]) {
    this.#send = send;
  }

  // biome-ignore lint/suspicious/noExplicitAny: as above.
  send(method: string, params: object = {}): Promise<any> {
    return this.#send(method, params);
  }

  /** Takes what the page says while it runs, and keeps the errors. */
  heard(method: string, params: Record<string, unknown>): void {
    const error = errorIn(method, params);
    if (
      error !== undefined &&
      !this.errors.some(
        ({ text, url }) => text === error.text && url === error.url,
      )
    )
      this.errors.push(error);
  }

  /** Goes to an address as a new document, even where only its hash differs. */
  async open(url: string): Promise<void> {
    await this.send("Page.navigate", { url: "about:blank" });
    this.errors = [];
    const { errorText } = await this.send("Page.navigate", { url });
    if (errorText) throw new Error(`The page did not open: ${errorText}.`);
  }

  async run<T>(expression: string): Promise<T> {
    const { result, exceptionDetails } = await this.send("Runtime.evaluate", {
      expression,
      returnByValue: true,
      awaitPromise: true,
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

  /** The page as it looks now, a PNG in base64. */
  async picture(): Promise<string> {
    return (await this.send("Page.captureScreenshot", { format: "png" })).data;
  }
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

/** Opens a page, does `work` with it, and closes the browser whatever happens. */
export async function withPage<T>(
  { width, height, timeoutMs, signal }: PageOptions,
  work: (page: Page) => Promise<T>,
): Promise<T> {
  const command = (
    await Promise.all(BROWSERS.map((name) => findOnPath(name)))
  ).find((path) => path !== undefined);
  if (command === undefined)
    throw new NoBrowser("Neither Chromium nor Chrome is installed here.");
  const profile = await mkdtemp(join(tmpdir(), "ws-page-"));
  const browser = spawn(
    command,
    [
      "--headless",
      "--remote-debugging-pipe",
      `--user-data-dir=${profile}`,
      "--no-first-run",
      "--disable-background-networking",
      "about:blank",
    ],
    {
      stdio: ["ignore", "ignore", "ignore", "pipe", "pipe"],
      env: {
        ...process.env,
        XDG_CONFIG_HOME: profile,
        CHROMIUM_USER_FLAGS: "",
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
  const limit = setTimeout(
    () =>
      stopped.reject(
        new Error(`The page took longer than ${timeoutMs / 1000} seconds.`),
      ),
    timeoutMs,
  );
  const abort = () => stopped.reject(new Error("Stopped."));
  signal?.addEventListener("abort", abort, { once: true });
  if (signal?.aborted) abort();
  void ended.then(() => stopped.reject(new Error("The browser ended.")));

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
    page = new Page((method, params = {}) => send(method, params, sessionId));
    await page.send("Runtime.enable");
    await page.send("Log.enable");
    await page.send("Emulation.setDeviceMetricsOverride", {
      width,
      height,
      deviceScaleFactor: 1,
      mobile: false,
    });
    return await Promise.race([work(page), stopped.promise]);
  } finally {
    clearTimeout(limit);
    signal?.removeEventListener("abort", abort);
    browser.kill();
    const kill = setTimeout(() => browser.kill("SIGKILL"), END_MS);
    await ended;
    clearTimeout(kill);
    await rm(profile, { recursive: true, force: true, maxRetries: 3 });
  }
}
