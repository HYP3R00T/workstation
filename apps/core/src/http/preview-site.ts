// The page of a preview: built from a folder that agents write in, and shown on the owner's real conversations. So it
// is treated as a stranger's page, and what it may do is decided here, by the sign-in it has:
//
// - It has a host of its own on Core's port. Browsers keep cookies and storage by host, so it gets no other sign-in of
//   Workstation's, and cannot disturb one.
// - It is shown in a frame of a page that Core writes. That page carries the mark, and the frame can go nowhere else,
//   so what it reads cannot be sent away as an address.
// - Its sign-in may only ask for what FOR_PREVIEWS lists. Every other route, also one made later, is refused.
//
// What it still can do is look like something it is not, which is why the mark stands outside it.
import type { IncomingMessage, ServerResponse } from "node:http";
import { RequestError } from "../shared/errors.ts";

/** All a preview may ask Core for: reading along and chatting. */
export const FOR_PREVIEWS: ReadonlySet<string> = new Set([
  "GET /api/session",
  "POST /api/session/page",
  "POST /api/client-errors",
  "GET /api/events",
  // Conversations.
  "GET /api/workspace",
  "GET /api/search",
  "GET /api/conversations/:n/messages",
  "GET /api/conversations/:n/messages/:n",
  "GET /api/conversations/:n/messages/:n/images/:n",
  "GET /api/conversations/:n/trace",
  "GET /api/conversations/:n/changes",
  "GET /api/conversations/:n/changes/turn",
  "GET /api/conversations/:n/changes/diff",
  "GET /api/conversations/:n/agents",
  "GET /api/conversations/:n/agent",
  "GET /api/agents/:n/messages",
  "GET /api/files",
  "GET /api/files/media",
  "POST /api/conversations",
  "POST /api/conversations/:n/messages",
  "POST /api/conversations/:n/stop",
  "DELETE /api/conversations/:n/queued/:n",
  // What the pages round them are drawn from.
  "GET /api/preferences",
  "GET /api/providers",
  "GET /api/schedules",
  "GET /api/skills",
  "GET /api/agent-defs",
  "GET /api/tools",
  "GET /api/studios",
  "GET /api/activity",
  "GET /api/learning",
  "GET /api/about",
  "GET /api/machine",
  "GET /api/usage",
  "GET /api/usage/breakdown",
  "GET /api/usage/days",
  "GET /api/usage/subscriptions",
  "GET /api/usage/spending",
]);

/** What it may show in a frame, where it cannot read it: pages agents wrote, held apart from every page round them. */
export const FRAMES_IN_PREVIEWS: ReadonlySet<string> = new Set([
  "GET /api/widgets/:name/page",
  "GET /api/conversations/:n/messages/:n/cards/:call",
]);

/** Refuses what a preview asks for, unless `route` names something that it may have. */
export function refuseInPreview(
  { method, headers }: IncomingMessage,
  route = "",
): void {
  if (FOR_PREVIEWS.has(route)) return;
  // The browser says what it is for; a page cannot.
  if (FRAMES_IN_PREVIEWS.has(route) && headers["sec-fetch-dest"] === "iframe")
    return;
  throw new RequestError(
    403,
    method === "GET"
      ? "A preview cannot show this."
      : "A preview only reads and chats. Do this in Workstation itself.",
  );
}

export const PREVIEW_COOKIE = "workstation_preview";

/** The address of a preview, with the mark, and the one of the page in it. */
export const previewOrigin = (id: string, port: string | number): string =>
  `http://${id}.localhost:${port}`;
export const pageOrigin = (id: string, port: string | number): string =>
  `http://page.${id}.localhost:${port}`;

/** Which preview a request's host names, and whether it is the page in it. */
export function previewHost(
  host: string | undefined,
): { id: string; page: boolean; port: string } | undefined {
  const [, page, id, port] =
    /^(page\.)?(p[a-z0-9]{12})\.localhost:(\d+)$/.exec(host ?? "") ?? [];
  return id === undefined || port === undefined
    ? undefined
    : { id, page: page !== undefined, port };
}

