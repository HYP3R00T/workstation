// The right panel beside Athena's conversation: what she keeps and can reach (her instructions, the projects, the
// schedules, the studios, the tools), each opening where it is changed. Her side column is the Projects list, so a
// thread or a project's Lead can open beside her.
import type { Schedule, Workspace } from "@workstation/protocol";
import { IconButton, PanelHeader } from "@workstation/ui";
import {
  ClockIcon,
  FolderIcon,
  LayoutGridIcon,
  ScrollTextIcon,
  WrenchIcon,
  XIcon,
} from "lucide-react";
import type { ReactNode } from "react";
import { useShell } from "@/app/shell.tsx";
import { useSchedules } from "@/features/schedules/use-schedules.ts";
import { useStudios } from "@/features/studios/runtime.ts";

/** Her schedules: the ones that run in her conversation. */
function herSchedules(
  schedules: readonly Schedule[] | undefined,
  workspace: Workspace | undefined,
): Schedule[] {
  return (schedules ?? []).filter(
    (schedule) =>
      schedule.where.kind === "conversation" &&
      schedule.where.conversationId === workspace?.coordinator,
  );
}

/** The right panel beside her conversation: what she keeps, and what she can reach. */
export function AthenaKeeps({
  workspace,
}: {
  workspace: Workspace | undefined;
}) {
  const shell = useShell();
  const { schedules } = useSchedules();
  const studios = useStudios();
  const hers = herSchedules(schedules, workspace);
  const on = studios.list?.studios.filter((item) => item.enabled) ?? [];
  const projects = workspace?.projects ?? [];
  const name = workspace?.profile.name ?? "Athena";
  return (
    <div className="flex h-full min-h-0 flex-col">
      <PanelHeader
        title={`What ${name === "Athena" ? "she" : name} keeps`}
        actions={
          <IconButton label="Close" onClick={() => shell.close("right")}>
            <XIcon />
          </IconButton>
        }
      />
      <ul className="flex min-h-0 flex-1 flex-col overflow-y-auto px-2 pb-3">
        <Keep
          icon={<ScrollTextIcon />}
          title="Instructions"
          fact="Who she is and what she is told"
          onClick={() => shell.openPreferences("coordinator")}
        />
        <Keep
          icon={<FolderIcon />}
          title="Watching"
          fact={`${projects.length} project${projects.length === 1 ? "" : "s"}`}
          onClick={() => shell.selectActivity("conversations")}
        />
        <Keep
          icon={<ClockIcon />}
          title="Runs on schedule"
          fact={
            hers.length === 0
              ? "nothing yet"
              : hers
                  .slice(0, 2)
                  .map((item) => item.title ?? item.prompt)
                  .join(" · ")
          }
          onClick={() => shell.selectActivity("schedules")}
        />
        <Keep
          icon={<LayoutGridIcon />}
          title="Can open"
          fact={
            on.length === 0
              ? "no studios on"
              : on.map((item) => item.name).join(" · ")
          }
          onClick={() => shell.selectActivity("studios")}
        />
        <Keep
          icon={<WrenchIcon />}
          title="Can use"
          fact="Tools and sources"
          onClick={() => shell.openPreferences("tools")}
        />
      </ul>
    </div>
  );
}

function Keep({
  icon,
  title,
  fact,
  onClick,
}: {
  icon: ReactNode;
  title: string;
  fact: string;
  onClick: () => void;
}) {
  return (
    <li>
      <button
        type="button"
        onClick={onClick}
        className="flex w-full items-center gap-3 rounded-lg px-1.5 py-1.5 text-left outline-none hover:bg-muted/70 focus-visible:ring-2 focus-visible:ring-ring"
      >
        <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-muted text-muted-foreground [&_svg]:size-4">
          {icon}
        </span>
        <span className="flex min-w-0 flex-col">
          <span className="text-sm">{title}</span>
          <span className="truncate text-xs text-muted-foreground">{fact}</span>
        </span>
      </button>
    </li>
  );
}
