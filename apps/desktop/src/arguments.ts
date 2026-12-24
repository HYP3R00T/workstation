// What the app may be started with: what the command `workstation desktop open` passes on, and nothing else. A switch of
// Chromium's among them, such as one that opens a debugging port, ends the app before it starts.

/** Where to open: a page in the app. */
export type Place = { route?: string };

export const ROUTE = /^\/(?![/\\])/;

export function placeFrom(args: readonly string[]): Place {
  const place: Place = {};
  for (const arg of args) {
    if (arg === "--open") continue;
    const [, value = ""] = /^--route=(.*)$/s.exec(arg) ?? [];
    if (!ROUTE.test(value))
      throw new Error(`The desktop app does not take ${arg}.`);
    place.route = value;
  }
  return place;
}

/** The same from the app that was started second, which another program could imitate. */
export function placeOf(said: unknown): Place {
  const { route } = (said ?? {}) as Record<string, unknown>;
  return typeof route === "string" && ROUTE.test(route) ? { route } : {};
}

/** The page of a Workstation that shows a route. The page keeps its places after the #. */
export const pageAt = (origin: string, route?: string): string =>
  route === undefined ? `${origin}/` : `${origin}/#${route}`;
