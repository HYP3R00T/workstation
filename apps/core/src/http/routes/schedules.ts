// Schedules.

import {
  CreateSchedule,
  ScheduleWhen,
  UpdateSchedule,
} from "@workstation/protocol";
import { z } from "zod";
import { type Api, created } from "../router.ts";

export function schedulesRoutes({ on, options }: Api): void {
  const { scheduler } = options;
  on("GET", "/api/schedules", () => ({ schedules: scheduler.list() }));
  on("POST", "/api/schedules/preview", async (c) => {
    const { when } = await c.body(z.object({ when: ScheduleWhen }));
    const nextAt = await scheduler.preview(when);
    return nextAt === undefined ? {} : { nextAt };
  });
  on(
    "POST",
    "/api/schedules",
    async (c) => scheduler.create(await c.body(CreateSchedule)),
    created,
  );
  on("POST", "/api/schedules/:id/run", (_, id) => scheduler.runNow(id));
  on("PATCH", "/api/schedules/:id", async (c, id) =>
    scheduler.update(id, await c.body(UpdateSchedule)),
  );
  on("DELETE", "/api/schedules/:id", async (_, id) => {
    await scheduler.remove(id);
  });
}
