// The tabs across the top: one for each project that is open, one for Athena, and those that show a page such as Home. Drag them
// into another order, close them with their button or a middle click. What was open in a closed one is kept.
import type { Workspace } from "@workstation/protocol";
import { cn, Hint, StatusIcon } from "@workstation/ui";
import {
  ActivityIcon,
  ChartColumnIcon,
  ClockIcon,
  ComponentIcon,
  HomeIcon,
  InboxIcon,
  LayoutGridIcon,
  PlusIcon,
  SettingsIcon,
  ShapesIcon,
  XIcon,
} from "lucide-react";
import { type ReactNode, useEffect, useRef } from "react";
import { useShortcut } from "@/commands/CommandProvider.tsx";
import { LiveFace } from "@/components/faces/LiveFace.tsx";
import { ProjectIcon } from "@/components/ProjectIcon.tsx";
import { useUnreadSet } from "@/state/conversations/run-state.ts";
import {
  ATHENA,
  closeTab,
  moveTab,
  type Page,
  type Tab,
} from "@/state/window/tab-moves.ts";
import { openNewTab, setTabs, useTabs } from "@/state/window/tabs.ts";
import { spaceState } from "@/state/workspace/space-state.ts";

const PAGE_TABS: Record<Page, { name: string; icon: ReactNode }> = {
  home: { name: "Home", icon: <HomeIcon /> },
  studios: { name: "Studios", icon: <LayoutGridIcon /> },
  inbox: { name: "Inbox", icon: <InboxIcon /> },
  artifacts: { name: "Artifacts", icon: <ShapesIcon /> },
  schedules: { name: "Schedules", icon: <ClockIcon /> },
  activity: { name: "Activity", icon: <ActivityIcon /> },
  usage: { name: "Usage", icon: <ChartColumnIcon /> },
  gallery: { name: "Components", icon: <ComponentIcon /> },
  preferences: { name: "Preferences", icon: <SettingsIcon /> },
};

function faceOf(
  tab: Tab,
  workspace: Workspace | undefined,
): { name: string; icon: ReactNode } {
  if ("page" in tab) return PAGE_TABS[tab.page];
  if (tab.space === ATHENA)
    return {
      name: workspace?.profile.name ?? "Athena",
      icon:
        workspace === undefined ? null : (
          <LiveFace
            avatar={workspace.profile.avatar}
            color={workspace.profile.color}
            mood="calm"
            className="size-4"
          />
        ),
    };
  const project = workspace?.projects.find((item) => item.id === tab.space);
  return {
    name: project?.name ?? "",
    icon:
      project === undefined ? null : (
        <ProjectIcon
          icon={project.icon}
          color={project.color}
          project={project.id}
        />
      ),
  };
}

export function TabRow({ workspace }: { workspace: Workspace | undefined }) {
  const { tabs, on } = useTabs();
  const unread = useUnreadSet();
  const dragged = useRef<string>(undefined);
  const row = useRef<HTMLDivElement>(null);
  const newKey = useShortcut("tab.new");
  // The one in view may be out of sight in a row that is wider than the window.
  // biome-ignore lint/correctness/useExhaustiveDependencies: another tab in view is the reason
  useEffect(() => {
    row.current
      ?.querySelector('[aria-selected="true"]')
      ?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [on]);
  return (
    <div className="flex h-10.5 shrink-0 items-center gap-1 px-1 pr-2">
      <div
        ref={row}
        role="tablist"
        aria-label="Tabs"
        className="flex min-w-0 items-center gap-1 overflow-x-auto [scrollbar-width:none]"
      >
        {tabs.map((tab, index) => {
          const { name, icon } = faceOf(tab, workspace);
          const selected = tab.id === on;
          const { status } =
            workspace === undefined || !("space" in tab)
              ? { status: undefined }
              : spaceState(workspace, tab.space, unread);
          const close = () => setTabs((state) => closeTab(state, tab.id));
          return (
            // biome-ignore lint/a11y/noStaticElementInteractions: the buttons in it are what a key or a reader uses
            <div
              key={tab.id}
              draggable
              onDragStart={(event) => {
                dragged.current = tab.id;
                event.dataTransfer.effectAllowed = "move";
                event.dataTransfer.setData("text/plain", name);
              }}
              onDragEnd={() => {
                dragged.current = undefined;
              }}
              onDragOver={(event) => {
                const id = dragged.current;
                if (id === undefined) return;
                event.preventDefault();
                if (id === tab.id) return;
                // Only once past its middle, so two tabs of unlike widths do not change places without end.
                const box = event.currentTarget.getBoundingClientRect();
                const from = tabs.findIndex((item) => item.id === id);
                const right = event.clientX > box.left + box.width / 2;
                if (from < index ? right : !right)
                  setTabs((state) => moveTab(state, id, index));
              }}
              onMouseDown={(event) => {
                // Else the row scrolls with the pointer.
                if (event.button === 1) event.preventDefault();
              }}
              onAuxClick={(event) => {
                if (event.button === 1) close();
              }}
              className={cn(
                "group/tab relative flex h-8 w-52 min-w-28 shrink items-center rounded-lg text-sm text-muted-foreground transition-colors duration-(--motion-duration) hover:bg-foreground/5 hover:text-foreground max-sm:min-w-24",
                selected &&
                  "bg-foreground/10 text-foreground hover:bg-foreground/10",
              )}
            >
              <button
                type="button"
                role="tab"
                aria-selected={selected}
                title={name}
                onClick={() => setTabs((state) => ({ ...state, on: tab.id }))}
                className="flex h-full min-w-0 flex-1 items-center gap-2 rounded-lg pr-8 pl-2.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring [&_svg]:size-4 [&_svg]:shrink-0"
              >
                {icon}
                <span className="truncate">{name}</span>
                {status === undefined ? null : (
                  <StatusIcon status={status} dot />
                )}
              </button>
              <button
                type="button"
                aria-label={`Close ${name}`}
                onClick={close}
                className={cn(
                  "absolute right-1.5 grid size-5 place-items-center rounded-md outline-none hover:bg-foreground/10 focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-ring [&_svg]:size-3.5",
                  !selected &&
                    "opacity-0 group-hover/tab:opacity-100 pointer-coarse:hidden",
                )}
              >
                <XIcon />
              </button>
            </div>
          );
        })}
      </div>
      <Hint
        label="New tab"
        side="bottom"
        shortcut={newKey}
        render={
          <button
            type="button"
            aria-label="New tab"
            onClick={openNewTab}
            className="grid size-7 shrink-0 place-items-center rounded-md text-muted-foreground outline-none hover:bg-foreground/8 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring [&_svg]:size-4"
          />
        }
      >
        <PlusIcon />
      </Hint>
    </div>
  );
}
