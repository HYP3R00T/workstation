// Names that signing in goes by, and what a version is, written once for Core, the page and the desktop app. Without Zod, so that the desktop
// app can take them in without it.

/** The cookie of a sign-in. Another Core or another address on this computer puts its own ending after it. */
export const SESSION_COOKIE = "workstation_session";

/** The header a page sends its key in, with every change. */
export const PAGE_KEY = "x-workstation-page";

/** Where a page gives Core its key (`PageKey` in sign-in.ts). 409: another page has this sign-in. */
export const PAGE_KEY_PATH = "/api/session/page";

/** A version to show. What follows a `+` tells builds of one version apart. */
export const shownVersion = (version: string): string =>
  version.split("+")[0] ?? version;
