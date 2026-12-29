// The files of the built web app.
import { readFile, stat } from "node:fs/promises";
import type { IncomingMessage, ServerResponse } from "node:http";
import { extname, join, normalize, sep } from "node:path";
import { FRAME_POLICY } from "./apart.ts";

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

export const WEB_OFF =
  "The browser version of Workstation is off. In a terminal: workstation web on";

export async function sendAppFile(
  dist: string | undefined,
  req: IncomingMessage,
  res: ServerResponse,
  url: URL,
  /** Whether the page itself may be shown; its files are nobody's secret. */
  mayOpen: () => boolean,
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
  if (path === join(dist, "index.html") && !mayOpen()) {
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
