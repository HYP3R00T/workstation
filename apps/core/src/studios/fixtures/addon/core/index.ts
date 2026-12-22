// The test add-on's Core part: a route that shows the settings it was given.
import type { StudioContext } from "@workstation/studio-api";

export default function activate(ctx: StudioContext) {
  let changes = 0;
  ctx.settings.onChange(() => {
    changes += 1;
  });
  ctx.routes.get("/settings", () => ({
    size: ctx.settings.get("size"),
    sheets: ctx.settings.get("sheets") ?? null,
    key: ctx.settings.get("apiKey") ?? null,
    changes,
  }));
}
