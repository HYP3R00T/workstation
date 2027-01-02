// What really works now, counted the same way on the rail, in the status bar and on the Activity page.
import type { LiveWork, Workspace } from "@workstation/protocol";
import { useStudioJobs } from "@/features/apps/studios/runtime.ts";
import { useFetched } from "@/lib/use-fetched.ts";
import { type LiveRow, liveRows } from "./live-rows.ts";

export type AtWork = {
  /** The pieces of work of conversations. */
  rows: LiveRow[];
  /** How many jobs of studios run. */
  jobs: number;
  count: number;
};

export function useAtWork(workspace: Workspace | undefined): AtWork {
  const rows = liveRows(workspace).filter(({ state }) => state === "working");
  const jobs = useStudioJobs().flatMap((studio) =>
    studio.jobs.filter(({ state }) => state === "running"),
  ).length;
  return { rows, jobs, count: rows.length + jobs };
}

/** What Core knows of each conversation at work: who asked, its tokens, and since when. */
export const useLive = (
  workspace: Workspace | undefined,
  on: boolean,
): LiveWork | undefined =>
  useFetched<LiveWork>(
    on ? "/api/work/live" : undefined,
    5000,
    (workspace?.tasks ?? []).map(({ id }) => id).join(),
  ).value;
