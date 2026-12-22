// Home: the front door. It answers one question, shows only what waits on you, and keeps everything else below the
// fold until you want it. The scene behind it (drawn by the shell, under the rail and status bar) is lit by the real
// time of day. The composer sits on the horizon and talks only to Athena: Enter hands her the message and
// opens her conversation. At most three pills say what waits on you; each opens the screen where you decide. Below the
// fold, the cards are yours: Customize shows or hides each one, and picks the scene.

import type { ProviderState, Workspace } from "@workstation/protocol";
import { Button, Kbd, StatusIcon } from "@workstation/ui";
import { SearchIcon } from "lucide-react";
import { type CSSProperties, type ReactNode, useEffect, useState } from "react";
import { useShell } from "@/app/shell-context.ts";
import { useCommands, useShortcut } from "@/commands/CommandProvider.tsx";
import { useUnreadSet } from "@/features/conversations/run-state.ts";
import { placeOf } from "@/features/conversations/workspace.ts";
import { boardOf } from "@/features/projects/board.ts";
import { LatestResults } from "@/features/projects/LatestResults.tsx";
import { openProjectPage } from "@/features/projects/project-page.ts";
import { useNow } from "@/features/projects/use-now.ts";
import { Customize } from "./Customize.tsx";
import { Machine, UsageCard } from "./facts-cards.tsx";
import { GitActivityCard, GitHubCard } from "./git-cards.tsx";
import { HomeComposer } from "./HomeComposer.tsx";
import { type CardId, greetingText, homeRows, useHome } from "./home.ts";
import { Arrived, ComingUp, Projects, Studios } from "./lists-cards.tsx";
import { dayAndTime, Scene } from "./Scene.tsx";
import { WorkingNow } from "./WorkingNow.tsx";

/** The scene behind Home, for the shell to draw under the rail and status bar. */
export function HomeBackdrop() {
  const home = useHome();
  if (home.scene === "none") return null;
  return <Scene scene={home.scene} />;
}

export function HomePage({
  workspace,
  providers,
  onOpen: open,
}: {
  workspace: Workspace | undefined;
  providers: ProviderState | undefined;
  onOpen: (id: number) => void;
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
  const { run } = useCommands();
  const paletteKey = useShortcut("palette.show");
  const board =
    workspace === undefined ? undefined : boardOf(workspace, undefined, unread);
  const date = useClock();
  const question = greetingText(
    home,
    workspace?.personalization?.nickname,
    workspace?.profile.name ?? "Athena",
  );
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
  const rows = homeRows(home.hidden);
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
        {home.clock ? (
          <p className="text-xs text-white/70 drop-shadow">
            {dayAndTime(date)}
          </p>
        ) : null}
        {question === undefined ? null : (
          <h1 className="text-center text-2xl font-semibold tracking-tight text-white drop-shadow-md sm:text-3xl">
            {question}
          </h1>
        )}
        <HomeComposer
          workspace={workspace}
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
                      dot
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
      <div className="mx-auto flex flex-col gap-3 px-6 pb-10 lg:w-2/3">
        <div className="flex justify-end">
          <Customize />
        </div>
        {workspace === undefined ? (
          <p className="text-sm text-muted-foreground">Reading…</p>
        ) : (
          // Fixed rows: each card keeps its place, and the cards left in a row share it evenly. A column may stack
          // cards (Usage over Projects, beside Working now); cells in a row stretch to its tallest.
          rows.map((row) => (
            <div
              key={row.flat().join()}
              className="grid min-w-0 grid-cols-1 gap-3 md:grid-cols-[repeat(var(--columns),minmax(0,1fr))]"
              style={{ "--columns": row.length } as CSSProperties}
            >
              {row.map((column) => (
                <div
                  key={column.join()}
                  className="flex min-w-0 flex-col gap-3 *:flex-1"
                >
                  {column.map((id) => (
                    <div key={id} className="min-w-0">
                      {cards[id]}
                    </div>
                  ))}
                </div>
              ))}
            </div>
          ))
        )}
      </div>
    </div>
  );
}

/**
 * The time for the line above the greeting: read again on each new minute, timed to the minute's start, and when the
 * page comes back into view (a hidden tab's timers are slowed), so it matches the device's clock. One render a minute.
 */
function useClock(): Date {
  const [date, setDate] = useState(() => new Date());
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const tick = () => {
      const now = new Date();
      setDate(now);
      timer = setTimeout(
        tick,
        60_000 - (now.getSeconds() * 1000 + now.getMilliseconds()) + 50,
      );
    };
    const onShow = () => {
      if (document.visibilityState !== "visible") return;
      clearTimeout(timer);
      tick();
    };
    tick();
    document.addEventListener("visibilitychange", onShow);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onShow);
    };
  }, []);
  return date;
}
