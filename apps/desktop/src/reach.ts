// Which addresses a page in the app may load, and which go to the owner's browser. guard.ts holds the pages to it.

/** Whether a request may leave: to `origin` or the `frame` in it, or to what is in the page or in the app itself. */
export function mayLoad(
  url: string,
  origin: string | undefined,
  own: string,
  frame?: string,
): boolean {
  if (!URL.canParse(url)) return false;
  const { protocol, host, origin: from } = new URL(url);
  if (protocol === "data:") return true;
  if (origin === undefined) return isOwn(url, own);
  if (frame !== undefined && mayLoad(url, frame, own)) return true;
  if (protocol === "blob:") return from === origin || from === "null";
  if (protocol === "ws:") return `http://${host}` === origin;
  return from === origin || isOwn(url, own);
}

/** Whether this is one of the app's own files, which are in the folder `own`. */
const isOwn = (url: string, own: string) =>
  url.startsWith(own) && !/%2e|\.\./i.test(url);

/** Whether the owner's browser or mail program takes this link. */
export const isOutside = (url: string): boolean =>
  URL.canParse(url) &&
  ["https:", "http:", "mailto:"].includes(new URL(url).protocol);
