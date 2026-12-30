// The schedules Core keeps, read now and every so often (they change when a schedule fires or an agent makes one),
// and the calls that change them.

import type {
  CreateSchedule,
  Schedule,
  SetAgentSchedule,
  UpdateSchedule,
} from "@workstation/protocol";
import { useCallback } from "react";
import { call } from "@/lib/api.ts";
import { useFetched } from "@/lib/use-fetched.ts";
import type { ScheduleRequest } from "./form.ts";

const REFRESH_MS = 15_000;

export function useSchedules() {
  const { value, failed, reload } = useFetched<{ schedules: Schedule[] }>(
    "/api/schedules",
    REFRESH_MS,
  );
  const act = useCallback(
    async (method: string, path: string, body?: unknown) => {
      const error = await call(method, path, body);
      reload();
      return error;
    },
    [reload],
  );
  return {
    schedules: value?.schedules,
    problem: failed ? "Could not read the schedules." : undefined,
    create: ({ ends, ...input }: ScheduleRequest) =>
      act("POST", "/api/schedules", {
        ...input,
        ...(ends === null ? {} : { ends }),
      } satisfies CreateSchedule),
    /** Starts an agent for Athena, by this schedule in place of the one it had. */
    startAgent: (
      name: string,
      { prompt, when, missed, ends }: ScheduleRequest,
    ) =>
      act("PUT", "/api/agent-defs/schedule", {
        name,
        prompt,
        when,
        missed,
        ...(ends === null ? {} : { ends }),
      } satisfies SetAgentSchedule),
    update: (id: string, patch: UpdateSchedule) =>
      act("PATCH", `/api/schedules/${id}`, patch),
    remove: (id: string) => act("DELETE", `/api/schedules/${id}`),
    /** Fires it now, as its time would, without moving its next run. */
    runNow: (id: string) => act("POST", `/api/schedules/${id}/run`),
  };
}
