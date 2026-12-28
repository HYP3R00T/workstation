// The addresses a studio's frame may reach, checked after the browser's own reading of them, so `..` leads nowhere.

/** What every studio and widget may read of Workstation itself. */
const READABLE = [
  "/api/about",
  "/api/activity",
  "/api/agenda",
  "/api/git/activity",
  "/api/github/issues",
  "/api/github/pulls",
  "/api/machine",
  "/api/projects/:id/github",
  "/api/projects/:id/repositories",
  "/api/schedules",
  "/api/studios",
  "/api/usage",
  "/api/usage/breakdown",
  "/api/usage/days",
  "/api/usage/subscriptions",
  "/api/workspace",
].map((path) => new RegExp(`^${path.replace(":id", "[^/]+")}$`));

const read = (path: string) => new URL(path, "http://core.invalid");

/** The address of one of the studio's own routes. */
export function studioPath(id: string, path: string): string {
  const root = `/api/studios/${id}/api/`;
  const { pathname, search, origin } = read(
    `${root}${path.replace(/^\/+/, "")}`,
  );
  if (origin !== "http://core.invalid" || !pathname.startsWith(root))
    throw new Error(`"${path}" is not one of the studio's routes.`);
  return pathname + search;
}

export function readable(path: string): string {
  const { pathname, search, origin } = read(path);
  if (
    origin !== "http://core.invalid" ||
    !READABLE.some((one) => one.test(pathname))
  )
    throw new Error(`This cannot read "${path}".`);
  return pathname + search;
}

/** Whether an address stands whole in what a widget was given: it opens those, and none it put together itself. */
export const leadsOut = (address: string, known: readonly string[]): boolean =>
  /^https?:\/\//.test(address) &&
  known.some((text) => text.includes(JSON.stringify(address)));
