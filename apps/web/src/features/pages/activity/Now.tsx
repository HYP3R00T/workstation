// What is at work now, each piece of work in one row with what it does at this moment; what waits for the owner first.
// Helpers fold into the work they belong to. A number that Core cannot know, as of work from before it started, is left
// out.
import type {
  LiveWork,
  StudioJobInfo,
  SubagentInfo,
  Workspace,
} from "@workstation/protocol";
import { Button, cn, ErrorLine } from "@workstation/ui";
import {
  ChevronRightIcon,
  LayoutGridIcon,
  MessageCircleIcon,
} from "lucide-react";
import { type ReactNode, useState } from "react";
import { Avatar } from "@/components/faces/Avatar.tsx";
import { ProjectIcon } from "@/components/ProjectIcon.tsx";
import { askToStopEverything } from "@/components/StopEverything.tsx";
import { useStudioJobs } from "@/features/apps/studios/runtime.ts";
import { useDoing } from "@/features/conversation/chat/steps/use-doing.ts";
import { useSubagents } from "@/features/conversation/chat/workers/WorkerTray.tsx";
import { titleOf } from "@/features/conversation/chat/workers/workers.ts";
import { doing, stands } from "@/features/conversation/tasks/task-text.ts";
import { call } from "@/lib/api.ts";
import { useNow } from "@/lib/use-now.ts";
import { elapsed } from "@/state/conversations/run-state.ts";
import { threadButton } from "@/state/conversations/threads-ahead.ts";
import { questionFor } from "@/state/workspace/questions.ts";
import { placeOf } from "@/state/workspace/workspace.ts";
import { useLive } from "./at-work.ts";
import {
  type LiveHelper,
  type LiveRow,
  liveRows,
  saysOf,
  stopRow,
} from "./live-rows.ts";
import { type ThingOf, useThings } from "./things.tsx";
import { ASKED, tokensText } from "./words.ts";

type Live = LiveWork[string];

export function Now({
  workspace,
  onOpen,
}: {
  workspace: Workspace | undefined;
  onOpen: (id: number) => void;
}) {
  const rows = liveRows(workspace);
  const studios = useStudioJobs();
  const now = useNow(1000);
  const live = useLive(workspace, rows.length > 0);
  const thingOf = useThings(
    workspace,
    Object.values(live ?? {}).flatMap(({ model }) => model ?? []),
    now,
  );
  const [problem, setProblem] = useState<string>();
  const jobs = studios.flatMap((studio) =>
    studio.jobs.map((job) => ({ studio, job })),
  );
  const count = (state: LiveRow["state"]) =>
    rows.filter((row) => row.state === state).length;
  const working =
    count("working") + jobs.filter(({ job }) => job.state === "running").length;
  const waiting = count("waiting");
  const counts = [
    working > 0 ? `${working} working` : undefined,
    waiting > 0
      ? `${waiting} wait${waiting === 1 ? "s" : ""} for you`
      : undefined,
  ].filter(Boolean);
  const any = rows.length + jobs.length > 0;
  return (
    <section aria-labelledby="activity-now">
      <div className="flex h-13 items-center gap-3">
        <h2 id="activity-now" className="text-[15px] font-medium">
          Now
        </h2>
        <span className="flex-1 text-[13.5px] text-muted-foreground tabular-nums">
          {counts.join(", ")}
        </span>
        {any ? (
          <Button
            variant="ghost"
            size="sm"
            className="-mr-2.5 text-muted-foreground"
            onClick={askToStopEverything}
          >
            Stop everything
          </Button>
        ) : null}
      </div>
      <ErrorLine className="text-sm">{problem}</ErrorLine>
      {any ? (
        <ul className="-mx-3">
          {rows.map((row) => (
            <WorkRow
              key={row.conversationId}
              row={row}
              live={live}
              thingOf={thingOf}
              workspace={workspace}
              now={now}
              onOpen={onOpen}
              onProblem={setProblem}
            />
          ))}
          {jobs.map(({ studio, job }) => (
            <JobRow
              key={`${studio.id} ${job.id}`}
              studio={studio}
              job={job}
              workspace={workspace}
              now={now}
              onProblem={setProblem}
            />
          ))}
        </ul>
      ) : (
        <p className="py-2.5 text-[14.5px] text-muted-foreground">
          Nothing is running.
        </p>
      )}
    </section>
  );
}

