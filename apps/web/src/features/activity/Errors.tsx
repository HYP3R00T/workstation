// The failures Core handled without failing an answer, such as a hook that threw: Failed lists them first, with Clear.

import type { Workspace } from "@workstation/protocol";
import { Button, ErrorLine } from "@workstation/ui";
import { BrushCleaningIcon } from "lucide-react";
import { useState } from "react";
import { call } from "@/lib/api.ts";
import { REPORT_KIND } from "./Timeline.tsx";

const TITLE = "Workstation's own errors";

export function Errors({
  workspace,
  onOpen,
}: {
  workspace: Workspace | undefined;
  onOpen: (id: number) => void;
}) {
  const reports = workspace?.reports ?? [];
  const [problem, setProblem] = useState<string>();
  if (reports.length === 0) return null;
  return (
    <section aria-label={TITLE} className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-3">
        <h3 className="px-2 text-xs font-semibold text-foreground/80">
          {TITLE}
        </h3>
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
    </section>
  );
}
