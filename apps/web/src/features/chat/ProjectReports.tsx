// What projects reported to the coordinator: one quiet row for those that came one after the other, which opens to say
// what each did. One that is blocked stays open, since it may need the owner.
import type { Item } from "@workstation/protocol";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
  StatusIcon,
} from "@workstation/ui";
import { ChevronRightIcon } from "lucide-react";
import { useState } from "react";

type Update = NonNullable<Extract<Item, { kind: "note" }>["projectUpdate"]>;
export type Report = Update & { id: number };

/** "Shop finished 2 tasks", "Shop and Blog finished 3 tasks", and one alone by its name. */
export function reportsTitle(reports: readonly Report[]): string {
  const projects = [...new Set(reports.map(({ project }) => project))];
  const who =
    projects.length > 2
      ? `${projects.length} projects`
      : projects.join(" and ");
  const [first] = reports;
  return reports.length === 1 && first !== undefined
    ? `${who} finished: ${first.task}`
    : `${who} finished ${reports.length} tasks`;
}

export function ProjectReports({
  reports,
  onOpen,
}: {
  reports: readonly Report[];
  onOpen?: ((id: number) => void) | undefined;
}) {
  const blocked = reports.some(({ outcome }) => outcome === "blocked");
  const [open, setOpen] = useState(blocked);
  return (
    <Collapsible open={open} onOpenChange={setOpen}>
      <CollapsibleTrigger className="group/trigger -mx-2 flex h-8 max-w-full items-center gap-2 rounded-lg px-2 text-left text-sm outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring">
        <span className="flex size-4 shrink-0 items-center justify-center">
          <StatusIcon status={blocked ? "waiting" : "done"} dot />
        </span>
        <span className="min-w-0 truncate">
          {blocked && reports.length === 1
            ? `${reports[0]?.project} is blocked`
            : reportsTitle(reports)}
        </span>
        <ChevronRightIcon className="size-3.5 shrink-0 text-muted-foreground transition-transform group-data-[panel-open]/trigger:rotate-90" />
      </CollapsibleTrigger>
      <CollapsibleContent>
        <ul className="flex flex-col gap-3 pt-1 pl-6 text-sm">
          {reports.map(({ id, project, task, summary, conversationId }) => (
            <li key={id}>
              <strong>{task}</strong> · {summary}{" "}
              {onOpen === undefined ? null : (
                <button
                  type="button"
                  onClick={() => onOpen(conversationId)}
                  className="rounded-sm text-muted-foreground underline-offset-2 outline-none hover:text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring"
                >
                  Open {project}
                </button>
              )}
            </li>
          ))}
        </ul>
      </CollapsibleContent>
    </Collapsible>
  );
}
