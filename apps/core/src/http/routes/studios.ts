// Studios: the list and switches, and each one's screens, routes and stream (studios/host.ts).

import {
  SetStudio,
  SetStudioFolders,
  SetStudioSettings,
  type StudioProblems,
} from "@workstation/protocol";
import { RequestError } from "../../shared/errors.ts";
import type { StudioHost } from "../../studios/host.ts";
import type { HttpOptions } from "../handler.ts";
import { type Api, type Call, have, SENT } from "../router.ts";
import { readJson } from "../wire.ts";

export function studiosRoutes({ on, streams, options }: Api): void {
  const studios = () => have(options.studios, "Studios");
  on("GET", "/api/studios", () => studios().list());
  on("PUT", "/api/studio-folders", async (c) =>
    studios().setFolders((await c.body(SetStudioFolders)).folders),
  );
  on("GET", "/api/studios/:id", (_, id) => studios().get(id));
  on("PUT", "/api/studios/:id", async (c, id) =>
    studios().setEnabled(id, (await c.body(SetStudio)).enabled),
  );
  on("PUT", "/api/studios/:id/settings", async (c, id) =>
    studios().set(id, (await c.body(SetStudioSettings)).settings),
  );
  on("POST", "/api/studios/:id/reload", (_, id) => studios().reload(id));
  on(
    "GET",
    "/api/studios/:id/problems",
    (_, id) =>
      ({ problems: [...studios().problems(id)] }) satisfies StudioProblems,
  );
  on("GET", "/api/studios/:id/web.js", (c, id) =>
    c.send("text/javascript; charset=utf-8", studios().webCode(id)),
  );
  on("GET", "/api/studios/:id/web.css", (c, id) =>
    c.send("text/css; charset=utf-8", studios().webStyles(id)),
  );
  on("GET", "/api/studios/:id/stream", (c, id) => {
    const host = studios();
    host.get(id);
    const stream = streams.open(c.req, c.res, c.session.id);
    stream.onClose(host.follow(id, (event) => stream.send(event.kind, event)));
    return SENT;
  });
}

/** A studio's own routes, whatever paths it declared. */
export async function studioCall(
  options: HttpOptions,
  call: Call,
  id: string,
  path: string,
): ReturnType<StudioHost["call"]> {
  const { method = "GET", headers } = call.req;
  if (
    method !== "GET" &&
    method !== "POST" &&
    method !== "PUT" &&
    method !== "DELETE"
  )
    throw new RequestError(
      405,
      "Studio routes take GET, POST, PUT and DELETE.",
    );
  const hasBody =
    (headers["content-type"] ?? "") !== "" && headers["content-length"] !== "0";
  return have(options.studios, "Studios").call(id, {
    method,
    path,
    query: Object.fromEntries(call.url.searchParams),
    body: method === "GET" || !hasBody ? undefined : await readJson(call.req),
  });
}