const plain = (text: string) =>
  text.replace(/[&<>"]/g, (char) => `&#${char.charCodeAt(0)};`);

const send = (
  res: ServerResponse,
  status: number,
  text: string,
  type = "text/plain",
) => {
  res.writeHead(status, {
    "content-type": `${type}; charset=utf-8`,
    "cache-control": "no-store",
  });
  res.end(text);
};

/**
 * Whether a browser is known not to keep a page to `Connection-Allowlist`, which Chromium has since version 152. In
 * others a page could send what it read out through calls between browsers. A page cannot change this first request.
 */
const cannotHold = (agent = "") =>
  agent.startsWith("Mozilla/") &&
  !(Number(/Chrome\/(\d+)/.exec(agent)?.[1]) >= 152);

/** The page round a preview: the mark, and the frame it stays in. */
export function sendAround(
  req: IncomingMessage,
  res: ServerResponse,
  { id, port, name }: { id: string; port: string; name: string },
): void {
  const url = new URL(req.url ?? "/", previewOrigin(id, port));
  if (req.method !== "GET" || url.pathname !== "/") {
    send(res, 404, "Not found.\n");
    return;
  }
  if (cannotHold(req.headers["user-agent"])) {
    send(
      res,
      403,
      "This browser cannot keep a preview to itself. Open it in the desktop app, or in Chrome or Chromium 152 or newer.\n",
    );
    return;
  }
  const code = /^[\w-]{20,80}$/.exec(url.searchParams.get("code") ?? "")?.[0];
  const inside = pageOrigin(id, port);
  res.setHeader(
    "connection-allowlist",
    `(response-origin "${inside}"); redirects=allow`,
  );
  res.setHeader(
    "content-security-policy",
    `default-src 'none'; style-src 'unsafe-inline'; frame-src ${inside}; frame-ancestors 'none'; base-uri 'none'; form-action 'none'`,
  );
  send(
    res,
    200,
    `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width">
<title>Preview: ${plain(name)}</title>
<style>
  :root { color-scheme: light dark }
  body { margin: 0; height: 100dvh; display: flex; flex-direction: column; font: 13px/1.4 system-ui, sans-serif }
  p { margin: 0; padding: 5px 12px; background: #f5b301; color: #1c1400 }
  iframe { flex: 1; border: 0; width: 100% }
</style>
<p><strong>Preview</strong> of ${plain(name)}. Never type a password or a key here.</p>
<iframe title="Preview" src="${inside}/${code === undefined ? "" : `login?code=${code}`}" sandbox="allow-scripts allow-same-origin allow-forms allow-modals"></iframe>
</html>
`,
    "text/html",
  );
}

/** Puts what holds the preview's own page in place. False when the request was answered: it was not for the frame. */
export function holdPage(
  req: IncomingMessage,
  res: ServerResponse,
  { id, port }: { id: string; port: string },
): boolean {
  const around = previewOrigin(id, port);
  res.removeHeader("x-frame-options");
  // Also what a content policy does not hold: calls between browsers, and pages opened ahead of time. Chromium's alone.
  res.setHeader("connection-allowlist", "(response-origin)");
  // An address that is looked up ahead of time leaves the computer too.
  res.setHeader("x-dns-prefetch-control", "off");
  res.setHeader(
    "content-security-policy",
    `default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob:; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors ${around}`,
  );
  // It would go on answering at this address after the preview.
  if (req.headers["service-worker"] !== undefined) {
    send(res, 403, "Not in a preview.\n");
    return false;
  }
  const into = req.headers["sec-fetch-dest"];
  const opensPage =
    req.headers["sec-fetch-mode"] === "navigate" ||
    /^(\/|\/login|\/index\.html)$/.test((req.url ?? "/").split("?")[0] ?? "/");
  if (!opensPage || into === "iframe") return true;
  // By itself, without the page round it, it could go anywhere.
  res.writeHead(303, { location: `${around}/`, "cache-control": "no-store" });
  res.end();
  return false;
}

/** Signs the frame in, once. Whatever an earlier page left at this address goes. */
export function sendPageIn(
  res: ServerResponse,
  session: string | undefined,
): void {
  res.writeHead(303, {
    location: "/",
    "cache-control": "no-store",
    ...(session === undefined
      ? {}
      : {
          "clear-site-data": '"storage"',
          "set-cookie": `${PREVIEW_COOKIE}=${session}; HttpOnly; SameSite=Strict; Path=/`,
        }),
  });
  res.end();
}
