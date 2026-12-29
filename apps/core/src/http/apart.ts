// Pages Workstation did not write, shown in a frame of the app: a policy keeps them apart from it. Even with scripts
// they have an origin of their own, no network and no way to the app or its session.
import { SCROLLBARS } from "../base/shared/scrollbars.ts";

export const apartHeaders = (
  scripts: boolean,
  /** Its forms tell its own scripts what was filled in; they still send nothing. */
  forms = false,
): Record<string, string> => ({
  "x-frame-options": "SAMEORIGIN",
  // Also what a content policy does not hold: calls between browsers, and names that are looked up, in a browser that knows
  // this header (Chromium since 152).
  "connection-allowlist": "()",
  "x-dns-prefetch-control": "off",
  "content-security-policy": `${scripts ? "sandbox allow-scripts" : "sandbox"}${forms ? " allow-forms" : ""}; default-src 'none'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; media-src data: blob:; form-action 'none'; frame-ancestors 'self'${scripts ? "; script-src 'unsafe-inline'" : ""}`,
});

/** The same for the page a studio's screens run in: its own files come from the app, and nothing else reaches
 * out: `blob:` and `data:` are what the page itself holds. */
export const FRAME_POLICY =
  "sandbox allow-scripts allow-forms allow-downloads; default-src 'none'; connect-src blob: data:; script-src 'self' blob:; style-src 'self' 'unsafe-inline'; font-src 'self' data:; img-src 'self' data: blob:; media-src 'self' data: blob:; worker-src blob:; form-action 'none'; frame-ancestors 'self'";

/** An agent's piece of HTML as a page that looks at home in the chat. */
export const cardPage = (html: string, dark: boolean): string =>
  `<!doctype html><meta charset="utf-8"><style>:root{color-scheme:${dark ? "dark" : "light"}}${SCROLLBARS}body{margin:0;font:14px/1.5 system-ui,sans-serif;color:${dark ? "#efefef" : "#191919"}}</style>${html}`;
