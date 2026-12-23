// Previews of changes to Workstation. Only the owner is here, never a preview's own page.
import {
  type PreviewLink,
  type PreviewList,
  StartPreview,
} from "@workstation/protocol";
import { type Api, have } from "../router.ts";

export function previewsRoutes({ on, options }: Api): void {
  const previews = () => have(options.previews, "Previews");
  on(
    "GET",
    "/api/previews",
    async () =>
      ({
        previews: previews().list(),
        folders: await previews().folders(),
      }) satisfies PreviewList,
  );
  on("GET", "/api/previews/:id", (_, id) => previews().get(id));
  on(
    "POST",
    "/api/previews",
    async (c) => {
      const { folder, kind } = await c.body(StartPreview);
      return previews().start(folder, kind, true);
    },
    202,
  );
  on(
    "POST",
    "/api/previews/:id/open",
    async (c, id) =>
      ({ url: await previews().link(id, c.session) }) satisfies PreviewLink,
  );
  on("DELETE", "/api/previews/:id", (_, id) => previews().stop(id));
}
