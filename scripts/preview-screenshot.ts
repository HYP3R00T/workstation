// Linux preview identity and an isolated Chromium capture; no browser package or saved browser session.
import { execFileSync, spawn } from "node:child_process";
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createServer, type IncomingMessage, request } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { isAbsolute, join, resolve } from "node:path";
import { addAbortSignal, type Readable, type Writable } from "node:stream";
import { json } from "node:stream/consumers";
import { setTimeout as delay } from "node:timers/promises";

// Keep this script runnable before pnpm install. This is Core's reserved default live port.
export const LIVE_CORE_PORT = 7431;

export type PreviewState = {
  pid: number;
  port: number;
  tree: string;
  startedAt: string;
};

/** Refuse stale/mismatched metadata and make sure the managed process owns the actual listener. */
export function verifiedPreview(
  home: string,
  state: PreviewState | undefined,
): string {
  try {
    if (
      state === undefined ||
      !Number.isSafeInteger(state.pid) ||
      state.pid <= 1 ||
      !Number.isInteger(state.port) ||
      state.port <= 0 ||
      state.port > 65535 ||
      state.port === LIVE_CORE_PORT ||
      !isAbsolute(state.tree)
    )
      throw new Error();
    const origin = `http://127.0.0.1:${state.port}`;
    const discovery = JSON.parse(readFileSync(join(home, "core.json"), "utf8"));
    if (discovery.pid !== state.pid || discovery.url !== origin)
      throw new Error();
    const proc = `/proc/${state.pid}`;
    const [, entry, portFlag, port] = readFileSync(
      join(proc, "cmdline"),
      "utf8",
    ).split("\0");
    const env = readFileSync(join(proc, "environ"), "utf8").split("\0");
    if (
      entry !== join(state.tree, "apps/core/src/main.ts") ||
      portFlag !== "--port" ||
      port !== String(state.port) ||
      realpathSync(home) !== home ||
      !env.includes(`WORKSTATION_HOME=${home}`) ||
      !env.includes("WORKSTATION_DATA=") ||
      !env.includes("WORKSTATION_NO_RESUME=1")
    )
      throw new Error();
    const listeners = execFileSync(
      "ss",
      ["-Hlnpt", "sport", "=", `:${state.port}`],
      { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: 2000 },
    );
    if (
      !listeners
        .split("\n")
        .some(
          (line) =>
            line.trim().split(/\s+/)[3] === `127.0.0.1:${state.port}` &&
            line.includes(`pid=${state.pid},`),
        )
    )
      throw new Error();
    return origin;
  } catch {
    throw new Error(
      "No verified managed preview is listening for this home. Start it with preview.ts start.",
    );
  }
}

