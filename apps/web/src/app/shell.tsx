// The window's shell, after VS Code, Zed and Console: no top bar, a status bar along the bottom, and three
// sidebars around the main area.
//
// - The rail (left, icons only) is the app's spine: Home, Athena, Projects, Studios, Inbox, Activity, Schedules, and
//   Preferences at the bottom. It never hides.
// - The secondary sidebar (next to it) shows the selected item: the projects and their
//   conversations, the studios, or Preferences' categories. Choosing the selected item again hides it.
// - The right sidebar shows the open conversation's setup: its context, tools and instructions.
//
// Sizes and which sidebars are open are remembered per device (localStorage). On a narrow window a list and its page
// take turns in the main area, with an arrow in the page's header back to the list, and the right sidebar opens as a
// drawer. On a phone the rail lies along the bottom.

import type { PreferenceTab } from "@workstation/protocol/settings";
import {
  IconButton,
  PageStartProvider,
  ResizableHandle,
  ResizablePanel,
  ResizablePanelGroup,
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SidebarProvider,
  useSidebar,
} from "@workstation/ui";
import { cn } from "cn";
import { ArrowLeftIcon } from "lucide-react";
import {
  type CSSProperties,
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useDefaultLayout, usePanelRef } from "react-resizable-panels";
import { preferencesAsked } from "@/state/project-settings.ts";
import {
  type Activity,
  type Shell,
  ShellContext,
  type SidebarId,
} from "@/state/shell.ts";
import { DevMark } from "./DevMark.tsx";
import {
  ACTIVITY_KEY,
  adoptListWidth,
  keepListWidth,
  LAYOUT_ID,
  LIST_WIDTH,
  layoutStorage,
  listWidth,
  lockLayout,
  PRIMARY_KEY,
  PRIMARY_WIDTH,
  PRIMARY_WIDTH_KEY,
  SECONDARY_KEY,
  SLIDE,
  startActivity,
  stored,
  storedActivity,
  storedWidth,
  useNarrow,
} from "./shell-layout.ts";

const TITLES: Record<
  "secondary" | "right",
  { title: string; description: string }
> = {
  secondary: {
    title: "Sections",
    description: "The sections of what the main area shows.",
  },
  right: {
    title: "Setup",
    description: "The open conversation's tools and context.",
  },
};

/** What the way back is called where an area's list has a name of its own. */
const LIST_NAMES: Partial<Record<Activity, string>> = {
  conversations: "Projects",
  inbox: "the Inbox",
  studios: "Studios",
  activity: "Activity",
  preferences: "Preferences",
};

/** How much of the window the right sidebar takes when something in it needs room, in percent. */
const WIDE = 48;

type Props = {
  /** The primary sidebar: a shadcn <Sidebar collapsible="icon">. */
  primary: ReactNode;
  /** The secondary sidebar for the selected item, or undefined when it has none. */
  secondary: (activity: Activity, preferencesTab: PreferenceTab) => ReactNode;
  main: (
    preferencesTab: PreferenceTab | undefined,
    activity: Activity,
  ) => ReactNode;
  right: ReactNode;
  /** The main area shows no open conversation (a new one, a project page): the right sidebar hides itself, and returns
   * after. It also hides on pages that are never a conversation: Schedules, Components and Preferences. */
  hideRight?: boolean;
  statusBar: ReactNode;
  /** A picture behind everything, rail and status bar included, for the view that has one (Home's scene). */
  backdrop?: (
    activity: Activity,
    preferencesTab: PreferenceTab | undefined,
  ) => ReactNode;
};

export function ShellLayout(props: Props) {
  const [expanded, setExpanded] = useState(() => stored(PRIMARY_KEY, true));
  const [width, setWidth] = useState(storedWidth);
  const [resizing, setResizing] = useState(false);
  const resizePrimary = useCallback((next: number, done: boolean) => {
    const clamped = Math.round(
      Math.min(PRIMARY_WIDTH.max, Math.max(PRIMARY_WIDTH.min, next)),
    );
    setWidth(clamped);
    setResizing(!done);
    if (done) localStorage.setItem(PRIMARY_WIDTH_KEY, String(clamped));
  }, []);
  return (
    <div className="relative flex h-svh flex-col bg-sidebar text-foreground">
      <DevMark />
      <SidebarProvider
        open={expanded}
        onOpenChange={(open) => {
          setExpanded(open);
          localStorage.setItem(PRIMARY_KEY, String(open));
        }}
        // No width animation while dragging, so the sidebar follows the pointer.
        className={`min-h-0 flex-1 ${resizing ? "**:data-[slot=sidebar-container]:transition-none **:data-[slot=sidebar-gap]:transition-none" : ""}`}
        style={{ "--sidebar-width": `${width}px` } as CSSProperties}
      >
        <ShellInner
          {...props}
          primaryWidth={width}
          resizePrimary={resizePrimary}
        />
      </SidebarProvider>
    </div>
  );
}

