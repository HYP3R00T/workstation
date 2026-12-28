// What a page in the app may reach and ask for: its own Workstation and nothing else. The page is the owner's, but it
// shows what agents write, and here a mistake in it would have the owner's sign-in.
import { type Session, shell, type WebContents } from "electron";
import { isOutside, mayLoad } from "./reach.ts";

/** What the page uses: the notifications of Preferences, copying, dictation and keeping the screen on. */
const ALLOWED = new Set([
  "notifications",
  "clipboard-sanitized-write",
  "fullscreen",
  "screen-wake-lock",
]);

/** The page in every frame of a studio (apps/web, features/apps/studios/frame.ts). */
const STUDIO_FRAME = "/studio-frame.html";

export function openOutside(url: string): void {
  if (isOutside(url)) void shell.openExternal(url);
}

/** An address of this computer where nothing answers. */
const NOWHERE = "http://127.0.0.1:1/";

/**
 * Before there is a page: Chromium gets a dictionary with the first page that could need one, whatever the owner chose,
 * and it does not go through the requests that are refused here. spelling.ts lets it, once the owner wants it.
 */
function holdDictionaries(session: Session): void {
  session.setSpellCheckerDictionaryDownloadURL(NOWHERE);
  session.setSpellCheckerEnabled(false);
}

/**
 * Holds a session to the owner's Workstation, whose address `origin` gives once it is known. `isOwn` is for one of the
 * app's own small pages, which needs none of what Workstation's page may ask for.
 */
export function guardSession(
  session: Session,
  origin: () => string | undefined,
  own: string,
  isOwn = false,
): void {
  holdDictionaries(session);
  session.webRequest.onBeforeRequest((details, answer) =>
    answer({
      cancel: !mayLoad(details.url, origin(), own),
    }),
  );
  if (isOwn) {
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
  // A frame may ask for one thing only: a studio's, to fill the screen. Chromium refuses a frame before it gets here
  // unless the app's page gave it `allow="fullscreen"`, which it gives studios' frames and no card's or widget's.
  const isStudio = (url: string) =>
    isPage(url) && new URL(url).pathname === STUDIO_FRAME;
  session.setPermissionRequestHandler((_page, what, answer, details) => {
    if (!details.isMainFrame)
      return answer(what === "fullscreen" && isStudio(details.requestingUrl));
    const audio =
      what === "media" &&
      "mediaTypes" in details &&
      details.mediaTypes?.every((type) => type === "audio") === true;
    answer(isPage(details.requestingUrl) && (ALLOWED.has(what) || audio));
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

/** Keeps a page at its Workstation; links to elsewhere open in the owner's browser. */
export function guardPage(
  page: WebContents,
  origin: () => string | undefined,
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
    openOutside(url);
    return { action: "deny" };
  });
  page.on("did-create-window", (window) =>
    guardPage(window.webContents, origin),
  );
}
