// Widgets: where they sit (widgets/host.ts).

import { ArrangeSurface } from "@workstation/protocol";
import type { Api } from "../router.ts";

export function widgetsRoutes({ on, options }: Api): void {
  const { widgets } = options;
  on("GET", "/api/widgets", () => widgets.state());
  on("PUT", "/api/surfaces", async (c) => {
    const { surface, layout } = await c.body(ArrangeSurface);
    await widgets.arrange(surface, layout);
  });
}
