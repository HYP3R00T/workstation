// The coordinator in its own floating window, above whatever is open, without dimming it: move it by its title bar,
// size it from its corner. Its conversation streams on its own, beside the one in the main area. On a phone it fills
// the screen above the status bar.
import type { CoordinatorProfile } from "@workstation/protocol";
import { ControlButton, cn, useSidebar } from "@workstation/ui";
import { Maximize2Icon, MinusIcon } from "lucide-react";
import {
  type ReactNode,
  type PointerEvent as ReactPointerEvent,
  useEffect,
  useRef,
  useState,
} from "react";
import { useShell } from "@/app/shell.tsx";
import { Chat } from "@/features/chat/Chat.tsx";
import { useConversation } from "@/features/chat/use-conversation.ts";
import { Avatar } from "./Avatar.tsx";

/** What the launchers in the sidebar and status bar need: how it looks, and whether its window is open. */
export type CoordinatorControl = {
  profile: CoordinatorProfile | undefined;
  open: boolean;
  toggle: () => void;
};

type Box = { x: number; y: number; width: number; height: number };

const BOX_KEY = "workstation.coordinator.box";
const MIN_WIDTH = 320;
const MIN_HEIGHT = 360;
const STATUS_BAR = 32;

function defaultBox(): Box {
  const width = Math.min(440, window.innerWidth - 32);
  const height = Math.min(620, window.innerHeight - STATUS_BAR - 32);
  return {
    x: window.innerWidth - width - 16,
    y: window.innerHeight - STATUS_BAR - height - 8,
    width,
    height,
  };
}

/** Keeps the whole window on screen, above the status bar, on every side. */
function fit(box: Box): Box {
  const width = Math.max(MIN_WIDTH, Math.min(box.width, window.innerWidth));
  const height = Math.max(
    MIN_HEIGHT,
    Math.min(box.height, window.innerHeight - STATUS_BAR),
  );
  return {
    width,
    height,
    x: Math.max(0, Math.min(box.x, window.innerWidth - width)),
    y: Math.max(0, Math.min(box.y, window.innerHeight - STATUS_BAR - height)),
  };
}

function storedBox(): Box {
  try {
    const stored = JSON.parse(
      localStorage.getItem(BOX_KEY) ?? "null",
    ) as Box | null;
    return fit(stored ?? defaultBox());
  } catch {
    return defaultBox();
  }
}

/** Follows a pointer drag, from pointer down until it is let go. */
function drag(
  event: ReactPointerEvent,
  move: (dx: number, dy: number) => void,
  done: () => void,
) {
  if (event.button !== 0) return;
  event.preventDefault();
  const startX = event.clientX;
  const startY = event.clientY;
  const onMove = (next: PointerEvent) =>
    move(next.clientX - startX, next.clientY - startY);
  const onUp = () => {
    window.removeEventListener("pointermove", onMove);
    window.removeEventListener("pointerup", onUp);
    done();
  };
  window.addEventListener("pointermove", onMove);
  window.addEventListener("pointerup", onUp);
}

export function CoordinatorWindow({
  coordinatorId,
  profile,
  composerControls,
  onClose,
  onExpand,
}: {
  coordinatorId: number;
  profile: CoordinatorProfile;
  composerControls: ReactNode;
  onClose: () => void;
  onExpand?: () => void;
}) {
  const shell = useShell();
  const conversation = useConversation(
    coordinatorId,
    "workstation.outbox.coordinator",
  );
  const phone = useSidebar().isMobile;
  const [box, setBox] = useState(storedBox);
  const windowRef = useRef<HTMLElement>(null);

  useEffect(() => {
    const timer = setTimeout(() => {
      const target = windowRef.current?.querySelector<HTMLElement>(
        '[contenteditable="true"]',
      );
      target?.focus({ preventScroll: true });
    }, 0);
    return () => clearTimeout(timer);
  }, []);

  useEffect(() => {
    const onResize = () => setBox((current) => fit(current));
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);
  const save = () =>
    setBox((current) => {
      localStorage.setItem(BOX_KEY, JSON.stringify(current));
      return current;
    });

  const onMove = (event: ReactPointerEvent) => {
    if (phone || (event.target as HTMLElement).closest("button")) return;
    const start = box;
    drag(
      event,
      (dx, dy) => setBox(fit({ ...start, x: start.x + dx, y: start.y + dy })),
      save,
    );
  };
  const onResize = (event: ReactPointerEvent) => {
    const start = box;
    drag(
      event,
      (dx, dy) =>
        setBox(
          fit({
            ...start,
            width: start.width + dx,
            height: start.height + dy,
          }),
        ),
      save,
    );
  };

  return (
    <section
      ref={windowRef}
      role="dialog"
      aria-modal="false"
      aria-label={profile.name}
      onKeyDown={(event) => {
        if (event.key === "Escape" && !event.defaultPrevented) onClose();
      }}
      style={
        phone
          ? undefined
          : {
              left: box.x,
              top: box.y,
              width: box.width,
              height: box.height,
            }
      }
      className={cn(
        "fixed z-40 flex flex-col overflow-hidden rounded-xl border border-foreground/15 bg-card shadow-2xl ring-1 shadow-black/30 ring-black/5",
        // Dark: a clearly lighter surface than the page behind, so it reads as a raised top layer.
        "dark:border-white/15 dark:bg-[color-mix(in_oklab,var(--background)_88%,var(--foreground))] dark:shadow-black/70 dark:ring-white/5",
        phone && "inset-x-2 top-2 bottom-10",
      )}
    >
      <header
        onPointerDown={onMove}
        className={cn(
          "flex h-11 shrink-0 items-center gap-2 border-b px-3 select-none",
          !phone && "cursor-grab active:cursor-grabbing",
        )}
      >
        <Avatar avatar={profile.avatar} color={profile.color} />
        <h2 className="truncate text-sm font-medium">{profile.name}</h2>
        <div className="flex-1" />
        {onExpand === undefined ? null : (
          <ControlButton
            label="Open in full view"
            side="bottom"
            onClick={() => {
              shell.closePreferences();
              onExpand();
            }}
          >
            <Maximize2Icon />
          </ControlButton>
        )}
        <ControlButton label="Minimize" side="bottom" onClick={onClose}>
          <MinusIcon />
        </ControlButton>
      </header>
      <div className="min-h-0 flex-1">
        <Chat
          conversation={conversation}
          header={false}
          placeholder={`Message ${profile.name}`}
          composerControls={composerControls}
          empty={
            <div className="flex flex-col items-center gap-3 py-16 text-center">
              <Avatar
                avatar={profile.avatar}
                color={profile.color}
                className="size-14"
              />
              <h3 className="text-lg font-medium">{profile.name}</h3>
            </div>
          }
        />
      </div>
      {phone ? null : (
        <div
          aria-hidden
          onPointerDown={onResize}
          className="absolute right-0 bottom-0 size-4 cursor-nwse-resize"
        />
      )}
    </section>
  );
}
