// Where Core is reached: the address and ports it listens on, and the names it answers to. All of it is here, and
// http/listen.ts goes by it. Only this computer reaches it.
export const HOST = "127.0.0.1";
export const NAMES = [HOST, "localhost"];
export const DEFAULT_PORT = 7431;
/** The page's own port: the web dev server's in development, and a second one of the live copy's Core. */
export const PAGE_PORT = 5173;

export const originAt = (port: number): string => `http://${HOST}:${port}`;
