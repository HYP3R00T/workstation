// Home: the work across every project on one page. What waits on you, what is working now, the latest results, what
// arrived in the Inbox, each project at a glance and the schedules coming up. Customize hides, shows and reorders the
// cards; the choice is kept in this browser.
import type { Workspace } from "@workstation/protocol";
import {
  Button,
  cn,
  EmptyState,
  PageHeader,
  PageShell,
  STATUS,
  StatusIcon,
  Switch,
} from "@workstation/ui";
import {
  ArrowDownIcon,
  ArrowUpIcon,
  ClockIcon,
  FolderIcon,
  HomeIcon,
  InboxIcon,
  LoaderIcon,
  SlidersHorizontalIcon,
} from "lucide-react";
import { type ReactNode, useState } from "react";
import { useShell } from "@/app/shell.tsx";
import { ProjectIcon } from "@/features/conversations/ProjectIcon.tsx";
import { useUnreadSet } from "@/features/conversations/run-state.ts";
import { type Board, boardOf } from "@/features/projects/board.ts";
import { ago, BoardCard } from "@/features/projects/ProjectBoard.tsx";
import {
  Block,
  LatestResults,
  NeedsYou,
  useNow,
} from "@/features/projects/ProjectPage.tsx";
import { openProjectPage } from "@/features/projects/project-page.ts";
import { nextText } from "@/features/schedules/form.ts";
import { useSchedules } from "@/features/schedules/use-schedules.ts";
import { type CardId, HOME_CARDS, setHome, useHome } from "./home.ts";

export function HomePage({
  workspace,
  onOpen: open,
}: {
  workspace: Workspace | undefined;
  onOpen: (id: number) => void;
}) {
  // What Home opens shows under Conversations.
  const shell = useShell();
  const onOpen = (id: number) => {
    shell.selectActivity("conversations");
    open(id);
  };
  const unread = useUnreadSet();
  const now = useNow(30_000);
  const home = useHome();
  const [customizing, setCustomizing] = useState(false);
  if (workspace === undefined)
    return (
      <PageShell width="wide" header={<PageHeader title="Home" />}>
        <p className="text-sm text-muted-foreground">Reading…</p>
      </PageShell>
    );
  const board = boardOf(workspace, undefined, unread);
  const cards: Record<CardId, ReactNode> = {
    needs: <NeedsYou board={board} now={now} onOpen={onOpen} />,
    working: <WorkingNow board={board} now={now} onOpen={onOpen} />,
    results: (
      <LatestResults
        board={board}
        now={now}
        onOpen={onOpen}
        onNew={undefined}
      />
    ),
    inbox: <Arrived workspace={workspace} now={now} onOpen={onOpen} />,
    projects: (
      <Projects
        workspace={workspace}
        board={board}
        onProject={(id) => {
          shell.selectActivity("conversations");
          openProjectPage(id, "overview");
        }}
      />
    ),
    schedules: <ComingUp now={now} />,
  };
  const shown = home.order.filter((id) => !home.hidden.includes(id));
  return (
    <PageShell
      width="wide"
      header={
        <PageHeader
          icon={<HomeIcon />}
          title="Home"
          actions={
            <Button
              variant={customizing ? "secondary" : "ghost"}
              size="icon-sm"
              aria-label="Customize Home"
              title="Customize: show, hide and order the cards"
              aria-pressed={customizing}
              onClick={() => setCustomizing((value) => !value)}
            >
              <SlidersHorizontalIcon />
            </Button>
          }
        />
      }
    >
      {customizing ? <Customize /> : null}
      {shown.length === 0 ? (
        <EmptyState
          icon={<HomeIcon />}
          title="Every card is hidden"
          description="Customize shows them again."
        />
      ) : (
        <div className="grid min-w-0 grid-cols-1 gap-4 lg:grid-cols-2">
          {shown.map((id) => (
            <div key={id} className="min-w-0">
              {cards[id]}
            </div>
          ))}
        </div>
      )}
    </PageShell>
  );
}

/** The cards in their order, each with a switch and moves up and down. */
function Customize() {
  const home = useHome();
  const move = (id: CardId, step: -1 | 1) => {
    const order = [...home.order];
    const at = order.indexOf(id);
    const to = at + step;
    if (to < 0 || to >= order.length) return;
    [order[at], order[to]] = [order[to] as CardId, id];
    setHome({ ...home, order });
  };
  return (
    <section
      aria-label="Customize Home"
      className="mb-4 flex flex-col gap-1 rounded-xl bg-muted/40 p-3"
    >
      {home.order.map((id, index) => {
        const card = HOME_CARDS.find((item) => item.id === id);
        if (card === undefined) return null;
        const on = !home.hidden.includes(id);
        return (
          <div key={id} className="flex items-center gap-3 px-1 py-1 text-sm">
            <Switch
              checked={on}
              aria-label={`Show ${card.title}`}
              onCheckedChange={(next) =>
                setHome({
                  ...home,
                  hidden: next
                    ? home.hidden.filter((item) => item !== id)
                    : [...home.hidden, id],
                })
              }
            />
            <span className={cn("flex-1", !on && "text-muted-foreground")}>
              {card.title}
            </span>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={`Move ${card.title} up`}
              disabled={index === 0}
              onClick={() => move(id, -1)}
            >
              <ArrowUpIcon />
            </Button>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={`Move ${card.title} down`}
              disabled={index === home.order.length - 1}
              onClick={() => move(id, 1)}
            >
              <ArrowDownIcon />
            </Button>
          </div>
        );
      })}
    </section>
  );
}

