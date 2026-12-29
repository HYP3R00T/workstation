// Where Core is reached: the address and ports it listens on, and the names it answers to. All of it is here, and
// http/listen.ts goes by it. Only this computer reaches it.
export const HOST = "127.0.0.1";
export const NAMES = [HOST, "localhost"];
export const DEFAULT_PORT = 7431;
/** The page's own port: the web dev server's in development, and a second one of the installed Core. */
export const PAGE_PORT = 5173;

/** The one other devices reach on the owner's home network, while that is on (http/home-network.ts). */
export const HOME_PORT = 7443;

export const originAt = (port: number): string => `http://${HOST}:${port}`;

/**
 * The name Workstation Dev's page is opened by. A browser sends what it keeps for a name to every port, so by 127.0.0.1 it
 * would send Dev the sign-in of the installed one too.
 */
export const DEV_NAME = "dev.localhost";
