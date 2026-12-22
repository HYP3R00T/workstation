// Errors and crash reports.

import type { Workspace } from "@workstation/protocol";
import {
  Button,
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
  ErrorLine,
} from "@workstation/ui";
import { BrushCleaningIcon, TriangleAlertIcon } from "lucide-react";
import { useState } from "react";
import { call } from "@/lib/api.ts";
import { REPORT_KIND } from "./Timeline.tsx";

export function Errors({
  workspace,
  onOpen,
}: {
  workspace: Workspace | undefined;
  onOpen: (id: number) => void;
}) {
  const reports = workspace?.reports ?? [];
  const [problem, setProblem] = useState<string>();
  if (reports.length === 0)
    return (
      <Empty>
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <TriangleAlertIcon />
          </EmptyMedia>
          <EmptyTitle>No errors</EmptyTitle>
          <EmptyDescription>
            When Core handles a failure without failing a call, such as a hook
            that threw, it shows here.
          </EmptyDescription>
        </EmptyHeader>
      </Empty>
    );
  return (
    <div className="flex flex-col gap-3">
      <div className="flex justify-end">
        <Button
          variant="ghost"
          size="sm"
          onClick={() => void call("DELETE", "/api/reports").then(setProblem)}
        >
          <BrushCleaningIcon />
          Clear
        </Button>
      </div>
      <ErrorLine className="text-sm">{problem}</ErrorLine>
      <ul className="flex flex-col gap-1">
        {reports.map((report) => (
          <li
            key={report.id}
            className="rounded-lg bg-muted/40 px-3 py-2 text-sm"
          >
            <div className="flex items-baseline gap-2">
              <span className="min-w-0 flex-1 font-medium">
                {REPORT_KIND[report.kind] ?? report.kind}
              </span>
              <span className="shrink-0 text-xs text-muted-foreground">
                {new Date(report.at).toLocaleString()}
              </span>
            </div>
            <p className="mt-0.5 text-xs break-words text-muted-foreground">
              {report.message}
            </p>
            {report.conversationId === undefined ? null : (
              <button
                type="button"
                className="mt-1 text-xs text-foreground underline-offset-2 hover:underline"
                onClick={() => onOpen(report.conversationId as number)}
              >
                Open the conversation
              </button>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
