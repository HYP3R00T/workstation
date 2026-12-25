// Studios: the list and switches, and each one's screens and routes (studios/host.ts).

import { rm } from "node:fs/promises";
import { dirname, join } from "node:path";
import {
  AddOnList,
  DoStudioAction,
  InstallAddOn,
  LookAtLink,
  PutBackStudio,
  SetStudio,
  SetStudioFolders,
  SetStudioSettings,
  type StudioProblems,
  type StudioWeb,
  UndoStudio,
} from "@workstation/protocol";
import { staged } from "../../fence/guard.ts";
import { RequestError } from "../../shared/errors.ts";
import { given } from "../../shared/given.ts";
import type { StudioHost } from "../../studios/host.ts";
import { SeveralAddOns } from "../../studios/link.ts";
import type { HttpOptions } from "../handler.ts";
import { type Api, type Call, have } from "../router.ts";
import { readJson } from "../wire.ts";

export function studiosRoutes({ on, options }: Api): void {
  const studios = () => have(options.studios, "Studios");
  on("GET", "/api/studios", () => studios().list());
  on("PUT", "/api/studio-folders", async (c) => {
    await studios().folders.set((await c.body(SetStudioFolders)).folders);
    return studios().list();
  });
  on("POST", "/api/studio-folders/back", async (c) => {
    await studios().folders.putBack((await c.body(PutBackStudio)).folder);
    return studios().list();
  });
  on("POST", "/api/add-ons/look", async (c) =>
    studios()
      .addOns.look(await c.body(LookAtLink))
      .catch((error) => {
        if (error instanceof SeveralAddOns) return { choices: error.choices };
        throw error;
      }),
  );
  on("GET", "/api/add-ons", () => studios().addOns.list);
  on("PUT", "/api/add-ons", async (c) =>
    studios().addOns.setList(await c.body(AddOnList)),
  );
  on("POST", "/api/add-ons", async (c) =>
    studios().addOns.install((await c.body(InstallAddOn)).mark),
  );
  on("POST", "/api/studios/:id/update/look", async (_, id) => ({
    look: await studios().addOns.lookForUpdate(id),
  }));
  on("DELETE", "/api/studios/:id", (_, id) => studios().folders.remove(id));
  on("GET", "/api/studios/:id", (_, id) => studios().get(id));
  on("PUT", "/api/studios/:id", async (c, id) => {
    const { enabled, ...yes } = await c.body(SetStudio);
    return studios().setEnabled(id, enabled, given(yes));
  });
  on("PUT", "/api/studios/:id/settings", async (c, id) =>
    studios().set(id, (await c.body(SetStudioSettings)).settings, true),
  );
  on("POST", "/api/studios/:id/actions/:name", async (c, id, name) =>
    studios().act(id, name, (await c.body(DoStudioAction)).args),
  );
  on("POST", "/api/studios/:id/jobs/:n/stop", async (_, id, job) => {
    await studios().stopJob(String(id), Number(job));
  });
  on("GET", "/api/studios/:id/saves", async (_, id) => ({
    saves: await studios().saves(id),
  }));
  on("POST", "/api/studios/:id/saves/:n/back", async (_, id, save) => ({
    left: await studios().back(String(id), Number(save)),
  }));
  on("POST", "/api/studios/:id/undo", async (c, id) =>
    studios().undo(id, await c.body(UndoStudio)),
  );
  on("GET", "/api/studios/:id/share", async (_, id) => {
    const { look } = await studios().share(id);
    return look;
  });
  on("GET", "/api/studios/:id/share/:mark", async (c, id, mark) => {
    const { file = "" } = await studios().share(String(id), String(mark));
    try {
      return await c.sendFile(file);
    } finally {
      await rm(dirname(file), { recursive: true, force: true });
    }
  });
  on("GET", "/api/studios/:id/data", async (c, id) => {
    const file = await studios().packData(id);
    try {
      return await c.sendFile(file);
    } finally {
      await rm(dirname(file), { recursive: true, force: true });
    }
  });
  on("POST", "/api/studios/:id/data", async (c, id) => {
    studios().get(id);
    const folder = await staged("data");
    try {
      const file = join(folder, "data.tar.gz");
      await c.saveBody(file);
      return { old: await studios().takeData(id, file) };
    } finally {
      await rm(folder, { recursive: true, force: true });
    }
  });
  on("POST", "/api/studios/:id/open", async (_, id) => {
    await studios().open(id);
  });
  on("GET", "/api/studios/:id/widgets/:widget/page", async (c, id, widget) =>
    c.sendApart(
      await studios().widgetPage(String(id), String(widget), c.flag("dark")),
    ),
  );
  on("POST", "/api/studios/:id/reload", (_, id) => studios().reload(id));
  on(
    "GET",
    "/api/studios/:id/problems",
    (_, id) =>
      ({ problems: [...studios().problems(id)] }) satisfies StudioProblems,
  );
  // Never as a script a page could load: it runs only in a studio's frame.
  on(
    "GET",
    "/api/studios/:id/web",
    (_, id) =>
      ({
        ...studios().web(id),
        media: `/api/studio-media/${id}/${options.auth.mediaKey(id)}?path=`,
      }) satisfies StudioWeb,
  );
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
    method !== "PATCH" &&
    method !== "DELETE"
  )
    throw new RequestError(
      405,
      "Studio routes take GET, POST, PUT, PATCH and DELETE.",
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