function WorkingNow({
  board,
  now,
  onOpen,
}: {
  board: Board;
  now: number;
  onOpen: (id: number) => void;
}) {
  return (
    <Block title="Working now" description="Agents at work, longest first.">
      {board.working.length === 0 ? (
        <EmptyState
          size="tile"
          icon={<LoaderIcon />}
          title="Nothing is working"
          description="Conversations at work show here, with how long they have run."
        />
      ) : (
        <ul className="flex flex-col gap-1.5">
          {board.working.map((card) => (
            <li key={card.conversation.id}>
              <BoardCard
                card={card}
                now={now}
                onOpen={() => onOpen(card.conversation.id)}
              />
            </li>
          ))}
        </ul>
      )}
    </Block>
  );
}

const ARRIVED = 6;

/** The newest Inbox items: reports from workers, schedules and studios, unread first. */
function Arrived({
  workspace,
  now,
  onOpen,
}: {
  workspace: Workspace;
  now: number;
  onOpen: (id: number) => void;
}) {
  const items = [...(workspace.inbox ?? [])]
    .sort(
      (a, b) =>
        Number(a.read === true) - Number(b.read === true) || b.at - a.at,
    )
    .slice(0, ARRIVED);
  return (
    <Block
      title="Inbox"
      description="Reports from workers, schedules and studios."
    >
      {items.length === 0 ? (
        <EmptyState
          size="tile"
          icon={<InboxIcon />}
          title="Nothing arrived"
          description="Workers' reports and scheduled runs show here."
        />
      ) : (
        <ul className="flex flex-col gap-1">
          {items.map((item) => (
            <li key={item.id}>
              <button
                type="button"
                onClick={() => onOpen(item.conversationId)}
                className="flex w-full items-start gap-2 rounded-lg px-2 py-1.5 text-left text-sm outline-none hover:bg-accent hover:text-accent-foreground focus-visible:ring-2 focus-visible:ring-ring"
              >
                <span
                  aria-hidden
                  className={cn(
                    "mt-1.5 size-1.5 shrink-0 rounded-full",
                    item.read === true ? "bg-transparent" : "bg-primary",
                  )}
                />
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="flex items-baseline gap-2">
                    <span
                      className={cn(
                        "min-w-0 flex-1 truncate",
                        item.read === true ? "" : "font-semibold",
                      )}
                    >
                      {item.title}
                    </span>
                    <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                      {ago(item.at, now)}
                    </span>
                  </span>
                  <span className="truncate text-xs text-muted-foreground">
                    {item.text}
                  </span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </Block>
  );
}

/** Each project: its counts by state and the first line of its status note; each opens its Overview. */
function Projects({
  workspace,
  board,
  onProject,
}: {
  workspace: Workspace;
  board: Board;
  onProject: (id: string) => void;
}) {
  const sectionProject = new Map(
    workspace.sections.map((section) => [section.id, section.projectId]),
  );
  const count = (projectId: string, column: keyof Board) =>
    board[column].filter(
      (card) =>
        card.conversation.sectionId !== undefined &&
        sectionProject.get(card.conversation.sectionId) === projectId,
    ).length;
  return (
    <Block title="Projects" description="Each project at a glance.">
      {workspace.projects.length === 0 ? (
        <EmptyState
          size="tile"
          icon={<FolderIcon />}
          title="No projects"
          description="Projects you make show here."
        />
      ) : (
        <ul className="flex flex-col gap-1">
          {workspace.projects.map((project) => {
            const counts = (
              [
                ["working", "working"],
                ["waiting", "waiting"],
                ["failed", "failed"],
              ] as const
            )
              .map(([column, status]) => ({
                status,
                n: count(project.id, column),
              }))
              .filter((item) => item.n > 0);
            return (
              <li key={project.id}>
                <button
                  type="button"
                  onClick={() => onProject(project.id)}
                  className="flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left text-sm outline-none hover:bg-accent hover:text-accent-foreground focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <span className="flex shrink-0 [&_svg]:size-4">
                    <ProjectIcon icon={project.icon} color={project.color} />
                  </span>
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate font-medium">{project.name}</span>
                    {project.status === undefined ? null : (
                      <span className="truncate text-xs text-muted-foreground">
                        {project.status.text.split("\n")[0]}
                      </span>
                    )}
                  </span>
                  {counts.map((item) => (
                    <span
                      key={item.status}
                      title={`${item.n} ${STATUS[item.status].label}`}
                      className={cn(
                        "flex shrink-0 items-center gap-1 text-xs tabular-nums",
                        STATUS[item.status].text,
                      )}
                    >
                      <StatusIcon
                        status={item.status}
                        label={STATUS[item.status].label}
                      />
                      {item.n}
                    </span>
                  ))}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </Block>
  );
}

const COMING = 5;

function ComingUp({ now }: { now: number }) {
  const store = useSchedules();
  const next = (store.schedules ?? [])
    .filter((schedule) => schedule.nextAt !== undefined)
    .sort((a, b) => (a.nextAt ?? 0) - (b.nextAt ?? 0))
    .slice(0, COMING);
  return (
    <Block title="Coming up" description="The next schedules to run.">
      {store.schedules === undefined ? (
        <p className="text-sm text-muted-foreground">Reading…</p>
      ) : next.length === 0 ? (
        <EmptyState
          size="tile"
          icon={<ClockIcon />}
          title="Nothing scheduled"
          description="Schedules you or your agents set show here."
        />
      ) : (
        <ul className="flex flex-col gap-1">
          {next.map((schedule) => (
            <li key={schedule.id} className="flex items-baseline gap-2 text-sm">
              <span className="min-w-0 flex-1 truncate">
                {schedule.title ?? schedule.prompt}
              </span>
              <span className="shrink-0 text-xs text-muted-foreground">
                {nextText(schedule, now)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </Block>
  );
}
