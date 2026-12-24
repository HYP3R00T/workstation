// What the app may be started with: what the command `workstation desktop open` passes on, and nothing else. A switch of
// Chromium's among them, such as one that opens a debugging port, ends the app before it starts.

/** Where to open: a page in the app, and which Workstation on this computer when it is not the owner's own. */
export type Place = {
  route?: string;
  address?: string;
  /** The path of a link to it that signs in once: only from the owner's own page (previewIn), never an argument. */
  entry?: string;
};

export const ROUTE = /^\/(?![/\\])/;

export function placeFrom(args: readonly string[]): Place {
  const place: Place = {};
  for (const arg of args) {
    if (arg === "--open") continue;
    const [, name, value = ""] = /^--(route|address)=(.*)$/s.exec(arg) ?? [];
    if (name === "route" && ROUTE.test(value)) place.route = value;
    else if (name === "address" && isHere(value))
      place.address = new URL(value).origin;
    else throw new Error(`The desktop app does not take ${arg}.`);
  }
  return place;
}

/** Whether this is an address on this computer at all. Which of those are Workstations, `status` says. */
const isHere = (address: string): boolean => {
  if (!URL.canParse(address)) return false;
  const { protocol, hostname, username } = new URL(address);
  return (
    protocol === "http:" &&
    username === "" &&
    // Browsers find every such name on this computer, and Core gives previews one of their own.
    (hostname === "127.0.0.1" || hostname.endsWith(".localhost"))
  );
};

/** A changed page on the owner's own Core has this name; a whole copy of Workstation the other. */
const PAGE = /^p[a-z0-9]{12}\.localhost$/;
const COPY = "preview.localhost";

/** Where a page's own code is, when the address shows it in a frame. */
export function frameOf(address: string): string | undefined {
  const { hostname, port } = new URL(address);
  return PAGE.test(hostname) ? `http://page.${hostname}:${port}` : undefined;
}

/** The preview that a link in the owner's page opens, or undefined for any other link. */
export function previewIn(url: string): Place | undefined {
  if (!isHere(url)) return undefined;
  const { hostname, origin, pathname, search } = new URL(url);
  return PAGE.test(hostname) || hostname === COPY
    ? { address: origin, entry: `${pathname}${search}` }
    : undefined;
}

/** The same from the app that was started second, which another program could imitate. */
export function placeOf(said: unknown): Place {
  const { route, address } = (said ?? {}) as Record<string, unknown>;
  try {
    return placeFrom([
      ...(typeof route === "string" ? [`--route=${route}`] : []),
      ...(typeof address === "string" ? [`--address=${address}`] : []),
    ]);
  } catch {
    return {};
  }
}

/** The page of a Workstation that shows a route. The page keeps its places after the #. */
export const pageAt = (origin: string, route?: string): string =>
  route === undefined ? `${origin}/` : `${origin}/#${route}`;
