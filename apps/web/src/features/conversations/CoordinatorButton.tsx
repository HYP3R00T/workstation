// The coordinator at the top of the conversation list: its face on a tint of its own colour, and under its name what it
// is doing. The one coloured block of the list, so it is found at once.
import type { Workspace } from "@workstation/protocol";
import { cn } from "@workstation/ui";
import { Columns2Icon } from "lucide-react";
import { type CSSProperties, useEffect, useRef, useState } from "react";
import { faceParts } from "@/components/face-parts.ts";
import { type FaceHandle, LiveFace } from "@/components/LiveFace.tsx";
import { useProjectColor } from "@/components/ProjectIcon.tsx";
import { runState } from "@/state/run-state.ts";
import { threadButton } from "@/state/threads-ahead.ts";
import { lastVisit, presenceOf, SLEEPS_AFTER_MS } from "./coordinator-mood.ts";
import { WithContextMenu } from "./list-menus.tsx";
import type { Actions } from "./list-types.ts";
import { RunStateIcon } from "./RunStateMark.tsx";
import { useJoy, useNews } from "./use-face.ts";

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

  // Its eyes follow the pointer while that is in the list. The face is measured once each time the pointer comes in.
  const follows = mood !== "working" && mood !== "asleep" && !joy;
  useEffect(() => {
    // Beside the open conversation, it looks that way.
    const home = () => face.current?.look(selected ? 1 : 0, 0);
    if (mood !== "working") home();
    const list = box.current?.parentElement;
    if (!follows || list == null) return;
    let middle: { x: number; y: number } | undefined;
    let frame = 0;
    const listening = new AbortController();
    const { signal } = listening;
    list.addEventListener(
      "pointermove",
      (event) => {
        if (frame !== 0 || event.pointerType === "touch") return;
        frame = requestAnimationFrame(() => {
          frame = 0;
          if (middle === undefined) {
            const place = box.current?.getBoundingClientRect();
            if (place === undefined) return;
            middle = { x: place.left + 29, y: place.top + 33 };
          }
          const x = event.clientX - middle.x;
          const y = event.clientY - middle.y;
          const far = Math.max(40, Math.hypot(x, y));
          face.current?.look(x / far, y / far);
        });
      },
      { passive: true, signal },
    );
    list.addEventListener(
      "pointerleave",
      () => {
        cancelAnimationFrame(frame);
        frame = 0;
        middle = undefined;
        home();
      },
      { signal },
    );
    return () => {
      listening.abort();
      cancelAnimationFrame(frame);
    };
  }, [follows, mood, selected]);

  const shown = joy
    ? "joy"
    : mood === "asleep" && over
      ? "peeking"
      : mood === "calm" && (over || selected)
        ? "attentive"
        : mood;
  const { body, ink } = faceParts(
    profile.avatar,
    useProjectColor(profile.color),
  ).colors;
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
            label: "Open to the side",
            icon: <Columns2Icon />,
            run: () => actions.open(coordinator, true),
          },
        ]}
        onOpenChange={setMenuOpen}
      >
        <button
          type="button"
          aria-current={selected ? "page" : undefined}
          onClick={(event) => actions.open(coordinator, event.altKey)}
          {...threadButton(coordinator)}
          style={{ "--face": body } as CSSProperties}
          className={cn(
            "mx-1.5 flex h-13.5 w-[calc(100%-0.75rem)] items-center gap-2.5 rounded-lg pr-2.5 pl-2.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring",
            "bg-[color-mix(in_oklab,var(--face)_var(--tint),var(--sidebar))] [--tint:28%] dark:[--tint:16%] hover:[--tint:42%] dark:hover:[--tint:25%]",
            (selected || menuOpen) && "[--tint:42%] dark:[--tint:25%]",
            // A dark face, which has light eyes, tints less, so the words on it stay readable in a light theme.
            ink === "#ffffff" &&
              (selected || menuOpen
                ? "[--tint:22%] hover:[--tint:22%]"
                : "[--tint:14%] hover:[--tint:22%]"),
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
