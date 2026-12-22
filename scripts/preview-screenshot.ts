// Takes a PNG of the managed preview. What keeps it off the owner's running Core: the address is the loopback port in
// the preview's own preview.json, the live port is refused, and sign-in uses the preview's own owner token
// (`core/token` is not copied into the snapshot), which the live Core does not accept.
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { addAbortSignal, type Readable, type Writable } from "node:stream";
import { setTimeout as delay } from "node:timers/promises";

export const LIVE_CORE_PORT = 7431;
export type PreviewState = {
  pid: number;
  port: number;
  tree: string;
  startedAt: string;
};

export function pageAt(origin: string, route: string): URL {
  if (!/^\/(?:#\/[^\s\\]*)?$/.test(route))
    throw new Error("Use / or a Workstation hash route such as /#/gallery.");
  return new URL(route, origin);
}

/** A one-time login link from the preview, asked for with the preview's own token. */
async function loginLink(origin: string, home: string): Promise<string> {
  const token = readFileSync(join(home, "core", "token"), "utf8").trim();
  const reply = await fetch(`${origin}/api/login-links`, {
    method: "POST",
    headers: { authorization: `Bearer ${token}` },
    redirect: "error",
    signal: AbortSignal.timeout(5000),
  }).catch(() => undefined);
  const url = reply?.ok ? ((await reply.json()) as { url?: string }).url : "";
  if (!url?.startsWith(`${origin}/login?`))
    throw new Error("Could not sign in to the managed preview.");
  return url;
}

/** Headless Chromium in a throwaway profile, driven over the DevTools pipe. */
function chromium(profile: string) {
  const args = [
    "--headless",
    "--remote-debugging-pipe",
    `--user-data-dir=${profile}`,
    "--no-first-run",
    "--disable-background-networking",
    "about:blank",
  ];
  const browser = spawn("chromium", args, {
    stdio: ["ignore", "ignore", "ignore", "pipe", "pipe"],
    env: { ...process.env, XDG_CONFIG_HOME: profile, CHROMIUM_USER_FLAGS: "" },
  });
  const input = browser.stdio[3] as Writable;
  const output = (browser.stdio[4] as Readable).setEncoding("utf8");
  const closed = new Promise((done) => browser.once("close", done));
  browser.on("error", (error) => output.destroy(error));
  addAbortSignal(AbortSignal.timeout(60_000), output);
  // Replies are NUL-delimited JSON, interleaved with events.
  async function* messages() {
    let rest = "";
    for await (const chunk of output) {
      const frames = (rest + chunk).split("\0");
      rest = frames.pop() ?? "";
      for (const frame of frames) yield JSON.parse(frame);
    }
  }
  const frames = messages();
  let id = 0;
  return {
    async send(method: string, params = {}, sessionId?: string) {
      input.write(
        `${JSON.stringify({ id: ++id, method, params, sessionId })}\0`,
      );
      for (;;) {
        const { done, value } = await frames
          .next()
          .catch(() => ({ done: true, value: undefined }));
        if (done) throw new Error("Chromium exited or the capture timed out.");
        if (value.error) throw new Error(`Chromium could not ${method}.`);
        if (value.id === id) return value.result;
      }
    },
    close: () => browser.kill() && closed,
  };
}

async function capture(
  page: URL,
  login: string,
  size: number[],
  theme: string,
) {
  const profile = mkdtempSync(join(tmpdir(), "ws-screenshot-"));
  const browser = chromium(profile);
  try {
    const { targetId } = await browser.send("Target.createTarget", {
      url: "about:blank",
    });
    const { sessionId } = await browser.send("Target.attachToTarget", {
      targetId,
      flatten: true,
    });
    const send = (method: string, params: object = {}) =>
      browser.send(method, params, sessionId);
    const check = async (expression: string) =>
      (
        await send("Runtime.evaluate", {
          expression,
          returnByValue: true,
          awaitPromise: true,
        })
      ).result.value;
    const [width, height] = size;
    await send("Emulation.setDeviceMetricsOverride", {
      width,
      height,
      deviceScaleFactor: 1,
      mobile: false,
    });
    const prefs = { values: { "appearance.theme": theme }, keybindings: [] };
    const store = `localStorage.setItem('workstation.client', ${JSON.stringify(JSON.stringify(prefs))})`;
    const loaded = `document.readyState === 'complete' && document.fonts.status === 'loaded' && !!document.querySelector('main.flex')`;
    const settle = async (expression: string) => {
      for (let i = 0; !(await check(expression)); i++) {
        if (i > 200)
          throw new Error("The preview page did not finish loading.");
        await delay(100);
      }
    };
    // The login link sets the session cookie in this profile and lands on /. Then set the theme and load the
    // route as a new document, so the app reads it.
    await send("Page.navigate", { url: login });
    await settle(loaded);
    await check(store);
    await send("Page.navigate", { url: "about:blank" });
    await send("Page.navigate", { url: page.href });
    await settle(
      `${loaded} && document.documentElement.style.colorScheme === ${JSON.stringify(theme)}`,
    );
    await delay(700);
    const landed = new URL(await check("location.href"));
    if (
      landed.origin !== page.origin ||
      (page.hash && landed.hash !== page.hash)
    )
      throw new Error(
        "Workstation did not stay on the requested preview route.",
      );
    if (
      page.hash &&
      (await check("!!document.querySelector('[data-onboarding-body]')"))
    )
      throw new Error("Finish or skip preview setup, or capture /.");
    const { data } = await send("Page.captureScreenshot", { format: "png" });
    await check(
      "fetch('/api/logout', { method: 'POST' }).then(() => true, () => false)",
    );
    return Buffer.from(data, "base64");
  } finally {
    await browser.close();
    rmSync(profile, { recursive: true, force: true });
  }
}

export async function screenshot(
  home: string,
  state: PreviewState | undefined,
  options: Partial<
    Record<"route" | "width" | "height" | "theme" | "out", string>
  >,
): Promise<string> {
  const port = state?.port;
  if (port === LIVE_CORE_PORT)
    throw new Error("The live Core port is reserved.");
  if (!Number.isInteger(port) || !port || port < 1 || port > 65535)
    throw new Error("No managed preview is running. Run preview.ts start.");
  const page = pageAt(`http://127.0.0.1:${port}`, options.route ?? "/");
  const size = [Number(options.width ?? 1440), Number(options.height ?? 900)];
  if (size.some((n) => !Number.isInteger(n) || n < 1 || n > 4096))
    throw new Error(
      "Width and height must be whole pixels between 1 and 4096.",
    );
  const theme = options.theme ?? "light";
  if (theme !== "dark" && theme !== "light")
    throw new Error("Theme must be light or dark.");
  if (!options.out?.endsWith(".png"))
    throw new Error("Give --out a new .png path.");
  const out = resolve(options.out);
  const png = await capture(
    page,
    await loginLink(page.origin, home),
    size,
    theme,
  );
  writeFileSync(out, png, { mode: 0o600, flag: "wx" });
  return out;
}
