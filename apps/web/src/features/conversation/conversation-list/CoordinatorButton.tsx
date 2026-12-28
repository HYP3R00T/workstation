// The coordinator at the top of the conversation list: its face on a tint of its own colour, and under its name what it
// is doing. The one coloured block of the list, so it is found at once.
import type { Workspace } from "@workstation/protocol";
import { cn } from "@workstation/ui";
import { SquarePlusIcon } from "lucide-react";
import { type CSSProperties, useEffect, useRef, useState } from "react";
import { faceParts } from "@/components/faces/face-parts.ts";
import { type FaceHandle, LiveFace } from "@/components/faces/LiveFace.tsx";
import { useProjectColor } from "@/components/ProjectIcon.tsx";
import { runState } from "@/state/conversations/run-state.ts";
import { threadButton } from "@/state/conversations/threads-ahead.ts";
import { asksBehind } from "@/state/window/tabs.ts";
import { lastVisit, presenceOf, SLEEPS_AFTER_MS } from "./coordinator-mood.ts";
import { WithContextMenu } from "./list-menus.tsx";
import type { Actions } from "./list-types.ts";
import { RunStateIcon } from "./RunStateMark.tsx";
import { useGaze, useJoy, useNews } from "./use-face.ts";

/** Draws anew at the moment it falls asleep. */
function useBedtime(visit: number | undefined): void {
  const [, draw] = useState(0);
  useEffect(() => {
    const left = (visit ?? 0) + SLEEPS_AFTER_MS - Date.now();
    if (left <= 0) return;
    const timer = setTimeout(() => draw((count) => count + 1), left + 1000);
    return () => clearTimeout(timer);
  }, [visit]);
}

export function CoordinatorButton({
  workspace,
  selected,
  actions,
}: {
  workspace: Workspace;
  /** The coordinator's conversation is the one on screen. */
  selected: boolean;
  actions: Actions;
}) {
  const { profile, coordinator } = workspace;
  const own = workspace.conversations.find((item) => item.id === coordinator);
  const visit = lastVisit.use();
  useBedtime(visit);
  const presence = presenceOf(workspace, {
    unread: actions.unread.has(coordinator),
    visit: selected ? Date.now() : visit,
    now: Date.now(),
  });
  const { mood, line } = presence;
  const state =
    own === undefined
      ? undefined
      : runState(own, actions.unread.has(coordinator));
  const needsLook =
    state?.kind === "waiting" ||
    state?.kind === "failed" ||
    state?.kind === "unread";

  const box = useRef<HTMLDivElement>(null);
  const face = useRef<FaceHandle>(null);
  const [over, setOver] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [joy, greet] = useJoy();
  useNews(face, presence, selected);

  // Opened, by a click here or any other way: it is glad, and twice as glad when it had been asleep.
  const was = useRef({ selected, mood });
  useEffect(() => {
    const before = was.current;
    was.current = { selected, mood };
    if (!selected || before.selected || mood === "working" || mood === "asking")
      return;
    const hops = before.mood === "asleep" ? 2 : 1;
    greet(hops);
    face.current?.hop(hops);
  }, [selected, mood, greet]);

  useGaze(face, {
    area: () => box.current?.parentElement,
    middle: () => {
      const place = box.current?.getBoundingClientRect();
      return place && { x: place.left + 29, y: place.top + 33 };
    },
    follows: mood !== "working" && mood !== "asleep" && !joy,
    // Beside the open conversation, it looks that way.
    rest: mood === "working" ? undefined : selected ? 1 : 0,
  });

  const shown = joy
    ? "joy"
    : mood === "asleep" && over
      ? "peeking"
      : mood === "calm" && (over || selected)
        ? "attentive"
        : mood;
  const body = faceParts(profile.avatar, useProjectColor(profile.color)).colors
    .body;
  return (
    <div
      ref={box}
      className="shrink-0 pt-1.5 pb-2"
      onPointerEnter={() => setOver(true)}
      onPointerLeave={() => setOver(false)}
    >
      <WithContextMenu
        entries={[
          {
            kind: "item",
            label: "Open in a new tab",
            icon: <SquarePlusIcon />,
            run: () => actions.open(coordinator, true),
          },
        ]}
        onOpenChange={setMenuOpen}
      >
        <button
          type="button"
          aria-current={selected ? "page" : undefined}
          onClick={(event) => actions.open(coordinator, asksBehind(event))}
          onAuxClick={(event) => {
            if (event.button === 1) actions.open(coordinator, true);
          }}
          {...threadButton(coordinator)}
          style={{ "--face": body } as CSSProperties}
          className={cn(
            "mx-1.5 flex h-13.5 w-[calc(100%-0.75rem)] items-center gap-2.5 rounded-lg pr-2.5 pl-2.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring",
            "bg-[color-mix(in_oklab,var(--face)_var(--tint),var(--sidebar))] [--tint:28%] dark:[--tint:16%] hover:[--tint:42%] dark:hover:[--tint:25%]",
            (selected || menuOpen) && "[--tint:42%] dark:[--tint:25%]",
          )}
        >
          <LiveFace
            ref={face}
            avatar={profile.avatar}
            color={profile.color}
            mood={shown}
            className="size-9"
          />
          <span className="min-w-0 flex-1">
            {/* Its mark is on this line, so the one below has room for its words in a narrow list too. */}
            <span className="flex items-center gap-2 text-sm font-semibold">
              <span className="min-w-0 flex-1 truncate">{profile.name}</span>
              {state === undefined || !needsLook ? null : (
                <RunStateIcon state={state} named />
              )}
            </span>
            <span
              className={cn(
                "block truncate text-xs text-foreground/80",
                needsLook && "font-medium text-foreground",
              )}
            >
              {line}
            </span>
          </span>
        </button>
      </WithContextMenu>
    </div>
  );
}
