// Artifacts: the pages agents made to look at (apps/artifacts/artifacts.ts). The list comes with the app's stream.

import { KeepArtifact } from "@workstation/protocol";
import { type Api, SENT } from "../router.ts";
import { sendMedia } from "./files.ts";

export function artifactsRoutes({ on, options }: Api): void {
  const { artifacts } = options;
  on("GET", "/api/artifacts", () => artifacts.list());
  on("GET", "/api/artifacts/:id/pages/:n", async (c, id, n) =>
    c.sendApart(await artifacts.page(id, n, c.flag("dark")), true, true),
  );
  on("GET", "/api/artifacts/:id/pictures/:n", async (c, id, n) => {
    await sendMedia(c.req, c.res, artifacts.picture(id, n));
    return SENT;
  });
  on("GET", "/api/artifacts/:id/pdf/:n", async (c, id, n) =>
    c.send("application/pdf", await artifacts.pdf(id, n)),
  );
  on("PUT", "/api/artifacts/:id", async (c, id) =>
    artifacts.keep(id, (await c.body(KeepArtifact)).kept),
  );
  on("POST", "/api/artifacts/:id/restore/:n", (_, id, n) =>
    artifacts.restore(id, n),
  );
  on("DELETE", "/api/artifacts/:id", (_, id) => artifacts.remove(id));
}