/** Workstation uses hash routes at /. Never accept an absolute URL, API path or sign-in path. */
export function pageAt(origin: string, route: string): URL {
  if (!/^\/(?:#\/[^\s\\]*)?$/.test(route))
    throw new Error("Use / or a Workstation hash route such as /#/gallery.");
  return new URL(route, origin);
}

/** Make a direct loopback request, without following redirects or using an environment proxy. */
function direct(
  url: string | URL,
  method: string,
  headers: Record<string, string>,
) {
  return new Promise<IncomingMessage>((done, fail) => {
    request(
      url,
      { method, headers, agent: false, signal: AbortSignal.timeout(5000) },
      done,
    )
      .on("error", fail)
      .end();
  });
}

async function previewSession(
  verify: () => string,
  home: string,
): Promise<string> {
  const origin = verify();
  const tokenFile = join(home, "core", "token");
  if (realpathSync(tokenFile) !== tokenFile)
    throw new Error("The preview token must be inside its own home.");
  const token = readFileSync(tokenFile, "utf8").trim();
  try {
    const link = await direct(`${origin}/api/login-links`, "POST", {
      authorization: `Bearer ${token}`,
    });
    if (link.statusCode !== 200) {
      link.resume();
      throw new Error();
    }
    const url = new URL(((await json(link)) as { url: string }).url);
    if (
      url.origin !== origin ||
      url.pathname !== "/login" ||
      url.username ||
      url.password
    )
      throw new Error();
    verify();
    const login = await direct(url, "GET", {
      "user-agent": "Workstation preview screenshot",
    });
    login.resume();
    const cookie = login.headers["set-cookie"]?.[0]?.split(";")[0];
    if (
      login.statusCode !== 303 ||
      login.headers.location !== "/" ||
      !cookie?.includes("=")
    )
      throw new Error();
    return cookie;
  } catch {
    // Neither the owner token nor the one-time code belongs in command arguments, errors or output.
    throw new Error("Could not sign in to the verified managed preview.");
  }
}

/** Chromium has no direct route to any Core: all its HTTP traffic goes through this preview-only proxy. */
async function previewProxy(verify: () => string) {
  const origin = verify();
  const proxy = createServer((req, res) => {
    let url: URL;
    try {
      url = new URL(req.url ?? "");
      if (
        !["GET", "HEAD"].includes(req.method ?? "") ||
        url.origin !== origin ||
        url.origin !== verify() ||
        url.username ||
        url.password ||
        url.pathname === "/login"
      )
        throw new Error();
    } catch {
      res.writeHead(403).end();
      return;
    }
    const upstream = request(
      url,
      { method: req.method, headers: req.headers, agent: false },
      (response) => {
        res.writeHead(response.statusCode ?? 502, response.headers);
        response.pipe(res);
      },
    );
    upstream.on("error", () => {
      if (!res.headersSent) res.writeHead(502);
      res.end();
    });
    res.on("close", () => upstream.destroy());
    upstream.end();
  });
  // No CONNECT or Upgrade handler: Chromium cannot tunnel non-preview traffic.
  await new Promise<void>((done, fail) => {
    proxy.once("error", fail);
    proxy.listen(0, "127.0.0.1", done);
  });
  return proxy;
}

async function capture(
  verify: () => string,
  page: URL,
  cookie: string,
  width: number,
  height: number,
  theme: "light" | "dark",
): Promise<Buffer> {
  const proxy = await previewProxy(verify);
  const profile = mkdtempSync(join(tmpdir(), "ws-screenshot-"));
  const proxyPort = (proxy.address() as AddressInfo).port;
  // CDP stays on anonymous pipes. Chromium never receives the owner token or login URL.
  const browser = spawn(
    "chromium",
    [
      "--headless",
      "--remote-debugging-pipe",
      `--proxy-server=http://127.0.0.1:${proxyPort}`,
      "--proxy-bypass-list=<-loopback>",
      "--disable-quic",
      `--user-data-dir=${profile}`,
      "--disable-background-networking",
      "--no-first-run",
      "--no-default-browser-check",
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
  const closed = new Promise<void>((done) =>
    browser.once("close", () => done()),
  );
  const input = browser.stdio[3] as Writable;
  const output = browser.stdio[4] as Readable;
  addAbortSignal(AbortSignal.timeout(20_000), output);
  // Commands here are sequential. Ignore unsolicited CDP events while waiting for each command's response.
  async function* messages() {
    let buffer = "";
    for await (const chunk of output.setEncoding("utf8")) {
      buffer += chunk;
      const frames = buffer.split("\0");
      buffer = frames.pop() ?? "";
      for (const frame of frames) yield JSON.parse(frame);
    }
  }
  const frames = messages();
  let id = 0;
  let session: string | undefined;
  input.on("error", (error) => output.destroy(error));
  browser.on("error", (error) => output.destroy(error));
  async function send<T = unknown>(
    method: string,
    params: object = {},
  ): Promise<T> {
    const request = ++id;
    input.write(
      `${JSON.stringify({ id: request, method, params, sessionId: session })}\0`,
    );
    for (;;) {
      const response = await frames.next().catch(() => {
        throw new Error("Chromium exited or the capture timed out.");
      });
      if (response.done)
        throw new Error("Chromium exited before capturing the page.");
      if (response.value.id !== request) continue;
      if (response.value.error !== undefined)
        throw new Error(`Chromium could not ${method}.`);
      return response.value.result as T;
    }
  }
  try {
    const { targetId } = await send<{ targetId: string }>(
      "Target.createTarget",
      { url: "about:blank" },
    );
    ({ sessionId: session } = await send<{ sessionId: string }>(
      "Target.attachToTarget",
      { targetId, flatten: true },
    ));
    const equal = cookie.indexOf("=");
    const { success } = await send<{ success: boolean }>("Network.setCookie", {
      url: page.origin,
      name: cookie.slice(0, equal),
      value: cookie.slice(equal + 1),
      httpOnly: true,
      sameSite: "Strict",
    });
    if (!success)
      throw new Error("Chromium could not use the preview session.");
    await send("Emulation.setDeviceMetricsOverride", {
      width,
      height,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await send("Emulation.setEmulatedMedia", {
      features: [{ name: "prefers-color-scheme", value: theme }],
    });
    const preferences = JSON.stringify({
      values: { "appearance.theme": theme },
      keybindings: [],
    });
    await send("Page.addScriptToEvaluateOnNewDocument", {
      source: `if (location.origin === ${JSON.stringify(page.origin)}) localStorage.setItem("workstation.client", ${JSON.stringify(preferences)});`,
    });
    verify();
    const { errorText } = await send<{ errorText?: string }>("Page.navigate", {
      url: page.href,
    });
    if (errorText !== undefined)
      throw new Error("Chromium could not open the preview route.");
    // Wait for the themed workbench to render. Its event stream stays open, so network-idle is not a useful signal.
    for (;;) {
      const { result } = await send<{ result: { value?: boolean } }>(
        "Runtime.evaluate",
        {
          expression: `location.origin === ${JSON.stringify(page.origin)} && document.readyState === "complete" && document.fonts.status === "loaded" && document.documentElement.style.colorScheme === ${JSON.stringify(theme)} && !!document.querySelector("main.flex")`,
          returnByValue: true,
        },
      );
      if (result.value) break;
      await delay(100);
    }
    // Let Workstation's hash navigation and entry transitions settle before capturing.
    await delay(700);
    const { result } = await send<{
      result: { value?: { href: string; onboarding: boolean } };
    }>("Runtime.evaluate", {
      expression: `({ href: location.href, onboarding: !!document.querySelector("[data-onboarding-body]") })`,
      returnByValue: true,
    });
    if (page.hash && result.value?.onboarding)
      throw new Error(
        "First-run setup covers this route in the preview. Finish or skip setup there, or capture /.",
      );
    const href = result.value?.href;
    if (
      href === undefined ||
      new URL(href).origin !== page.origin ||
      (page.hash && new URL(href).hash !== page.hash)
    )
      throw new Error(
        "Workstation did not stay on the requested preview route.",
      );
    const png = await send<{ data: string }>("Page.captureScreenshot", {
      format: "png",
    });
    return Buffer.from(png.data, "base64");
  } finally {
    browser.kill();
    await closed;
    proxy.close();
    proxy.closeAllConnections();
    rmSync(profile, { recursive: true, force: true });
  }
}

export async function screenshot(
  home: string,
  state: PreviewState | undefined,
  options: {
    route?: string;
    width?: string;
    height?: string;
    theme?: string;
    out?: string;
  },
): Promise<string> {
  const verify = () => verifiedPreview(home, state);
  const page = pageAt(verify(), options.route ?? "/");
  const width = Number(options.width ?? 1440);
  const height = Number(options.height ?? 900);
  if (![width, height].every((n) => Number.isInteger(n) && n >= 1 && n <= 4096))
    throw new Error(
      "Width and height must be whole pixels between 1 and 4096.",
    );
  const theme = options.theme ?? "light";
  if (theme !== "dark" && theme !== "light")
    throw new Error("Theme must be light or dark.");
  if (!options.out?.endsWith(".png"))
    throw new Error("Give --out a new .png path.");
  const out = resolve(options.out);
  if (existsSync(out)) throw new Error("The screenshot output already exists.");
  try {
    execFileSync("chromium", ["--version"], { stdio: "ignore", timeout: 5000 });
  } catch {
    throw new Error(
      "Screenshots need Chromium on PATH; nothing was installed.",
    );
  }
  const cookie = await previewSession(verify, home);
  try {
    const png = await capture(verify, page, cookie, width, height, theme);
    writeFileSync(out, png, { mode: 0o600, flag: "wx" });
    return out;
  } finally {
    // Don't leave a usable preview session behind. If the preview disappeared, don't send its cookie elsewhere.
    await (async () => {
      (await direct(`${verify()}/api/logout`, "POST", { cookie })).resume();
    })().catch(() => {});
  }
}
