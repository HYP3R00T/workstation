// The failures Core handled without failing an answer, such as a hook that threw: with Failed on they stand first, with
// Clear.
import type { Workspace } from "@workstation/protocol";
import { Button, ErrorLine } from "@workstation/ui";
import { useState } from "react";
import { call } from "@/lib/api.ts";
import { whenText } from "./words.ts";

const REPORT_KIND: Record<string, string> = {
  storage_failed: "Storage failed",
  task_faulted: "A task failed",
  task_interrupted: "A task kept crashing",
  migration_failed: "A task could not be upgraded",
  task_outdated: "A task's code is gone",
  task_error: "A task reported an error",
  extension_error: "A tool or hook failed",
  host_error: "Core failed",
  listener_error: "A listener failed",
};

export function Errors({
  workspace,
  q,
  now,
  onOpen,
}: {
  workspace: Workspace | undefined;
  /** Only those with these words. */
  q: string;
  now: number;
  onOpen: (id: number) => void;
}) {
  const [problem, setProblem] = useState<string>();
  const words = q.trim().toLowerCase();
  const reports = (workspace?.reports ?? []).filter(({ kind, message }) =>
    `${REPORT_KIND[kind] ?? kind} ${message}`.toLowerCase().includes(words),
  );
  if (reports.length === 0) return null;
  return (
    <section aria-labelledby="activity-errors" className="mt-5">
      <div className="flex min-h-8 items-center justify-between gap-3">
        <h3 id="activity-errors" className="text-sm font-medium">
          Workstation's own errors
        </h3>
        <Button
          variant="ghost"
          size="sm"
          className="-mr-2.5 text-muted-foreground"
          onClick={() => void call("DELETE", "/api/reports").then(setProblem)}
        >
          Clear
        </Button>
      </div>
      <ErrorLine className="text-sm">{problem}</ErrorLine>
      <ul className="flex flex-col">
        {reports.map((report) => (
          <li key={report.id} className="py-1.5 text-[13.5px]">
            <div className="flex items-baseline gap-4">
              <span className="min-w-0 flex-1 text-sm">
                {REPORT_KIND[report.kind] ?? report.kind}
              </span>
              <span className="shrink-0 text-[13px] text-muted-foreground tabular-nums">
                {whenText(report.at, now)}
              </span>
            </div>
            <p className="text-muted-foreground [overflow-wrap:anywhere]">
              {report.message}
            </p>
            {report.conversationId === undefined ? null : (
              <Button
                variant="ghost"
                size="sm"
                className="-ml-2.5 text-muted-foreground"
                onClick={() => onOpen(report.conversationId as number)}
              >
                Open
              </Button>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
