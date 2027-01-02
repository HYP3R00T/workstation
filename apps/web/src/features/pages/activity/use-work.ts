// Reading finished work from Core: again each half minute, and a moment after something stopped working. What was read
// stays in view until the next answer, also while another filter is asked for.
import type { WorkPage, Workspace } from "@workstation/protocol";
import { useEffect, useRef, useState } from "react";
import { useModelNames } from "@/features/agent/models/model-names.ts";
import { useStudioJobs } from "@/features/apps/studios/runtime.ts";
import { useFetched } from "@/lib/use-fetched.ts";
import { filters, grouping, queryOf } from "./filters.ts";
import { useShown } from "./WorkLine.tsx";

const EVERY = 30_000;
/** Core writes an answer down a moment after it ends. */
const SOON = 1500;
/** How long the owner has stopped typing before Core is asked. */
const TYPED = 250;
/** How many groups show at first. */
const GROUPS = 10;

/** A value once it has stood still for a while. */
export function useLate<T>(value: T, ms: number): T {
  const [late, setLate] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setLate(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return late;
}

/** Changes a moment after a conversation or a studio's job started or ended. */
export function useEnded(workspace: Workspace | undefined): string {
  const jobs = useStudioJobs();
  return useLate(
    [
      ...(workspace?.conversations ?? []).flatMap(({ busy, id }) =>
        busy ? [id] : [],
      ),
      ...jobs.flatMap((studio) =>
        studio.jobs.map((job) => `${studio.id} ${job.id}`),
      ),
    ].join(),
    SOON,
  );
}

export function useWork<T>(path: string, again: string) {
  const { value, failed } = useFetched<T>(path, EVERY, again);
  const last = useRef(value);
  if (value !== undefined) last.current = value;
  return { value: value ?? last.current, failed };
}

/** The finished work that the filters let through, for all parts of the page that tell of it. */
export function useDone(workspace: Workspace | undefined) {
  const chosen = filters.use();
  const group = grouping.use();
  const again = useEnded(workspace);
  const q = useLate(chosen.q, TYPED);
  const query = queryOf({ ...chosen, q }, { group });
  const shown = useShown(GROUPS, query);
  const { value, failed } = useWork<WorkPage>(
    `/api/work?${query}&count=${shown.count}`,
    again,
  );
  // The page may be newer than the Core that runs, as after a change to both: what that one says lacks half of this.
  const old = value !== undefined && value.layers === undefined;
  const page = old ? undefined : value;
  return { page, old, failed, query, again, q, group, rest: shown.rest };
}

export type DonePage = ReturnType<typeof useDone>;

/** Names models by "provider/model"; the id alone until the name is there. */
export function useNames(models: readonly string[]): (key: string) => string {
  const providers = [
    ...new Set(models.flatMap((key) => key.split("/")[0] || [])),
  ].sort();
  const names = useModelNames(providers.map((id) => [id, id] as const));
  return (key) => names[key] ?? key.split("/").slice(1).join("/");
}
