// Home: the front door. It answers one question, shows only what waits on you, and keeps everything else below the
// fold until you want it. The scene behind it (drawn by the shell, under the rail and status bar) is lit by the real
// time of day. The composer sits on the horizon: "Anywhere" starts a loose chat, a project hands the message to that
// project's coordinator. At most three pills say what waits on you; each opens the screen where you decide. Below the
// fold, the cards are yours: Customize turns them on and off, orders them, and picks the scene and the greeting.
import type {
  ImageAttachment,
  ProviderState,
  Workspace,
} from "@workstation/protocol";
import {
  Button,
  ControlButton,
  cn,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Input,
  Kbd,
  SegmentedControl,
  StatusIcon,
  Switch,
} from "@workstation/ui";
import {
  ActivityIcon,
  ArrowDownIcon,
  ArrowUpIcon,
  ChevronDownIcon,
  ClockIcon,
  CpuIcon,
  FolderIcon,
  InboxIcon,
  LayoutGridIcon,
  LoaderIcon,
  PlusIcon,
  SearchIcon,
  SlidersHorizontalIcon,
} from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { useShell } from "@/app/shell.tsx";
import { useCommands, useShortcut } from "@/commands/CommandProvider.tsx";
import { type Attached, readImage } from "@/features/chat/Composer.tsx";
import { ProjectIcon } from "@/features/conversations/ProjectIcon.tsx";
import { elapsed, useUnreadSet } from "@/features/conversations/run-state.ts";
import { placeOf, workspaceApi } from "@/features/conversations/workspace.ts";
import { chooseEntry, useEntries } from "@/features/inbox/InboxPage.tsx";
import {
  gigabytes,
  useMachine,
  useUsageTotal,
} from "@/features/machines/use-machine.ts";
import { ModelControl } from "@/features/models/ModelControl.tsx";
import { settingOf } from "@/features/models/ThinkingPicker.tsx";
import { type Board, boardOf } from "@/features/projects/board.ts";
import { ago } from "@/features/projects/ProjectBoard.tsx";
import { LatestResults, useNow } from "@/features/projects/ProjectPage.tsx";
import { openProjectPage } from "@/features/projects/project-page.ts";
import { nextText } from "@/features/schedules/form.ts";
import { useSchedules } from "@/features/schedules/use-schedules.ts";
import { openStudio, useStudios } from "@/features/studios/runtime.ts";
import { Card, Quiet } from "./card.tsx";
import { BranchPicker, GitActivityCard, GitHubCard } from "./git-cards.tsx";
import { type CardId, HOME_CARDS, setHome, useHome } from "./home.ts";
import { partOfDay, SCENES, Scene } from "./Scene.tsx";

/** The scene behind Home, for the shell to draw under the rail and status bar. */
export function HomeBackdrop() {
  const home = useHome();
  if (home.scene === "none") return null;
  return <Scene scene={home.scene} />;
}

