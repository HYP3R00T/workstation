// Schedules.

import {
  type Agenda,
  CreateSchedule,
  ScheduleWhen,
  UpdateSchedule,
} from "@workstation/protocol";
import { z } from "zod";
import { agendaOf } from "../../builtins/schedule/agenda.ts";
import { type Api, created } from "../router.ts";

export function schedulesRoutes({ on, options }: Api): void {
  const { scheduler, conversation, studios } = options;
  on("GET", "/api/schedules", () => ({ schedules: scheduler.list() }));
  on("GET", "/api/agenda", async (c) => {
    const { store } = conversation;
    return {
      items: agendaOf({
        schedules: scheduler.list(),
        projectOf: ({ where }) =>
          where.kind === "conversation"
            ? store.projectIdOf(where.conversationId)
            : conversation
                .workspace()
                .sections.find(({ id }) => id === where.sectionId)?.projectId,
        dates: (await studios?.dates()) ?? [],
        now: Date.now(),
        days: Math.min(c.count("days", 31), 31),
      }),
    } satisfies Agenda;
  });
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
