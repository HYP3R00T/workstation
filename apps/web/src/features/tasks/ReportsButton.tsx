// Durable's reports, from the status bar: failures it handled without failing a call, such as a hook that threw or a
// task that crashed too often. Shown only while there are some; Clear empties the list.
import type { ConversationInfo, CoreReport } from "@workstation/protocol";
import {
  Button,
  Hint,
  IconButton,
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@workstation/ui";
import { BrushCleaningIcon, TriangleAlertIcon } from "lucide-react";
import { useState } from "react";
import { call } from "@/lib/api.ts";

export const REPORT_KIND: Record<string, string> = {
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

export function ReportsButton({
  reports,
  conversations,
}: {
  reports: readonly CoreReport[];
  conversations: readonly ConversationInfo[];
}) {
  const [problem, setProblem] = useState<string>();
  if (reports.length === 0) return null;
  const title = (id: number) =>
    conversations.find((conversation) => conversation.id === id)?.title;
  return (
    <Popover>
      <PopoverTrigger
        render={
          <Hint
            label="Problems Durable reported"
            render={
              <Button
                aria-label="Problems Durable reported"
                variant="ghost"
                size="xs"
                className="gap-1.5 px-1.5 font-normal text-amber-600 hover:bg-sidebar-accent dark:text-amber-400"
              />
            }
          />
        }
      >
        <TriangleAlertIcon className="size-3.5" />
        <span className="tabular-nums">{reports.length}</span>
      </PopoverTrigger>
      <PopoverContent side="top" align="start" className="w-96 gap-2 p-2">
        <ul className="flex max-h-80 flex-col gap-2 overflow-y-auto">
          {reports.map((report) => {
            const where =
              report.conversationId === undefined
                ? undefined
                : title(report.conversationId);
            return (
              <li key={report.id} className="flex flex-col gap-0.5 px-1">
                <div className="flex items-baseline gap-2">
                  <span className="flex-1 font-medium">
                    {REPORT_KIND[report.kind] ?? report.kind}
                  </span>
                  <time className="text-xs text-muted-foreground">
                    {new Date(report.at).toLocaleTimeString()}
                  </time>
                </div>
                <p className="text-xs break-words text-muted-foreground">
                  {[where, report.extension ?? report.task, report.reason]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
                <p className="font-mono text-xs break-words">
                  {report.message}
                </p>
              </li>
            );
          })}
        </ul>
        {problem === undefined ? null : (
          <p role="alert" className="px-1 text-xs text-destructive">
            {problem}
          </p>
        )}
        <IconButton
          label="Clear"
          className="self-end"
          onClick={() => void call("DELETE", "/api/reports").then(setProblem)}
        >
          <BrushCleaningIcon />
        </IconButton>
      </PopoverContent>
    </Popover>
  );
}