const FIGURE =
  "min-w-14 text-right text-[13.5px] whitespace-nowrap text-muted-foreground tabular-nums @min-[38rem]:min-w-19";

/** One row: its icon, two lines, tokens and time, and Stop in words where it is pointed at. */
function Row({
  icon,
  title,
  about,
  ran,
  line,
  figure,
  time,
  onOpen,
  ahead,
  onStop,
  children,
}: {
  icon: ReactNode;
  title: string;
  /** Beside the title: the project, and who asked. */
  about: string;
  /** The model and the account that answer. */
  ran?: ReactNode;
  line: ReactNode;
  figure: string | undefined;
  time: string | undefined;
  onOpen?: (() => void) | undefined;
  /** The conversation it opens, read while the pointer rests on it. */
  ahead?: number | undefined;
  onStop: () => Promise<void>;
  children?: ReactNode;
}) {
  const [stopping, setStopping] = useState(false);
  const name =
    "min-w-0 truncate rounded-sm text-left text-[15px] font-medium outline-none";
  return (
    <li>
      <div className="group/row relative grid min-h-15 grid-cols-[1.25rem_minmax(0,1fr)_auto_auto] items-center gap-x-3.5 rounded-xl px-3 py-2 @min-[38rem]:grid-cols-[1.25rem_minmax(0,1fr)_auto_auto_auto_3.5rem] hover:bg-foreground/5 has-[:focus-visible]:bg-foreground/5">
        <span className="flex justify-center">{icon}</span>
        <div className="flex min-w-0 flex-col gap-0.5">
          <div className="flex min-w-0 items-baseline gap-2.5">
            {onOpen === undefined ? (
              <span className={name}>{title}</span>
            ) : (
              // The button's area is the whole row, so a click anywhere on it opens.
              <button
                type="button"
                onClick={onOpen}
                {...(ahead === undefined ? {} : threadButton(ahead))}
                className={cn(
                  name,
                  "after:absolute after:inset-0 after:rounded-xl focus-visible:after:ring-2 focus-visible:after:ring-ring",
                )}
              >
                {title}
              </button>
            )}
            <span className="shrink-[2] truncate text-[13.5px] text-muted-foreground">
              {about}
            </span>
          </div>
          <div className="flex min-w-0 text-sm text-muted-foreground tabular-nums">
            {line}
          </div>
        </div>
        <span className="flex max-w-64 min-w-0 items-center gap-2 text-[13.5px] text-muted-foreground @max-[38rem]:hidden">
          {ran}
        </span>
        {/* Narrow, the time stands under the tokens. */}
        <div className="flex flex-col gap-0.5 @min-[38rem]:contents">
          <span className={FIGURE}>{figure}</span>
          <span className={cn(FIGURE, "@min-[38rem]:min-w-14")}>{time}</span>
        </div>
        <Button
          variant="ghost"
          size="sm"
          disabled={stopping}
          aria-label={`Stop ${title}`}
          className="relative opacity-0 group-hover/row:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-100"
          onClick={() => {
            setStopping(true);
            void onStop().finally(() => setStopping(false));
          }}
        >
          Stop
        </Button>
      </div>
      {children}
    </li>
  );
}

const SHIMMER = "shimmer shimmer-duration-2600";

