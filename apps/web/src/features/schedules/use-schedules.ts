// The schedules Core keeps, read now and every so often (they change when a schedule fires or an agent makes one),
// and the calls that change them.
import type {
  CreateSchedule,
  Schedule,
  UpdateSchedule,
} from "@workstation/protocol";
import { useCallback, useEffect, useState } from "react";

const REFRESH_MS = 15_000;

async function send(
  method: string,
  path: string,
  body?: unknown,
): Promise<string | undefined> {
  const response = await fetch(path, {
    method,
    ...(body === undefined
      ? {}
      : {
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body),
        }),
  }).catch(() => undefined);
  if (response === undefined) return "Core did not answer. Is it running?";
  if (response.ok) return undefined;
  const error = (await response.json().catch(() => undefined)) as
    | { error?: string }
    | undefined;
  return error?.error ?? `Core answered ${response.status}.`;
}

export function useSchedules() {
  const [schedules, setSchedules] = useState<Schedule[]>();
  const [problem, setProblem] = useState<string>();
  const refresh = useCallback(async () => {
    const response = await fetch("/api/schedules").catch(() => undefined);
    if (response === undefined || !response.ok) {
      setProblem("Could not read the schedules.");
      return;
    }
    const body = (await response.json()) as { schedules: Schedule[] };
    setSchedules(body.schedules);
    setProblem(undefined);
  }, []);
  useEffect(() => {
    void refresh();
    const timer = setInterval(() => void refresh(), REFRESH_MS);
    return () => clearInterval(timer);
  }, [refresh]);
  const act = useCallback(
    async (method: string, path: string, body?: unknown) => {
      const error = await send(method, path, body);
      await refresh();
      return error;
    },
    [refresh],
  );
  return {
    schedules,
    problem,
    create: (input: CreateSchedule) => act("POST", "/api/schedules", input),
    update: (id: string, patch: UpdateSchedule) =>
      act("PATCH", `/api/schedules/${id}`, patch),
    remove: (id: string) => act("DELETE", `/api/schedules/${id}`),
    /** Fires it now, as its time would, without moving its next run. */
    runNow: (id: string) => act("POST", `/api/schedules/${id}/run`),
  };
}