function ShellInner({
  primary,
  secondary,
  main,
  right,
  hideRight: noConversation = false,
  statusBar,
  backdrop,
  primaryWidth,
  resizePrimary,
}: Props & Pick<Shell, "primaryWidth" | "resizePrimary">) {
  const sidebar = useSidebar();
  const narrow = useNarrow();
  const secondaryPanel = usePanelRef();
  const rightPanel = usePanelRef();
  /** The list's share of the window, to tell a drag of its edge from one of the right sidebar's. */
  const listShare = useRef<number>(undefined);
  /** Whether the owner wants the secondary sidebar when there is something to show in it. */
  const [wantSecondary, setWantSecondary] = useState(() =>
    stored(SECONDARY_KEY, true),
  );
  const [rightOpen, setRightOpen] = useState(false);
  /** The right sidebar's size before something in it needed more room. */
  const narrowed = useRef<number>(undefined);
  // A sidebar shown or hidden by a click or key slides over the shared duration; dragging its edge never does, so it
  // follows the pointer.
  const [sliding, setSliding] = useState(false);
  const slideTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  /** Runs `change` once the transition is switched on, so the panel's new size is animated to, not jumped to. */
  const slide = useCallback((change: () => void) => {
    clearTimeout(slideTimer.current);
    setSliding(true);
    requestAnimationFrame(() => requestAnimationFrame(change));
    slideTimer.current = setTimeout(() => setSliding(false), 400);
  }, []);
  const [focus, setFocus] = useState(false);
  /** The panes open when focus mode began, to bring back when it ends. */
  const beforeFocus = useRef<{
    secondary: boolean;
    right: boolean;
  }>(undefined);
  /** On a narrow window, the one sidebar shown: the list in the page's place, or the right one as a drawer. */
  const [drawer, setDrawer] = useState<"secondary" | "right">();
  /** Something in the right drawer needs room. */
  const [roomy, setRoomy] = useState(false);
  const drawerBody = useRef<HTMLDivElement>(null);
  const [activity, setActivity] = useState<Activity>(startActivity);
  /** The Preferences category last shown, kept while another item is selected. */
  const [preferencesCategory, setPreferencesCategory] =
    useState<PreferenceTab>("providers");
  const preferencesTab =
    activity === "preferences" ? preferencesCategory : undefined;
  const { defaultLayout, onLayoutChanged } = useDefaultLayout({
    id: LAYOUT_ID,
    storage: layoutStorage,
  });

  const hideRight =
    noConversation ||
    activity === "gallery" ||
    activity === "schedules" ||
    activity === "home" ||
    activity === "activity" ||
    activity === "usage" ||
    activity === "inbox" ||
    activity === "studios" ||
    activity === "artifacts" ||
    preferencesTab !== undefined;
  const hiddenForNew = useRef(false);
  const secondaryContent = secondary(activity, preferencesCategory);
  const hasSecondary =
    secondaryContent !== undefined && secondaryContent !== null;

  // The secondary panel follows the view: shown when the view has something for it and the owner wants it.
  useEffect(() => {
    if (narrow) return;
    const handle = secondaryPanel.current;
    if (handle === null) return;
    adoptListWidth(handle.getSize());
    const visible = hasSecondary && wantSecondary;
    const open = () => handle.resize(`${listWidth()}px`);
    if (visible === !handle.isCollapsed()) {
      // Open from the start: its size was kept as a share of a window that may have had another width.
      if (visible) open();
      return;
    }
    slide(visible ? open : () => handle.collapse());
  }, [narrow, hasSecondary, wantSecondary, secondaryPanel, slide]);
  // A new conversation has no setup or panel to show yet: hide the right sidebar while there is none, and bring it back
  // after, without touching what the owner chose.
  useEffect(() => {
    if (narrow) return;
    const handle = rightPanel.current;
    if (handle === null) return;
    if (hideRight && !handle.isCollapsed()) {
      hiddenForNew.current = true;
      lockLayout(true);
      slide(() => handle.collapse());
    } else if (!hideRight && hiddenForNew.current) {
      hiddenForNew.current = false;
      slide(() => {
        handle.expand();
        lockLayout(false);
      });
    }
  }, [hideRight, narrow, rightPanel, slide]);
  useEffect(() => {
    if (!hasSecondary && drawer === "secondary") setDrawer(undefined);
  }, [hasSecondary, drawer]);

  const shell = useMemo<Shell>(() => {
    const isOpen = (id: SidebarId) => {
      if (id === "primary") {
        return sidebar.isMobile ? sidebar.openMobile : sidebar.open;
      }
      if (narrow) return drawer === id;
      return id === "secondary" ? hasSecondary && wantSecondary : rightOpen;
    };
    const show = (id: SidebarId, visible: boolean) => {
      // Asking for a pane in focus mode leaves it, keeping the panes as they are.
      if (visible) {
        beforeFocus.current = undefined;
        setFocus(false);
      }
      if (id === "primary") {
        if (sidebar.isMobile) sidebar.setOpenMobile(visible);
        else sidebar.setOpen(visible);
        return;
      }
      if (id === "secondary" && !hasSecondary) return;
      if (narrow) {
        setDrawer((current) =>
          visible ? id : current === id ? undefined : current,
        );
        return;
      }
      if (id === "secondary") {
        setWantSecondary(visible);
        localStorage.setItem(SECONDARY_KEY, String(visible));
        return;
      }
      // Off a conversation the setup sidebar has nothing to show: it stays shut until one is open again.
      if (hideRight) return;
      const handle = rightPanel.current;
      if (handle === null) return;
      hiddenForNew.current = false;
      lockLayout(false);
      slide(() => {
        if (visible && handle.isCollapsed()) handle.expand();
        if (!visible && !handle.isCollapsed()) handle.collapse();
      });
    };
    const choose = (next: Activity) => {
      setActivity(next);
      // On a narrow window going somewhere shows its page; only the rail asks for a list.
      if (narrow) setDrawer(undefined);
      if (next !== "preferences") localStorage.setItem(ACTIVITY_KEY, next);
    };
    return {
      narrow,
      isOpen,
      hasSecondary,
      activity,
      selectActivity: (next) => {
        choose(next);
        if (!narrow) show("secondary", true);
      },
      toggleActivity: (next) => {
        if (next === activity) {
          show("secondary", !isOpen("secondary"));
          return;
        }
        choose(next);
        // Not through `show`, which knows only whether the area being left has a list; one without drops it again.
        if (narrow) setDrawer("secondary");
        else show("secondary", true);
      },
      // In focus mode a pane toggle opens that pane, which leaves focus mode.
      toggle: (id) => show(id, focus || !isOpen(id)),
      close: (id) => show(id, false),
      widen: (wide, share = WIDE) => {
        setRoomy(wide);
        const handle = rightPanel.current;
        if (handle === null || handle.isCollapsed()) return;
        const { asPercentage } = handle.getSize();
        if (wide && asPercentage < share) {
          narrowed.current = asPercentage;
          slide(() => handle.resize(`${share}%`));
        } else if (!wide && narrowed.current !== undefined) {
          const before = narrowed.current;
          narrowed.current = undefined;
          slide(() => handle.resize(`${before}%`));
        }
      },
      primaryWidth,
      resizePrimary,
      preferencesTab,
      openPreferences: (tab) => {
        preferencesAsked(tab);
        if (tab !== undefined) setPreferencesCategory(tab);
        choose("preferences");
        if (!narrow) show("secondary", true);
      },
      closePreferences: () => {
        if (activity === "preferences") choose(storedActivity());
      },
      focus,
      toggleFocus: () => {
        if (!focus) {
          beforeFocus.current = {
            secondary: isOpen("secondary"),
            right: isOpen("right"),
          };
          show("secondary", false);
          show("right", false);
          setFocus(true);
          return;
        }
        const before = beforeFocus.current;
        beforeFocus.current = undefined;
        setFocus(false);
        if (before === undefined) return;
        if (before.secondary) show("secondary", true);
        if (before.right) show("right", true);
      },
    };
  }, [
    sidebar,
    narrow,
    drawer,
    hasSecondary,
    wantSecondary,
    rightOpen,
    primaryWidth,
    resizePrimary,
    preferencesTab,
    activity,
    rightPanel,
    slide,
    hideRight,
    focus,
  ]);

  const picture = backdrop?.(activity, preferencesTab);
  const scene = picture !== undefined && picture !== null;
  const atList = narrow && drawer === "secondary" && hasSecondary;
  // No boxes or lines between the areas: the centre is set apart by its background alone.
  const mainArea = (
    <main
      className={cn(
        "flex h-full min-w-0 flex-col overflow-hidden",
        scene ? "bg-transparent" : "bg-background",
      )}
    >
      {main(preferencesTab, activity)}
    </main>
  );

  return (
    <ShellContext.Provider value={shell}>
      {scene ? (
        // The page's own colour under everything, and the picture across the top: the fold is where it ends.
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 bg-background"
        >
          <div className="absolute inset-x-0 top-0 h-[56svh]">{picture}</div>
        </div>
      ) : null}
      <div
        data-scene={scene || undefined}
        // A phone's lower edge is the rail's, so the status bar shows there only while Core is out of reach.
        className="relative flex min-h-0 w-full flex-col max-sm:[&>footer:not(:has([role=status]))]:hidden"
      >
        <div className="flex min-h-0 flex-1 max-sm:flex-col-reverse">
          {focus ? null : primary}
          <div className="flex min-h-0 min-w-0 flex-1">
            {narrow ? (
              <>
                {atList ? (
                  <div className="min-w-0 flex-1">
                    <SidebarSurface id="secondary">
                      {secondaryContent}
                    </SidebarSurface>
                  </div>
                ) : null}
                {/* Kept behind the list, so the page is as it was left. */}
                <div className={cn("min-w-0 flex-1", atList && "hidden")}>
                  <PageStartProvider
                    value={
                      hasSecondary ? (
                        <IconButton
                          label={`Back to ${LIST_NAMES[activity] ?? "the list"}`}
                          className="-ml-2"
                          onClick={() => setDrawer("secondary")}
                        >
                          <ArrowLeftIcon />
                        </IconButton>
                      ) : null
                    }
                  >
                    {mainArea}
                  </PageStartProvider>
                </div>
              </>
            ) : (
              <ResizablePanelGroup
                orientation="horizontal"
                className={cn("min-h-0 flex-1", sliding && SLIDE)}
                defaultLayout={
                  defaultLayout ?? { secondary: 18, main: 82, right: 0 }
                }
                onLayoutChanged={(layout, meta) => {
                  onLayoutChanged(layout, meta);
                  const share = layout.secondary ?? 0;
                  const moved = share !== listShare.current;
                  listShare.current = share;
                  const size = secondaryPanel.current?.getSize().inPixels ?? 0;
                  if (meta.isUserInteraction && moved && size > 0)
                    keepListWidth(size);
                }}
              >
                <ResizablePanel
                  id="secondary"
                  panelRef={secondaryPanel}
                  collapsible
                  collapsedSize={0}
                  defaultSize={`${LIST_WIDTH.initial}px`}
                  minSize={`${LIST_WIDTH.min}px`}
                  maxSize="30%"
                  groupResizeBehavior="preserve-pixel-size"
                  onResize={(size) => {
                    // Dragging it shut is the same as hiding it.
                    if (size.asPercentage === 0 && hasSecondary) {
                      setWantSecondary(false);
                      localStorage.setItem(SECONDARY_KEY, "false");
                    }
                  }}
                >
                  <SidebarSurface id="secondary">
                    {secondaryContent}
                  </SidebarSurface>
                </ResizablePanel>
                {/* With the section list hidden, this edge belongs to the primary sidebar's own handle. */}
                <ResizableHandle
                  disabled={!(hasSecondary && wantSecondary)}
                  // The library puts the edge back, but does not say that the owner did it.
                  onDoubleClick={() => keepListWidth(LIST_WIDTH.initial)}
                  className="w-px bg-transparent aria-disabled:pointer-events-none"
                />
                <ResizablePanel id="main" minSize="360px">
                  {mainArea}
                </ResizablePanel>
                <ResizableHandle className="w-px bg-transparent" />
                <ResizablePanel
                  id="right"
                  panelRef={rightPanel}
                  collapsible
                  collapsedSize={0}
                  minSize="280px"
                  maxSize="60%"
                  onResize={(size) => setRightOpen(size.asPercentage > 0)}
                >
                  <SidebarSurface id="right">
                    {rightOpen ? right : null}
                  </SidebarSurface>
                </ResizablePanel>
              </ResizablePanelGroup>
            )}
          </div>
        </div>
        {statusBar}
      </div>
      {narrow ? (
        <Sheet
          open={drawer === "right"}
          onOpenChange={(next) => {
            if (!next) setDrawer(undefined);
          }}
        >
          <SheetContent
            side="right"
            showCloseButton={false}
            // Not its first button: that one's tooltip would open with it, over what is beside the button.
            initialFocus={drawerBody}
            className={cn(
              "gap-0 bg-sidebar p-0",
              // Never all of it: what is under it stays in sight.
              roomy
                ? "data-[side=right]:w-[88vw] data-[side=right]:sm:max-w-none"
                : "data-[side=right]:w-[min(88vw,360px)]",
            )}
          >
            <SheetHeader className="sr-only">
              <SheetTitle>{TITLES.right.title}</SheetTitle>
              <SheetDescription>{TITLES.right.description}</SheetDescription>
            </SheetHeader>
            <div
              ref={drawerBody}
              tabIndex={-1}
              className="min-h-0 flex-1 outline-none"
            >
              {right}
            </div>
          </SheetContent>
        </Sheet>
      ) : null}
    </ShellContext.Provider>
  );
}

function SidebarSurface({
  id,
  children,
}: {
  id: "secondary" | "right";
  children: ReactNode;
}) {
  return (
    <aside
      id={`sidebar-${id}`}
      aria-label={TITLES[id].title}
      className="flex h-full min-w-0 flex-col overflow-hidden text-sidebar-foreground"
    >
      {children}
    </aside>
  );
}
