// One project's threads, grouped by what they need from the owner.

import type { ConversationInfo, Workspace } from "@workstation/protocol";
import { cn } from "@workstation/ui";
import { BotIcon, HistoryIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { ago, agoPhrase } from "@/lib/ago.ts";
import { elapsed, type RunState, runState } from "@/state/run-state.ts";
import { threadButton } from "@/state/threads-ahead.ts";
import { Row } from "./ConversationRow.tsx";
import { FoundLines } from "./FoundLines.tsx";
import { inProject } from "./in-project.ts";
import {
  conversationMenu,
  MoreMenu,
  projectMenu,
  WithContextMenu,
} from "./list-menus.tsx";
import type { Actions } from "./list-types.ts";
import { ArchivedList } from "./ProjectTree.tsx";
import { failureText, RunStateIcon } from "./RunStateMark.tsx";

export type Group = "needs" | "running" | "review" | "done" | "earlier";

const GROUP_TITLE: Record<Group, string> = {
  needs: "Needs you",
  running: "Running",
  review: "Review",
  done: "Done this week",
  earlier: "Earlier",
};

const WEEK = 7 * 24 * 60 * 60 * 1000;

function groupOf(state: RunState, updatedAt: number, now: number): Group {
  switch (state.kind) {
    case "waiting":
    case "failed":
      return "needs";
    case "working":
    case "parked":
    case "queued":
      return "running";
    case "unread":
      return "review";
    default:
      return now - updatedAt < WEEK ? "done" : "earlier";
  }
}

/** One project's threads (or the loose chats), grouped by urgency, its coordinator first. */
export function FocusedThreads({
  workspace,
  focus,
  search,
  archived,
  selectedId,
  actions,
}: {
  workspace: Workspace;
  focus: string;
  search: string;
  archived: ConversationInfo[];
  selectedId: number | undefined;
  actions: Actions;
}) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);
  const [earlierOpen, setEarlierOpen] = useState(false);
  const project = workspace.projects.find((item) => item.id === focus);
  const words = search.trim().toLowerCase();
  const threads = workspace.conversations.filter((item) => {
    if (item.coordinatorOf !== undefined || item.id === workspace.coordinator)
      return false;
    if (item.sideOf !== undefined) return false;
    if (words !== "" && !item.title.toLowerCase().includes(words)) return false;
    if (project !== undefined) return inProject(workspace, item, project);
    // Loose: outside every project, and the main coordinator's own workers.
    return (
      (item.sectionId === undefined && item.workerOf === undefined) ||
      item.workerOf === workspace.coordinator
    );
  });
  const groups: Record<Group, { info: ConversationInfo; state: RunState }[]> = {
    needs: [],
    running: [],
    review: [],
    done: [],
    earlier: [],
  };
  for (const info of threads) {
    const state = runState(info, actions.unread.has(info.id));
    groups[groupOf(state, info.updatedAt, now)].push({ info, state });
  }
  for (const list of Object.values(groups))
    list.sort((a, b) => b.info.updatedAt - a.info.updatedAt);
  const coordinatorSelected =
    project?.coordinator !== undefined && project.coordinator === selectedId;
  const empty = threads.length === 0;
  const list = (rows: typeof groups.earlier) => (
    <ul>
      {rows.map(({ info, state }) => (
        <li key={info.id}>
          <ThreadRow
            info={info}
            state={state}
            now={now}
            workspace={workspace}
            selected={info.id === selectedId}
            actions={actions}
          />
        </li>
      ))}
    </ul>
  );
  return (
    <nav
      aria-label={
        project === undefined ? "No project" : `${project.name} threads`
      }
      className="min-h-0 flex-1 overflow-y-auto pb-2"
    >
      {project === undefined ? null : (
        <Row
          icon={<BotIcon />}
          label="Lead"
          selected={coordinatorSelected}
          onOpen={(event) => actions.openCoordinator(project, event.altKey)}
          opens={project.coordinator}
          contextOnly
          menu={projectMenu(
            project,
            workspace.sections.filter((item) => item.projectId === project.id),
            threads.length,
            actions,
          )}
        />
      )}
      {empty && words === "" ? (
        <p className="px-4 py-6 text-center text-xs text-muted-foreground">
          {project === undefined
            ? "No chats outside a project. A chat started from Home with No project lands here."
            : "No threads yet. Tell the Lead what you need, or start one with +."}
        </p>
      ) : null}
      {(["needs", "running", "review", "done"] as const).map((group) =>
        groups[group].length === 0 ? null : (
          <section key={group} aria-label={GROUP_TITLE[group]} className="mt-3">
            <h3 className="px-4 pb-1 text-[11px] font-medium text-muted-foreground">
              {GROUP_TITLE[group]}
            </h3>
            {list(groups[group])}
          </section>
        ),
      )}
      {groups.earlier.length === 0 ? null : (
        <section aria-label="Earlier" className="mt-3">
          <Row
            icon={<HistoryIcon />}
            label="Earlier"
            note={String(groups.earlier.length)}
            muted
            expanded={earlierOpen}
            onOpen={() => setEarlierOpen(!earlierOpen)}
          />
          {earlierOpen ? list(groups.earlier) : null}
        </section>
      )}
      <FoundLines
        search={search}
        project={project?.id ?? "none"}
        onOpen={actions.open}
      />
      <ArchivedList
        conversations={archived}
        workspace={workspace}
        selectedId={selectedId}
        actions={actions}
        inset={12}
      />
    </nav>
  );
}

