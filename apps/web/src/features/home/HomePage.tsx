// Home: the front door. It answers one question, shows only what waits on you, and keeps everything else below the
// fold until you want it. The scene behind it (drawn by the shell, under the rail and status bar) is lit by the real
// time of day. The composer sits on the horizon and talks only to Athena: Enter hands her the message and
// opens her conversation. Pills under it say what needs you: the Inbox's own entries, each opened there. Below the
// fold are its widgets, arranged as the owner likes.

import type { ProviderState, Workspace } from "@workstation/protocol";
import { Button, Kbd, StatusIcon } from "@workstation/ui";
import { SearchIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { useCommands, useShortcut } from "@/commands/CommandProvider.tsx";
import {
  chooseEntry,
  type Entry,
  entryStatus,
  useNeedsYou,
} from "@/features/inbox/inbox-entries.ts";
import { arrange, useWidgetState } from "@/features/widgets/surfaces.ts";
import { WidgetGrid } from "@/features/widgets/WidgetGrid.tsx";
import { boardOf } from "@/state/board.ts";
import { useUnreadSet } from "@/state/run-state.ts";
import { useShell } from "@/state/shell.ts";
import "./app-widgets.tsx";
import { HomeComposer } from "./HomeComposer.tsx";
import { greetingText, useHome } from "./home.ts";
import { takeOldLayout } from "./old-hidden.ts";
import { dayAndTime, Scene } from "./Scene.tsx";
import { ScenePopover } from "./ScenePopover.tsx";

/** How many pills name what needs you before the rest become a count. */
const PILLS = 3;
const PILL =
  "flex h-7 items-center gap-2 rounded-full bg-black/45 px-3 text-xs text-white/90 ring-1 ring-white/10 backdrop-blur-md outline-none hover:bg-black/60 focus-visible:ring-2 focus-visible:ring-ring";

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
  const placed = useWidgetState();
  useEffect(() => {
    if (placed === undefined || placed.surfaces.home !== undefined) return;
    const old = takeOldLayout();
    if (old !== undefined) void arrange("home", old);
  }, [placed]);
  const needsYou = useNeedsYou(workspace);
  const openEntry = (entry?: Entry) => {
    if (entry !== undefined) chooseEntry(entry.key);
    shell.selectActivity("inbox");
  };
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
        {needsYou.length === 0 ? null : (
          <ul
            aria-label="Needs you"
            className="flex max-w-2xl flex-wrap justify-center gap-2"
          >
            {needsYou.slice(0, PILLS).map((entry) => (
              <li key={entry.key}>
                <button
                  type="button"
                  onClick={() => openEntry(entry)}
                  className={PILL}
                >
                  <StatusIcon status={entryStatus(entry)} dot />
                  <span className="text-white/60">{entry.from}</span>
                  <span className="max-w-56 truncate">{entry.title}</span>
                </button>
              </li>
            ))}
            {needsYou.length <= PILLS ? null : (
              <li>
                <button
                  type="button"
                  onClick={() => openEntry()}
                  className={PILL}
                >
                  {needsYou.length - PILLS} more
                </button>
              </li>
            )}
          </ul>
        )}
      </section>
      <div className="mx-auto px-6 pb-10 lg:w-2/3">
        {workspace === undefined || board === undefined ? (
          <p className="text-sm text-muted-foreground">Reading…</p>
        ) : (
          <WidgetGrid
            surface="home"
            host={{ workspace, board, onOpen }}
            tools={<ScenePopover />}
          />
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