function WorkRow({
  row,
  live,
  thingOf,
  workspace,
  now,
  onOpen,
  onProblem,
}: {
  row: LiveRow;
  live: LiveWork | undefined;
  thingOf: ThingOf;
  workspace: Workspace | undefined;
  now: number;
  onOpen: (id: number) => void;
  onProblem: (problem: string | undefined) => void;
}) {
  const { conversationId: id, state, busy, helpers } = row;
  const { conversation: info, project } = placeOf(workspace, id);
  const known = live?.[id];
  const athena = workspace !== undefined && id === workspace.coordinator;
  return (
    <Row
      icon={
        athena ? (
          <Avatar
            avatar={workspace.profile.avatar}
            color={workspace.profile.color}
            className="size-4.5"
          />
        ) : project === undefined ? (
          <MessageCircleIcon className="size-4.5 text-muted-foreground" />
        ) : (
          <ProjectIcon
            icon={project.icon}
            color={project.color}
            project={project.id}
            className="size-4.5"
          />
        )
      }
      title={athena ? workspace.profile.name : (info?.title ?? "A helper")}
      about={[
        project?.name,
        known?.by === undefined ? undefined : ASKED[known.by],
      ]
        .filter(Boolean)
        .join(" · ")}
      ran={<Ran known={known} thingOf={thingOf} />}
      line={<Doing row={row} workspace={workspace} now={now} />}
      figure={
        known?.tokens === undefined
          ? undefined
          : `${tokensText(known.tokens)} tokens`
      }
      time={
        state === "later" || known?.since === undefined
          ? undefined
          : elapsed(now - known.since)
      }
      onOpen={info === undefined ? undefined : () => onOpen(id)}
      ahead={info === undefined ? undefined : id}
      onStop={async () => onProblem(await stopRow(row))}
    >
      {helpers.length === 0 ? null : (
        <Helpers
          of={id}
          helpers={helpers}
          alone={!busy}
          live={live}
          thingOf={thingOf}
          workspace={workspace}
          now={now}
        />
      )}
    </Row>
  );
}

/** "Opus 5.6 · Account 1", with the provider's logo. */
function Ran({
  known,
  thingOf,
}: {
  known: Live | undefined;
  thingOf: ThingOf;
}) {
  if (known?.model === undefined) return null;
  const model = thingOf("model", { key: known.model });
  const account =
    known.account === undefined
      ? undefined
      : thingOf("account", { key: known.account }).beside;
  return (
    <>
      {model.icon("size-4")}
      <span className="truncate">
        {[model.name, account ?? model.beside].filter(Boolean).join(" · ")}
      </span>
    </>
  );
}

/** What it asks or does, in one line. */
function Doing({
  row,
  workspace,
  now,
}: {
  row: LiveRow;
  workspace: Workspace | undefined;
  now: number;
}) {
  const { conversationId: id, state, busy, helpers } = row;
  const listed = workspace?.conversations.some((item) => item.id === id);
  const step = useDoing(
    workspace,
    state === "working" && busy ? id : undefined,
    listed === true ? "conversations" : "agents",
  );
  const says = saysOf(row);
  if (state === "waiting") {
    const asked = [id, ...helpers.map((helper) => helper.id)]
      .map((one) =>
        typeof one === "number"
          ? questionFor(workspace, one)?.title
          : undefined,
      )
      .find((title) => title !== undefined);
    return (
      <span className="truncate text-info">
        {asked ?? "Waits for your answer"}
      </span>
    );
  }
  if (state === "parked")
    return <span className="truncate">You set its question aside</span>;
  if (state === "later")
    return (
      <span className="truncate">
        {says === undefined ? "Set for later" : stands(says, now)}
      </span>
    );
  return (
    <span className={cn("truncate", SHIMMER)}>
      {step ??
        (!busy && helpers.length > 0
          ? "Its helpers are still at it"
          : says === undefined
            ? "Working"
            : doing(says))}
    </span>
  );
}