export function HomePage({
  workspace,
  onOpen: open,
  onStartLoose,
  providers,
}: {
  workspace: Workspace | undefined;
  onOpen: (id: number) => void;
  /** Starts a conversation outside every project; a problem to show, or undefined when it started. */
  onStartLoose: (
    text: string,
    images: readonly ImageAttachment[],
  ) => Promise<string | undefined>;
  /** Models and the defaults new conversations start with. */
  providers?: ProviderState | undefined;
}) {
  // What Home opens shows under Projects.
  const shell = useShell();
  const onOpen = (id: number) => {
    shell.selectActivity("conversations");
    open(id);
  };
  const unread = useUnreadSet();
  const now = useNow(30_000);
  const home = useHome();
  const [customizing, setCustomizing] = useState(false);
  const { run } = useCommands();
  const paletteKey = useShortcut("palette.show");
  const board =
    workspace === undefined ? undefined : boardOf(workspace, undefined, unread);
  const date = new Date(now);
  const name = home.name.trim();
  const athena = workspace?.profile.name ?? "Athena";
  const question =
    home.greeting === "none"
      ? undefined
      : home.greeting === "athena"
        ? `${athena} is here${name === "" ? "" : `, ${name}`}. What's next?`
        : `What should we work on${name === "" ? "" : `, ${name}`}?`;
  const cards: Record<CardId, ReactNode> =
    workspace === undefined || board === undefined
      ? ({} as Record<CardId, ReactNode>)
      : {
          working: (
            <WorkingNow
              workspace={workspace}
              board={board}
              now={now}
              onOpen={onOpen}
            />
          ),
          usage: <UsageCard />,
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
          studios: <Studios />,
          machine: <Machine />,
          git: <GitActivityCard />,
          pulls: <GitHubCard kind="pulls" />,
          issues: <GitHubCard kind="issues" />,
          inbox: (
            <Arrived
              workspace={workspace}
              now={now}
              onOpen={() => shell.selectActivity("inbox")}
            />
          ),
          schedules: <ComingUp now={now} />,
          results: (
            <LatestResults
              board={board}
              now={now}
              onOpen={onOpen}
              onNew={undefined}
            />
          ),
        };
  const shown = home.order.filter((id) => !home.hidden.includes(id));
  const waiting =
    board === undefined ? [] : [...board.waiting, ...board.failed].slice(0, 3);
  return (
    <div className="h-full overflow-y-auto">
      <section
        aria-label="Home"
        className="relative flex min-h-[52svh] flex-col items-center justify-center gap-4 px-6 pt-8 pb-10"
      >
        <Button
          variant="ghost"
          size="sm"
          aria-label="Search"
          onClick={() => run("palette.show")}
          className="absolute top-3 right-4 bg-black/30 text-white/80 ring-1 ring-white/10 backdrop-blur-md hover:bg-black/45 hover:text-white"
        >
          <SearchIcon />
          Search
          {paletteKey === undefined ? null : (
            <Kbd className="ml-1 h-4 bg-white/10 text-[10px] text-white/70">
              {paletteKey}
            </Kbd>
          )}
        </Button>
        <p className="text-xs text-white/70 drop-shadow">
          {partOfDay(date)} ·{" "}
          {date.toLocaleTimeString(undefined, {
            hour: "numeric",
            minute: "2-digit",
          })}
        </p>
        {question === undefined ? null : (
          <h1 className="text-center text-2xl font-semibold tracking-tight text-white drop-shadow-md sm:text-3xl">
            {question}
          </h1>
        )}
        <HomeComposer
          workspace={workspace}
          onStartLoose={onStartLoose}
          providers={providers}
          onOpen={onOpen}
        />
        {waiting.length === 0 ? null : (
          <ul
            aria-label="Waiting on you"
            className="flex max-w-2xl flex-wrap justify-center gap-2"
          >
            {waiting.map((card) => {
              const project = placeOf(workspace, card.conversation.id).project;
              return (
                <li key={card.conversation.id}>
                  <button
                    type="button"
                    onClick={() => onOpen(card.conversation.id)}
                    className="flex h-7 items-center gap-2 rounded-full bg-black/45 px-3 text-xs text-white/90 ring-1 ring-white/10 backdrop-blur-md outline-none hover:bg-black/60 focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <StatusIcon
                      status={
                        card.state.kind === "failed" ? "failed" : "waiting"
                      }
                      className="size-3"
                    />
                    {project === undefined ? null : (
                      <span className="text-white/60">{project.name}</span>
                    )}
                    <span className="max-w-56 truncate">
                      {card.conversation.title}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </section>
      <div className="mx-auto flex w-full max-w-[54rem] flex-col gap-3 px-6 pb-10">
        <div className="flex justify-end">
          <Button
            variant="ghost"
            size="sm"
            aria-pressed={customizing}
            onClick={() => setCustomizing((value) => !value)}
          >
            <SlidersHorizontalIcon />
            Customize
          </Button>
        </div>
        {customizing ? <Customize athena={athena} /> : null}
        {workspace === undefined ? (
          <p className="text-sm text-muted-foreground">Reading…</p>
        ) : shown.length === 0 ? null : (
          // A bento: six columns on a wide screen, each card a third or half of a row, Working now two rows tall. Cells
          // in a row stretch to its tallest, and each card fills its cell, so a row reads as one height.
          <div className="grid min-w-0 grid-flow-row-dense grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-6">
            {shown.map((id) => (
              <div key={id} className={cn("min-w-0", SPANS[id])}>
                {cards[id]}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

/** How much of the six-column row each card takes on a wide screen. */
const SPANS: Record<CardId, string> = {
  working: "lg:col-span-3 lg:row-span-2",
  usage: "lg:col-span-3",
  projects: "lg:col-span-3",
  git: "lg:col-span-2",
  pulls: "lg:col-span-2",
  issues: "lg:col-span-2",
  machine: "lg:col-span-3",
  studios: "lg:col-span-3",
  inbox: "lg:col-span-3",
  schedules: "lg:col-span-3",
  results: "lg:col-span-3",
};

/** The composer on the horizon: a message and where it goes. */
function HomeComposer({
  workspace,
  onStartLoose,
  onOpen,
  providers,
}: {
  workspace: Workspace | undefined;
  onStartLoose: (
    text: string,
    images: readonly ImageAttachment[],
  ) => Promise<string | undefined>;
  onOpen: (id: number) => void;
  providers: ProviderState | undefined;
}) {
  const [text, setText] = useState("");
  const [images, setImages] = useState<Attached[]>([]);
  const picker = useRef<HTMLInputElement>(null);
  const [projectId, setProjectId] = useState<string>();
  const [sending, setSending] = useState(false);
  const [problem, setProblem] = useState<string>();
  const project = workspace?.projects.find((item) => item.id === projectId);
  const send = async () => {
    const message = text.trim();
    if (message === "" || sending) return;
    setSending(true);
    setProblem(undefined);
    let failed: string | undefined;
    const attached = images.map(({ mimeType, data }) => ({ mimeType, data }));
    if (project === undefined) failed = await onStartLoose(message, attached);
    else {
      // A project's work goes to its coordinator, which decides who does it.
      const opened = await workspaceApi.openProjectCoordinator(project.id);
      if ("id" in opened) {
        const response = await fetch(
          `/api/conversations/${opened.id}/messages`,
          {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              clientId: crypto.randomUUID(),
              text: message,
              ...(attached.length === 0 ? {} : { images: attached }),
            }),
          },
        ).catch(() => undefined);
        if (response?.ok === true) onOpen(opened.id);
        else failed = "Core did not take the message.";
      } else failed = opened.problem;
    }
    setSending(false);
    if (failed === undefined) {
      setText("");
      setImages([]);
    }
    setProblem(failed);
  };
  return (
    <div className="w-full max-w-2xl">
      <div className="rounded-2xl bg-background/80 p-2 shadow-2xl ring-1 ring-white/10 backdrop-blur-xl">
        <textarea
          aria-label="Message"
          rows={2}
          value={text}
          placeholder="Describe a task, ask Athena, or open a studio…"
          onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey) {
              event.preventDefault();
              void send();
            }
          }}
          className="block w-full resize-none bg-transparent px-2 py-1.5 text-sm outline-none placeholder:text-muted-foreground"
        />
        {images.length === 0 ? null : (
          <div className="flex flex-wrap gap-1.5 px-2 pb-1.5">
            {images.map((image, index) => (
              <button
                type="button"
                key={image.url}
                aria-label="Remove this image"
                onClick={() =>
                  setImages(images.filter((_, at) => at !== index))
                }
                className="size-12 overflow-hidden rounded-lg ring-1 ring-border"
              >
                <img
                  src={image.url}
                  alt=""
                  className="size-full object-cover"
                />
              </button>
            ))}
          </div>
        )}
        <div className="flex items-center gap-1">
          <ControlButton
            label="Add images"
            variant="ghost"
            size="icon-sm"
            onClick={() => picker.current?.click()}
          >
            <PlusIcon />
          </ControlButton>
          <input
            ref={picker}
            type="file"
            accept="image/png,image/jpeg,image/gif,image/webp"
            multiple
            className="hidden"
            onChange={async (event) => {
              const files = [...(event.target.files ?? [])].slice(
                0,
                8 - images.length,
              );
              event.target.value = "";
              const read = await Promise.all(files.map(readImage)).catch(
                () => [],
              );
              setImages((current) => [...current, ...read]);
            }}
          />
          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <Button variant="ghost" size="xs" className="font-normal" />
              }
            >
              {project === undefined ? (
                <FolderIcon />
              ) : (
                <ProjectIcon icon={project.icon} color={project.color} />
              )}
              {project?.name ?? "Anywhere"}
              <ChevronDownIcon />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="min-w-48">
              <DropdownMenuGroup>
                <DropdownMenuLabel>Where it goes</DropdownMenuLabel>
              </DropdownMenuGroup>
              <DropdownMenuItem onClick={() => setProjectId(undefined)}>
                <FolderIcon />
                Anywhere: a loose chat
              </DropdownMenuItem>
              {(workspace?.projects.length ?? 0) === 0 ? null : (
                <DropdownMenuSeparator />
              )}
              {workspace?.projects.map((item) => (
                <DropdownMenuItem
                  key={item.id}
                  onClick={() => setProjectId(item.id)}
                >
                  <ProjectIcon icon={item.icon} color={item.color} />
                  {item.name}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
          {project === undefined ? null : (
            <BranchPicker key={project.id} projectId={project.id} />
          )}
          <span className="flex-1" />
          <ModelControl state={settingOf(providers, undefined)} />
          <Button
            size="icon-sm"
            className="rounded-full"
            aria-label="Send"
            disabled={text.trim() === "" || sending}
            onClick={() => void send()}
          >
            <ArrowUpIcon />
          </Button>
        </div>
      </div>
      {problem === undefined ? null : (
        <p role="alert" className="mt-2 text-center text-xs text-destructive">
          {problem}
        </p>
      )}
    </div>
  );
}

const ROW =
  "flex w-full items-center gap-2 rounded-md px-1 py-1 text-left text-sm outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring";

function WorkingNow({
  workspace,
  board,
  now,
  onOpen,
}: {
  workspace: Workspace;
  board: Board;
  now: number;
  onOpen: (id: number) => void;
}) {
  return (
    <Card icon={<LoaderIcon />} title="Working now">
      {board.working.length === 0 ? (
        <Quiet>Nothing is running. Started work shows here.</Quiet>
      ) : (
        <ul className="flex flex-col">
          {board.working.slice(0, 4).map((card) => {
            const project = placeOf(workspace, card.conversation.id).project;
            const since = card.conversation.busySince;
            return (
              <li key={card.conversation.id}>
                <button
                  type="button"
                  className={ROW}
                  onClick={() => onOpen(card.conversation.id)}
                >
                  <StatusIcon status="working" className="size-3.5" />
                  <span className="min-w-0 flex-1 truncate">
                    {card.conversation.title}
                  </span>
                  <span className="shrink-0 text-xs text-muted-foreground">
                    {[
                      project?.name,
                      since === undefined ? undefined : elapsed(now - since),
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}

const compact = new Intl.NumberFormat(undefined, {
  notation: "compact",
  maximumFractionDigits: 1,
});

function UsageCard() {
  const shell = useShell();
  const usage = useUsageTotal();
  const total = usage?.total;
  return (
    <Card icon={<ActivityIcon />} title="Usage">
      {total === undefined ? (
        <Quiet>Reading…</Quiet>
      ) : total.totalTokens === 0 ? (
        <Quiet>Nothing spent yet.</Quiet>
      ) : (
        <button
          type="button"
          onClick={() => shell.selectActivity("activity")}
          className="flex flex-col items-start gap-1 rounded-md text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <span className="text-2xl font-semibold tabular-nums">
            {compact.format(total.totalTokens)}
          </span>
          <span className="text-xs text-muted-foreground">
            tokens on this machine
            {total.cost > 0
              ? ` · $${total.cost.toFixed(2)} at list prices`
              : ""}
          </span>
        </button>
      )}
    </Card>
  );
}

/** Each project with its count of what runs or waits. */
function Projects({
  workspace,
  board,
  onProject,
}: {
  workspace: Workspace;
  board: Board;
  onProject: (id: string) => void;
}) {
  const of = (projectId: string, cards: Board[keyof Board]) =>
    cards.filter(
      (card) =>
        placeOf(workspace, card.conversation.id).project?.id === projectId,
    ).length;
  return (
    <Card icon={<FolderIcon />} title="Projects">
      {workspace.projects.length === 0 ? (
        <Quiet>No projects yet. A folder becomes one.</Quiet>
      ) : (
        <ul className="flex flex-col">
          {workspace.projects.slice(0, 5).map((project) => {
            const running = of(project.id, board.working);
            const waiting = of(project.id, [...board.waiting, ...board.failed]);
            return (
              <li key={project.id}>
                <button
                  type="button"
                  className={ROW}
                  onClick={() => onProject(project.id)}
                >
                  <ProjectIcon icon={project.icon} color={project.color} />
                  <span className="min-w-0 flex-1 truncate">
                    {project.name}
                  </span>
                  <span
                    className={cn(
                      "shrink-0 text-xs",
                      waiting > 0
                        ? "text-warning"
                        : running > 0
                          ? "text-info"
                          : "text-muted-foreground",
                    )}
                  >
                    {waiting > 0
                      ? `${waiting} need${waiting === 1 ? "s" : ""} you`
                      : running > 0
                        ? `${running} running`
                        : "quiet"}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}

function Studios() {
  const shell = useShell();
  const { list, loaded } = useStudios();
  const on = list?.studios.filter((studio) => studio.enabled) ?? [];
  return (
    <Card icon={<LayoutGridIcon />} title="Studios">
      {on.length === 0 ? (
        <Quiet>No studio is on. Studios turn on in Preferences.</Quiet>
      ) : (
        <ul className="flex flex-col">
          {on.map((studio) => {
            const screen = loaded[studio.id]?.screens[0];
            return (
              <li key={studio.id}>
                <button
                  type="button"
                  className={ROW}
                  onClick={() =>
                    screen === undefined
                      ? shell.selectActivity("studios")
                      : openStudio({
                          studio: studio.id,
                          screen: screen.id,
                          params: {},
                        })
                  }
                >
                  <StatusIcon
                    status={screen === undefined ? "asleep" : "working"}
                    className={cn(
                      "size-3.5",
                      screen !== undefined && "animate-none text-success",
                    )}
                  />
                  <span className="min-w-0 flex-1 truncate">{studio.name}</span>
                  <span className="shrink-0 text-xs text-muted-foreground">
                    {screen === undefined ? "asleep" : "awake"}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}

function Machine() {
  const machine = useMachine();
  return (
    <Card icon={<CpuIcon />} title="This computer">
      {machine === undefined ? (
        <Quiet>Reading…</Quiet>
      ) : (
        <>
          <div className="flex flex-col gap-0.5">
            <p className="flex items-center gap-2 text-sm font-medium">
              <span className="size-1.5 rounded-full bg-success" />
              {machine.hostname}
            </p>
            <p className="pl-3.5 text-xs text-muted-foreground">
              {machine.cores === undefined
                ? ""
                : `${machine.cores} ${machine.cores === 1 ? "core" : "cores"} · `}
              {Math.round(machine.memoryTotal / 1024 ** 3)} GB memory
              {machine.diskTotal === undefined
                ? ""
                : ` · ${Math.round(machine.diskTotal / 1024 ** 3)} GB disk`}
            </p>
          </div>
          <div className="mt-auto grid grid-cols-3 gap-4 text-xs text-muted-foreground">
            <Meter label="CPU" value={machine.cpu / 100} />
            <Meter
              label="Memory"
              value={machine.memoryUsed / Math.max(1, machine.memoryTotal)}
              hint={`${gigabytes(machine.memoryUsed)} of ${gigabytes(machine.memoryTotal)}`}
            />
            {machine.diskTotal === undefined ||
            machine.diskUsed === undefined ? null : (
              <Meter
                label="Disk"
                value={machine.diskUsed / Math.max(1, machine.diskTotal)}
                hint={`${gigabytes(machine.diskUsed)} of ${gigabytes(machine.diskTotal)}`}
              />
            )}
          </div>
        </>
      )}
    </Card>
  );
}

function Meter({
  label,
  value,
  hint,
}: {
  label: string;
  value: number;
  hint?: string;
}) {
  const percent = Math.round(Math.min(1, value) * 100);
  return (
    <div className="flex flex-col gap-1.5" title={hint}>
      <span className="flex justify-between gap-2">
        <span>{label}</span>
        <span className="tabular-nums">{percent}%</span>
      </span>
      <span className="h-1 overflow-hidden rounded-full bg-foreground/10">
        <span
          className={cn(
            "block h-full rounded-full",
            value >= 0.85 ? "bg-warning" : "bg-foreground/50",
          )}
          style={{ width: `${percent}%` }}
        />
      </span>
    </div>
  );
}

function Arrived({
  workspace,
  now,
  onOpen,
}: {
  workspace: Workspace;
  now: number;
  onOpen: () => void;
}) {
  // The same entries as the Inbox: what needs you first, then the rest of today.
  const { entries } = useEntries(workspace);
  const items = [
    ...entries.needs,
    ...entries.today.filter((entry) => !entries.needs.includes(entry)),
  ].slice(0, 4);
  return (
    <Card icon={<InboxIcon />} title="Inbox">
      {items.length === 0 ? (
        <Quiet>
          Nothing arrived. Questions, failures and reports land here.
        </Quiet>
      ) : (
        <ul className="flex flex-col">
          {items.map((item) => (
            <li key={item.key}>
              <button
                type="button"
                className={ROW}
                onClick={() => {
                  chooseEntry(item.key);
                  onOpen();
                }}
              >
                {entries.needs.includes(item) ? (
                  <span className="size-1.5 shrink-0 rounded-full bg-warning" />
                ) : null}
                <span
                  className={cn(
                    "min-w-0 flex-1 truncate",
                    item.unread && "font-semibold",
                  )}
                >
                  {item.title}
                </span>
                <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                  {ago(item.at, now)}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function ComingUp({ now }: { now: number }) {
  const store = useSchedules();
  const next = (store.schedules ?? [])
    .filter((schedule) => schedule.nextAt !== undefined)
    .sort((a, b) => (a.nextAt ?? 0) - (b.nextAt ?? 0))
    .slice(0, 4);
  return (
    <Card icon={<ClockIcon />} title="Coming up">
      {store.schedules === undefined ? (
        <Quiet>Reading…</Quiet>
      ) : next.length === 0 ? (
        <Quiet>Nothing scheduled.</Quiet>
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
    </Card>
  );
}

/** Customize lives where you look: the cards, the scene, the greeting and your name, changed in place. */
function Customize({ athena }: { athena: string }) {
  const home = useHome();
  const [name, setName] = useState(home.name);
  useEffect(() => setName(home.name), [home.name]);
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
      className="grid gap-6 rounded-xl bg-muted/50 p-4 md:grid-cols-2"
    >
      <div className="flex flex-col gap-1">
        <h2 className="pb-1 text-xs font-medium text-muted-foreground">
          Cards
        </h2>
        {home.order.map((id, index) => {
          const card = HOME_CARDS.find((item) => item.id === id);
          if (card === undefined) return null;
          const on = !home.hidden.includes(id);
          return (
            <div key={id} className="flex items-center gap-3 py-0.5 text-sm">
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
                size="icon-xs"
                aria-label={`Move ${card.title} up`}
                disabled={index === 0}
                onClick={() => move(id, -1)}
              >
                <ArrowUpIcon />
              </Button>
              <Button
                variant="ghost"
                size="icon-xs"
                aria-label={`Move ${card.title} down`}
                disabled={index === home.order.length - 1}
                onClick={() => move(id, 1)}
              >
                <ArrowDownIcon />
              </Button>
            </div>
          );
        })}
      </div>
      <div className="flex flex-col gap-4">
        <div className="flex flex-col gap-2">
          <h2 className="text-xs font-medium text-muted-foreground">Scene</h2>
          <SegmentedControl
            label="Scene"
            value={home.scene}
            options={SCENES.map((scene) => ({
              value: scene.id,
              label: scene.title,
            }))}
            onChange={(scene) => setHome({ ...home, scene })}
          />
          <p className="text-xs text-muted-foreground">
            Lit by the real sun and moon where you are.
          </p>
        </div>
        <div className="flex flex-col gap-2">
          <h2 className="text-xs font-medium text-muted-foreground">
            Greeting
          </h2>
          <SegmentedControl
            label="Greeting"
            value={home.greeting}
            options={[
              { value: "question", label: "Question" },
              { value: "athena", label: athena },
              { value: "none", label: "None" },
            ]}
            onChange={(greeting) => setHome({ ...home, greeting })}
          />
        </div>
        <div className="flex flex-col gap-2">
          <label
            htmlFor="home-name"
            className="text-xs font-medium text-muted-foreground"
          >
            Your name
          </label>
          <Input
            id="home-name"
            value={name}
            placeholder="Left out when empty"
            maxLength={60}
            onChange={(event) => setName(event.target.value)}
            onBlur={() => setHome({ ...home, name })}
          />
        </div>
      </div>
    </section>
  );
}
