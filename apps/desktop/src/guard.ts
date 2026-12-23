// What a page in the app may reach and ask for: its own Workstation and nothing else. The page is the owner's, but it
// shows what agents write, and here a mistake in it would have the owner's sign-in.
import { type Session, shell, type WebContents } from "electron";
import { frameOf, type Place, previewIn } from "./arguments.ts";
import { isOutside, mayLoad } from "./reach.ts";
import { holdDictionaries } from "./spelling.ts";

/** What the page uses: the notifications of Preferences, copying, dictation and keeping the screen on. */
const ALLOWED = new Set([
  "notifications",
  "clipboard-sanitized-write",
  "fullscreen",
  "screen-wake-lock",
]);

/** What a preview's own server has no say in. */
const HOLDS = new Set(["connection-allowlist", "x-dns-prefetch-control"]);

export function openOutside(url: string): void {
  if (isOutside(url)) void shell.openExternal(url);
}

/**
 * Holds a session to one Workstation, whose address `origin` gives once it is known. In a preview agents wrote the page,
 * so there it may ask for nothing: not the microphone, and not the full screen, where it would hide the app's bar.
 */
export function guardSession(
  session: Session,
  origin: () => string | undefined,
  own: string,
  isPreview: boolean,
): void {
  holdDictionaries(session);
  session.webRequest.onBeforeRequest((details, answer) =>
    answer({
      cancel: !mayLoad(
        details.url,
        origin(),
        own,
        isPreview ? frameOf(origin() ?? "http://none") : undefined,
      ),
    }),
  );
  if (isPreview) {
    session.setPermissionRequestHandler((_page, _what, answer) =>
      answer(false),
    );
    session.setPermissionCheckHandler(() => false);
    session.setDevicePermissionHandler(() => false);
    session.on("will-download", (event) => event.preventDefault());
    return;
  }
  const isPage = (url: string | undefined) =>
    url !== undefined && URL.canParse(url) && new URL(url).origin === origin();
  session.setPermissionRequestHandler((_page, what, answer, details) => {
    const audio =
      what === "media" &&
      "mediaTypes" in details &&
      details.mediaTypes?.every((type) => type === "audio") === true;
    answer(
      details.isMainFrame &&
        isPage(details.requestingUrl) &&
        (ALLOWED.has(what) || audio),
    );
  });
  session.setPermissionCheckHandler(
    (_page, what, from, details) =>
      isPage(from) &&
      details.isMainFrame &&
      (ALLOWED.has(what) ||
        (what === "media" && details.mediaType === "audio")),
  );
  session.setDevicePermissionHandler(() => false);
}

/**
 * Lets a preview's session connect to its own address and no other. The rules above see requests, and not the connections
 * a page has made by calls between browsers over TCP: all those go to a proxy, and there is none. A name it has looked up
 * goes round a proxy, and can carry away what the page read, so each answer also gets Chromium's own list of what its
 * page may reach. Has to be done before the page loads.
 */
export async function pinSession(
  session: Session,
  address: string,
): Promise<void> {
  const { host } = new URL(address);
  const frame = frameOf(address);
  const around =
    frame === undefined
      ? "(response-origin)"
      : `(response-origin "${frame}"); redirects=allow`;
  session.webRequest.onHeadersReceived((details, answer) => {
    const kept = Object.entries(details.responseHeaders ?? {}).filter(
      ([name]) => !HOLDS.has(name.toLowerCase()),
    );
    answer({
      responseHeaders: {
        ...Object.fromEntries(kept),
        "connection-allowlist": [
          details.resourceType === "mainFrame" ? around : "(response-origin)",
        ],
        "x-dns-prefetch-control": ["off"],
      },
    });
  });
  // One would answer in the place of the preview, without that list.
  session.webRequest.onBeforeSendHeaders((details, answer) =>
    answer({
      cancel: Object.keys(details.requestHeaders).some(
        (name) => name.toLowerCase() === "service-worker",
      ),
    }),
  );
  await session.setProxy({
    mode: "fixed_servers",
    proxyRules: "http://127.0.0.1:1",
    // Without the first, this computer's own addresses go round a proxy.
    proxyBypassRules: [
      "<-loopback>",
      host,
      ...(frame === undefined ? [] : [new URL(frame).host]),
    ].join(";"),
  });
}

/**
 * Keeps a preview at its Workstation, with no way out: an address the owner's browser opens can carry away what the page
 * read, and a second window would not have the app's bar.
 */
export function guardPreview(
  page: WebContents,
  origin: () => string | undefined,
): void {
  const stay = (event: { preventDefault(): void; url: string }) => {
    if (!URL.canParse(event.url) || new URL(event.url).origin !== origin())
      event.preventDefault();
  };
  page.on("will-navigate", stay);
  page.on("will-redirect", (event) => {
    if (event.isMainFrame) stay(event);
  });
  page.on("will-attach-webview", (event) => event.preventDefault());
  page.setWindowOpenHandler(() => ({ action: "deny" }));
  // Calls between browsers go round the session's rules.
  page.setWebRTCIPHandlingPolicy("disable_non_proxied_udp");
}

/** Keeps a page at its Workstation; links to elsewhere open in the owner's browser, and to a preview in the app. */
export function guardPage(
  page: WebContents,
  origin: () => string | undefined,
  onPreview: (place: Place) => void,
): void {
  const here = (url: string) =>
    URL.canParse(url) && new URL(url).origin === origin();
  const stay = (event: { preventDefault(): void }, url: string) => {
    if (here(url)) return;
    event.preventDefault();
    openOutside(url);
  };
  page.on("will-navigate", (event) => stay(event, event.url));
  page.on("will-redirect", (event) => {
    if (event.isMainFrame) stay(event, event.url);
  });
  page.on("will-attach-webview", (event) => event.preventDefault());
  page.setWindowOpenHandler(({ url }) => {
    // A picture of the owner's, for example, which only a window that is signed in can show.
    if (here(url))
      return {
        action: "allow",
        overrideBrowserWindowOptions: { autoHideMenuBar: true },
      };
    const preview = previewIn(url);
    if (preview === undefined) openOutside(url);
    else onPreview(preview);
    return { action: "deny" };
  });
  page.on("did-create-window", (window) =>
    guardPage(window.webContents, origin, onPreview),
  );
}
