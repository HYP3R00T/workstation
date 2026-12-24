// Widgets: where they sit, and the owner's own ones (widgets/host.ts).

import {
  AllowRefresh,
  ArrangeSurface,
  WidgetAnswer,
} from "@workstation/protocol";
import { widgetPage } from "../../widgets/page.ts";
import type { Api } from "../router.ts";

export function widgetsRoutes({ on, options }: Api): void {
  const { widgets } = options;
  on("GET", "/api/widgets", () => widgets.state());
  on("PUT", "/api/surfaces", async (c) => {
    const { surface, layout } = await c.body(ArrangeSurface);
    await widgets.arrange(surface, layout);
  });
  on("GET", "/api/widgets/:name/page", (c, name) =>
    c.sendApart(
      widgetPage(
        widgets.own.get(name).file.html,
        c.flag("dark"),
        // A preview's page could read it by code of its own.
        c.session.preview === undefined,
      ),
    ),
  );
  on("POST", "/api/widgets/:name/answer", async (c, name) =>
    widgets.answer(name, (await c.body(WidgetAnswer)).value),
  );
  on("PUT", "/api/widgets/:name/refresh", async (c, name) => {
    const { on, hash } = await c.body(AllowRefresh);
    await widgets.own.allow(name, on, hash);
  });
  on("POST", "/api/widgets/:name/original", (_, name) =>
    widgets.own.original(name),
  );
  on("DELETE", "/api/widgets/:name", (_, name) => widgets.own.remove(name));
}