function Helpers({
  of,
  helpers,
  alone,
  live,
  thingOf,
  workspace,
  now,
}: {
  of: number;
  helpers: readonly LiveHelper[];
  /** Only they work: the conversation itself is free. */
  alone: boolean;
  live: LiveWork | undefined;
  thingOf: ThingOf;
  workspace: Workspace | undefined;
  now: number;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div className="mb-1 ml-[2.6rem]">
      <Button
        variant="ghost"
        size="sm"
        aria-expanded={open}
        className="text-muted-foreground"
        onClick={() => setOpen(!open)}
      >
        <ChevronRightIcon
          className={cn("transition-transform", open && "rotate-90")}
        />
        {helpers.length} helper{helpers.length === 1 ? "" : "s"}
        {alone ? " at work" : ""}
      </Button>
      {open ? (
        <HelperList
          of={of}
          helpers={helpers}
          live={live}
          thingOf={thingOf}
          workspace={workspace}
          now={now}
        />
      ) : null}
    </div>
  );
}

/** Each with the task it was given. They have no Stop: only the work as a whole can be stopped. */
function HelperList({
  of,
  helpers,
  live,
  thingOf,
  workspace,
  now,
}: {
  of: number;
  helpers: readonly LiveHelper[];
  live: LiveWork | undefined;
  thingOf: ThingOf;
  workspace: Workspace | undefined;
  now: number;
}) {
  const agents = useSubagents(of, workspace);
  const taskOf = (id: number) =>
    agents?.find((agent: SubagentInfo) => agent.id === id)?.task;
  return (
    <ul className="mb-2 ml-3.5 border-l border-foreground/10 pl-1">
      {helpers.map((helper) => {
        const known: Live | undefined =
          helper.kind === "agent" ? live?.[helper.id] : undefined;
        const since = helper.kind === "inside" ? helper.since : known?.since;
        const asks = helper.kind === "agent" && helper.asks;
        return (
          <li
            key={helper.id}
            className="grid min-h-9 grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-x-3.5 rounded-lg @min-[38rem]:grid-cols-[minmax(0,1fr)_auto_auto_auto_3.5rem] px-3 text-sm"
          >
            <span className="truncate">
              {helper.kind === "inside"
                ? helper.title
                : titleOf(taskOf(helper.id) ?? "", "A helper of a helper")}
              {asks ? <span className="text-info"> asks you</span> : null}
            </span>
            <span className="truncate text-[13.5px] text-muted-foreground @max-[38rem]:hidden">
              {known?.model === undefined
                ? null
                : thingOf("model", { key: known.model }).name}
            </span>
            <span className={FIGURE}>
              {known?.tokens === undefined
                ? null
                : `${tokensText(known.tokens)} tokens`}
            </span>
            <span className={cn(FIGURE, "@min-[38rem]:min-w-14")}>
              {since === undefined ? null : elapsed(now - since)}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

function JobRow({
  studio,
  job,
  workspace,
  now,
  onProblem,
}: {
  studio: { id: string; name: string };
  job: StudioJobInfo;
  workspace: Workspace | undefined;
  now: number;
  onProblem: (problem: string | undefined) => void;
}) {
  const { label, text, progress, startedAt, state } = job;
  const project = workspace?.projects.find((item) => item.studio === studio.id);
  return (
    <Row
      icon={
        project === undefined ? (
          <LayoutGridIcon className="size-4.5 text-muted-foreground" />
        ) : (
          <ProjectIcon
            icon={project.icon}
            color={project.color}
            project={project.id}
            className="size-4.5"
          />
        )
      }
      title={label}
      about={`${studio.name} studio`}
      line={
        <span className={cn("truncate", state === "running" && SHIMMER)}>
          {text ?? (state === "waiting" ? "Waits its turn" : "Working")}
        </span>
      }
      figure={
        progress === undefined ? undefined : `${Math.floor(progress * 100)}%`
      }
      time={startedAt === undefined ? undefined : elapsed(now - startedAt)}
      onStop={async () =>
        onProblem(
          await call("POST", `/api/studios/${studio.id}/jobs/${job.id}/stop`),
        )
      }
    />
  );
}
