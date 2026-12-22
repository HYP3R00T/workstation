// Takes a PNG of the managed preview. What keeps it off the owner's running Core: the address is the loopback port in
// the preview's own preview.json, the live port is refused, and sign-in uses the preview's own owner token
// (`core/token` is not copied into the snapshot), which the live Core does not accept.
import { readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { withPage } from "../apps/core/src/machine/chromium.ts";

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

function capture(page: URL, login: string, size: number[], theme: string) {
  const [width = 0, height = 0] = size;
  return withPage({ width, height, timeoutMs: 60_000 }, async (browser) => {
    const prefs = { values: { "appearance.theme": theme }, keybindings: [] };
    const store = `localStorage.setItem('workstation.client', ${JSON.stringify(JSON.stringify(prefs))})`;
    const loaded = `document.readyState === 'complete' && document.fonts.status === 'loaded' && !!document.querySelector('main.flex')`;
    const settle = async (expression: string) => {
      if (!(await browser.until(expression, 20_000)))
        throw new Error("The preview page did not finish loading.");
    };
    // The login link sets the session cookie in this profile and lands on /. Then set the theme and load the
    // route as a new document, so the app reads it.
    await browser.open(login);
    await settle(loaded);
    await browser.run(store);
    await browser.open(page.href);
    await settle(
      `${loaded} && document.documentElement.style.colorScheme === ${JSON.stringify(theme)}`,
    );
    await delay(700);
    const landed = new URL(await browser.run<string>("location.href"));
    if (
      landed.origin !== page.origin ||
      (page.hash && landed.hash !== page.hash)
    )
      throw new Error(
        "Workstation did not stay on the requested preview route.",
      );
    if (
      page.hash &&
      (await browser.run("!!document.querySelector('[data-onboarding-body]')"))
    )
      throw new Error("Finish or skip preview setup, or capture /.");
    const png = await browser.picture();
    await browser.run(
      "fetch('/api/logout', { method: 'POST' }).then(() => true, () => false)",
    );
    return Buffer.from(png, "base64");
  });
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
