// Athena's area, around her one ongoing conversation. The side column lists what she does on her own (her runs on a
// schedule) and the projects she watches; the right panel says what she keeps and can reach (her instructions, the
// projects, the schedules, the studios, the tools), each opening where it is changed.
import type { Schedule, Workspace } from "@workstation/protocol";
import { cn } from "@workstation/ui";
import {
  ClockIcon,
  FolderIcon,
  LayoutGridIcon,
  MessageCircleIcon,
  ScrollTextIcon,
  WrenchIcon,
  XIcon,
} from "lucide-react";
import type { ReactNode } from "react";
import { useShell } from "@/app/shell.tsx";
import { ProjectIcon } from "@/features/conversations/ProjectIcon.tsx";
import { Avatar } from "@/features/coordinator/Avatar.tsx";
import { Notes } from "@/features/memory/Notes.tsx";
import { openProjectPage } from "@/features/projects/project-page.ts";
import { useSchedules } from "@/features/schedules/use-schedules.ts";
import { useStudios } from "@/features/studios/runtime.ts";

const ROW =
  "flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm outline-none hover:bg-sidebar-accent/60 focus-visible:ring-2 focus-visible:ring-sidebar-ring aria-[current=page]:bg-sidebar-accent";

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

function when(at: number | undefined): string {
  if (at === undefined) return "off";
  return new Date(at).toLocaleString(undefined, {
    weekday: "short",
    hour: "numeric",
    minute: "2-digit",
  });
}

export function AthenaList({
  workspace,
  busy,
}: {
  workspace: Workspace | undefined;
  busy: boolean;
}) {
  const shell = useShell();
  const { schedules } = useSchedules();
  const profile = workspace?.profile;
  const hers = herSchedules(schedules, workspace);
  const projects = workspace?.projects ?? [];
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex h-12 shrink-0 items-center gap-2 px-3.5">
        {profile === undefined ? null : (
          <Avatar
            avatar={profile.avatar}
            color={profile.color}
            className="size-5"
          />
        )}
        <h2 className="flex-1 text-sm font-semibold">
          {profile?.name ?? "Athena"}
        </h2>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-2">
        <ul className="flex flex-col gap-px pb-3">
          <li>
            <button type="button" aria-current="page" className={ROW}>
              <MessageCircleIcon className="size-4 shrink-0 text-muted-foreground" />
              <span className="min-w-0 flex-1 truncate">
                Ongoing conversation
              </span>
              <span
                className={cn(
                  "text-xs",
                  busy ? "text-info" : "text-muted-foreground",
                )}
              >
                {busy ? "working" : "now"}
              </span>
            </button>
          </li>
        </ul>
        <Group title="Runs on schedule">
          {hers.length === 0 ? (
            <li className="px-2 py-1 text-xs text-muted-foreground">
              None yet. Ask her to check something every morning.
            </li>
          ) : (
            hers.map((schedule) => (
              <li key={schedule.id}>
                <button
                  type="button"
                  onClick={() => shell.selectActivity("schedules")}
                  className={ROW}
                >
                  <ClockIcon className="size-4 shrink-0 text-muted-foreground" />
                  <span className="min-w-0 flex-1 truncate">
                    {schedule.title ?? schedule.prompt}
                  </span>
                  <span className="shrink-0 text-xs text-muted-foreground">
                    {schedule.enabled ? when(schedule.nextAt) : "off"}
                  </span>
                </button>
              </li>
            ))
          )}
        </Group>
        <Group title="Watching">
          {projects.map((project) => (
            <li key={project.id}>
              <button
                type="button"
                onClick={() => {
                  shell.selectActivity("conversations");
                  openProjectPage(project.id, "overview");
                }}
                className={ROW}
              >
                <span className="flex shrink-0 [&_svg]:size-4">
                  <ProjectIcon icon={project.icon} color={project.color} />
                </span>
                <span className="min-w-0 flex-1 truncate">{project.name}</span>
              </button>
            </li>
          ))}
        </Group>
      </div>
    </div>
  );
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="pb-3">
      <h3 className="px-2 pb-1 text-xs text-muted-foreground">{title}</h3>
      <ul className="flex flex-col gap-px">{children}</ul>
    </section>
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
      <header className="flex h-11 shrink-0 items-center px-3">
        <h2 className="flex-1 text-xs font-medium text-muted-foreground">
          What {name === "Athena" ? "she" : name} keeps
        </h2>
        <button
          type="button"
          aria-label="Close"
          title="Close"
          onClick={() => shell.close("right")}
          className="grid size-7 place-items-center rounded-md text-muted-foreground outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring [&_svg]:size-4"
        >
          <XIcon />
        </button>
      </header>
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
        <li className="flex flex-col gap-1 pt-4">
          <h3 className="px-1.5 text-xs text-muted-foreground">
            What {name === "Athena" ? "she" : name} remembers
          </h3>
          <Notes workspace={workspace} scope="global" compact />
        </li>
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