/** The one fact you would open a thread to learn, for its second line. */
function factOf(
  info: ConversationInfo,
  state: RunState,
  now: number,
  workspace: Workspace,
): { text: string; tone?: "warning" | "danger" } | undefined {
  switch (state.kind) {
    case "waiting":
      return {
        text: `Asked ${agoPhrase(info.updatedAt, now)}`,
        tone: "warning",
      };
    case "parked":
      return { text: "Question saved for later" };
    case "queued":
      return { text: "Waiting its turn" };
    case "failed":
      return { text: `Failed: ${failureText(state.reason)}`, tone: "danger" };
    case "working": {
      const who =
        info.agent ?? (info.workerOf === undefined ? undefined : "worker");
      const since =
        state.since === undefined ? undefined : elapsed(now - state.since);
      return {
        text: [
          who === undefined
            ? "Working"
            : `${who[0]?.toUpperCase()}${who.slice(1)}`,
          since,
        ]
          .filter(Boolean)
          .join(" · "),
      };
    }
    case "unread":
      return {
        text:
          info.workerOf === undefined
            ? `Finished ${agoPhrase(info.updatedAt, now)}`
            : `Started by ${info.workerOf === workspace.coordinator ? workspace.profile.name : "the Lead"}`,
      };
    default:
      return undefined;
  }
}

/** A thread's row: its mark, title and one fact; a done one has its age at the right. */
function ThreadRow({
  info,
  state,
  now,
  workspace,
  selected,
  actions,
}: {
  info: ConversationInfo;
  state: RunState;
  now: number;
  workspace: Workspace;
  selected: boolean;
  actions: Actions;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const fact = factOf(info, state, now, workspace);
  const menu = conversationMenu(info, workspace, actions, selected);
  const idle = state.kind === "idle";
  return (
    <WithContextMenu entries={menu} onOpenChange={setMenuOpen}>
      <div
        className={cn(
          "group/row relative mx-1.5 my-0.5 flex items-start rounded-lg hover:bg-sidebar-accent",
          (selected || menuOpen) && "bg-sidebar-accent",
        )}
      >
        <button
          type="button"
          aria-current={selected ? "page" : undefined}
          onClick={(event) => actions.open(info.id, event.altKey)}
          {...threadButton(info.id)}
          className="flex min-w-0 flex-1 items-start gap-2 rounded-lg py-1.5 pr-8 pl-2.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring"
        >
          <span className="mt-0.5 flex">
            <RunStateIcon
              state={state}
              stopped={info.stopped === true}
              named={fact !== undefined}
            />
          </span>
          <span className="flex min-w-0 flex-1 flex-col">
            <span
              className={cn(
                "truncate text-sm",
                state.kind === "unread" || state.kind === "waiting"
                  ? "font-semibold"
                  : idle && !selected
                    ? "text-foreground/85"
                    : "",
              )}
            >
              {info.title}
            </span>
            {fact === undefined ? null : (
              <span
                className={cn(
                  "truncate text-xs",
                  fact.tone === "warning"
                    ? "text-warning"
                    : fact.tone === "danger"
                      ? "text-destructive"
                      : "text-muted-foreground",
                )}
              >
                {fact.text}
              </span>
            )}
          </span>
          {idle ? (
            <span className="mt-0.5 shrink-0 text-xs text-muted-foreground tabular-nums group-hover/row:invisible">
              {ago(info.updatedAt, now)}
            </span>
          ) : null}
        </button>
        <MoreMenu
          label={`${info.title} options`}
          entries={menu}
          onOpenChange={setMenuOpen}
          className="top-1 right-0.5 h-7 rounded-md"
        />
      </div>
    </WithContextMenu>
  );
}
