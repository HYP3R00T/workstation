// A studio's routes: paths with parts that may be anything, such as `/items/:id`, or `/files/*` for all below.
import type {
  RouteHandler,
  StudioRequest,
  StudioResponse,
} from "@workstation/studio-api";

type Route = { method: string; parts: string[]; handler: RouteHandler };

const partsOf = (path: string): string[] =>
  path.split("/").filter((part) => part !== "");

/** What the path gives the route's named parts; undefined when it is another path. */
function match(
  parts: string[],
  path: string[],
): Record<string, string> | undefined {
  const params: Record<string, string> = {};
  for (const [at, part] of parts.entries()) {
    if (part === "*") return { ...params, "*": path.slice(at).join("/") };
    const here = path[at];
    if (here === undefined) return undefined;
    if (part.startsWith(":")) params[part.slice(1)] = here;
    else if (part !== here) return undefined;
  }
  return path.length === parts.length ? params : undefined;
}

export class Routes {
  readonly #routes: Route[] = [];

  /** The last one registered for a path is the one, as before. */
  add(
    method: StudioRequest["method"],
    path: string,
    handler: RouteHandler,
  ): void {
    this.#routes.unshift({ method, parts: partsOf(path), handler });
  }

  find(
    method: string,
    path: string,
  ): { handler: RouteHandler; params: Record<string, string> } | undefined {
    let parts: string[];
    try {
      parts = partsOf(path).map(decodeURIComponent);
    } catch {
      return undefined;
    }
    let best: { route: Route; params: Record<string, string> } | undefined;
    for (const route of this.#routes) {
      if (route.method !== method) continue;
      const params = match(route.parts, parts);
      // `/items/new` before `/items/:id`.
      if (
        params !== undefined &&
        (best === undefined ||
          Object.keys(params).length < Object.keys(best.params).length)
      )
        best = { route, params };
    }
    return best && { handler: best.route.handler, params: best.params };
  }
}

/** What a studio's route gives back, as a status and a body: one that says no status is a body. */
export function answerOf(response: StudioResponse): {
  status: number;
  body: unknown;
} {
  if (
    response !== null &&
    typeof response === "object" &&
    !Array.isArray(response) &&
    typeof (response as { status?: unknown }).status === "number" &&
    Object.keys(response).every((key) => key === "status" || key === "body")
  ) {
    const { status, body } = response as { status: number; body?: unknown };
    return { status, body: body ?? null };
  }
  return { status: 200, body: response ?? null };
}
