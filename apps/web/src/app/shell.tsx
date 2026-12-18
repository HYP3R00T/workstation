// The window's shell, after VS Code, Zed and Console: no top bar, a status bar along the bottom, and three
// sidebars around the main area.
//
// - The rail (left, icons only) is the app's spine: Home, Athena, Projects, Studios, Inbox, Activity, Schedules, and
//   Preferences at the bottom. It never hides.
// - The secondary sidebar (next to it) shows the selected item: the machines, the selected machine's projects
//   and conversations, its studios, or Preferences' categories. Choosing the selected item again hides it.
// - The right sidebar shows the open conversation's setup: its context, tools and instructions.
//
// Sizes and which sidebars are open are remembered per device (localStorage). On a narrow window the secondary
// and right sidebars open as drawers over the main area, one at a time.
import type { PreferenceTab } from "@workstation/protocol/settings";
import {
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
import {
  type CSSProperties,
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useDefaultLayout, usePanelRef } from "react-resizable-panels";
import { firstPaintPreferences } from "@/features/preferences/use-preferences.tsx";

const LAYOUT_ID = "workstation.shell.v2";
const PRIMARY_KEY = "workstation.shell.primary";
const SECONDARY_KEY = "workstation.shell.secondary";
const PRIMARY_WIDTH_KEY = "workstation.shell.primaryWidth";
const PANEL_KEY = "workstation.shell.panel";
/** The primary sidebar's width when expanded, in px: it can be dragged between these. */
export const PRIMARY_WIDTH = { min: 160, max: 360, initial: 208 };
const NARROW = "(max-width: 900px)";

export type SidebarId = "primary" | "secondary" | "right";

/** The primary sidebar's items, like VS Code's activity bar: each shows its content in the secondary sidebar. */
export type Activity =
  | "home"
  | "machines"
  | "conversations"
  | "inbox"
  | "studios"
  | "schedules"
  | "activity"
  | "usage"
  | "gallery"
  | "preferences";
const ACTIVITY_KEY = "workstation.shell.activity";

function storedActivity(): Exclude<Activity, "preferences"> {
  const value = localStorage.getItem(ACTIVITY_KEY);
  return value === "home" ||
    value === "machines" ||
    value === "inbox" ||
    value === "studios" ||
    value === "schedules" ||
    value === "activity" ||
    value === "usage" ||
    value === "gallery"
    ? value
    : "conversations";
}

/** Where the app opens: Home, unless Appearance's "Open at start" says where the owner left off. */
function startActivity(): Exclude<Activity, "preferences"> {
  return firstPaintPreferences()?.values["appearance.openAtStart"] === "last"
    ? storedActivity()
    : "home";
}

export type Shell = {
  /** The secondary and right sidebars become drawers over the main area. */
  narrow: boolean;
  /** For the primary sidebar: expanded rather than a rail (or, on a phone, its drawer is open). */
  isOpen(sidebar: SidebarId): boolean;
  /** The secondary sidebar has something to show for the main area's view. */
  hasSecondary: boolean;
  toggle(sidebar: SidebarId): void;
  close(sidebar: SidebarId): void;
  /** The primary sidebar's selected item. */
  activity: Activity;
  /**
   * Choose an item, as clicking it does: a new one is selected and the secondary sidebar shows it; the selected
   * one shows or hides the secondary sidebar.
   */
  /** Goes to an area and shows its list. */
  selectActivity(activity: Activity): void;
  /** As the rail does: goes to an area, or hides and shows its list when it is already the one on screen. */
  toggleActivity(activity: Activity): void;
  /** The primary sidebar's width when expanded, in px. */
  primaryWidth: number;
  /** Set it while dragging; `done` saves it for this device. */
  resizePrimary(width: number, done: boolean): void;
  /** The Preferences category shown in the main area, or undefined when the main area shows the conversation. */
  preferencesTab: PreferenceTab | undefined;
  openPreferences(tab?: PreferenceTab): void;
  closePreferences(): void;
  /** The panel beside the conversation (agents, outputs, context): split into the main area, off by default. */
  panelOpen: boolean;
  togglePanel(open?: boolean): void;
  /** Whether the main area shows an open conversation: the panel and the setup sidebar belong to it, and hide elsewhere. */
  conversationPanes: boolean;
  /** Focus mode: every sidebar and the panel hidden, the main area alone. */
  focus: boolean;
  /** Enter focus mode, or leave it and bring back the panes that were open before. */
  toggleFocus(): void;
};

const ShellContext = createContext<Shell | undefined>(undefined);

export function useShell(): Shell {
  const shell = useContext(ShellContext);
  if (shell === undefined) {
    throw new Error("useShell needs a <ShellLayout> around it.");
  }
  return shell;
}

function useNarrow(): boolean {
  const [narrow, setNarrow] = useState(() => window.matchMedia(NARROW).matches);
  useEffect(() => {
    const media = window.matchMedia(NARROW);
    const update = () => setNarrow(media.matches);
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);
  return narrow;
}

function stored(key: string, fallback: boolean): boolean {
  const value = localStorage.getItem(key);
  return value === null ? fallback : value === "true";
}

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

function storedWidth(): number {
  const value = Number(localStorage.getItem(PRIMARY_WIDTH_KEY));
  return Number.isFinite(value) && value >= PRIMARY_WIDTH.min
    ? Math.min(value, PRIMARY_WIDTH.max)
    : PRIMARY_WIDTH.initial;
}

// On the group, for its own panels only (not a split inside the main area).
// Where the sidebars' sizes are saved. While the right sidebar is hidden only for a new conversation, nothing is saved,
// so the owner's own choice survives a reload.
let layoutLocked = false;
const layoutStorage = {
  getItem: (key: string) => localStorage.getItem(key),
  setItem: (key: string, value: string) => {
    if (!layoutLocked) localStorage.setItem(key, value);
  },
};

const SLIDE =
  "[&>[data-slot=resizable-panel]]:transition-[flex-grow] [&>[data-slot=resizable-panel]]:duration-(--motion-duration) [&>[data-slot=resizable-panel]]:ease-(--motion-ease)";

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
  /** Whether the owner wants the secondary sidebar when there is something to show in it. */
  const [wantSecondary, setWantSecondary] = useState(() =>
    stored(SECONDARY_KEY, true),
  );
  const [rightOpen, setRightOpen] = useState(false);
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
  const [panelOpen, setPanelOpen] = useState(() => stored(PANEL_KEY, false));
  const togglePanel = useCallback((open?: boolean) => {
    setPanelOpen((current) => {
      const next = open ?? !current;
      localStorage.setItem(PANEL_KEY, String(next));
      return next;
    });
  }, []);
  const [focus, setFocus] = useState(false);
  /** The panes open when focus mode began, to bring back when it ends. */
  const beforeFocus = useRef<{
    secondary: boolean;
    right: boolean;
    panel: boolean;
  }>(undefined);
  /** On a narrow window, the one sidebar shown as a drawer. */
  const [drawer, setDrawer] = useState<"secondary" | "right">();
  const [activity, setActivity] = useState<Activity>(startActivity);
  /** The Preferences category last shown, kept while another item is selected. */
  const [preferencesCategory, setPreferencesCategory] =
    useState<PreferenceTab>("appearance");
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
    const visible = hasSecondary && wantSecondary;
    if (visible === !handle.isCollapsed()) return;
    slide(() => (visible ? handle.expand() : handle.collapse()));
  }, [narrow, hasSecondary, wantSecondary, secondaryPanel, slide]);
  // A new conversation has no setup or panel to show yet: hide the right sidebar while there is none, and bring it back
  // after, without touching what the owner chose.
  useEffect(() => {
    if (narrow) return;
    const handle = rightPanel.current;
    if (handle === null) return;
    if (hideRight && !handle.isCollapsed()) {
      hiddenForNew.current = true;
      layoutLocked = true;
      slide(() => handle.collapse());
    } else if (!hideRight && hiddenForNew.current) {
      hiddenForNew.current = false;
      slide(() => {
        handle.expand();
        layoutLocked = false;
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
      layoutLocked = false;
      slide(() => {
        if (visible && handle.isCollapsed()) handle.expand();
        if (!visible && !handle.isCollapsed()) handle.collapse();
      });
    };
    const choose = (next: Activity) => {
      setActivity(next);
      if (next !== "preferences") localStorage.setItem(ACTIVITY_KEY, next);
    };
    return {
      narrow,
      isOpen,
      hasSecondary,
      activity,
      selectActivity: (next) => {
        if (next !== activity) choose(next);
        show("secondary", true);
      },
      toggleActivity: (next) => {
        if (next === activity) {
          show("secondary", !isOpen("secondary"));
          return;
        }
        choose(next);
        show("secondary", true);
      },
      // In focus mode a pane toggle opens that pane, which leaves focus mode.
      toggle: (id) => show(id, focus || !isOpen(id)),
      close: (id) => show(id, false),
      primaryWidth,
      resizePrimary,
      preferencesTab,
      openPreferences: (tab) => {
        if (tab !== undefined) setPreferencesCategory(tab);
        choose("preferences");
        // Show the categories beside it, except as a drawer over a narrow window.
        if (!narrow) show("secondary", true);
      },
      closePreferences: () => {
        if (activity === "preferences") choose(storedActivity());
      },
      panelOpen,
      togglePanel: hideRight ? () => {} : togglePanel,
      conversationPanes: !hideRight,
      focus,
      toggleFocus: () => {
        if (!focus) {
          beforeFocus.current = {
            secondary: isOpen("secondary"),
            right: isOpen("right"),
            panel: panelOpen,
          };
          show("secondary", false);
          show("right", false);
          if (panelOpen) togglePanel(false);
          setFocus(true);
          return;
        }
        const before = beforeFocus.current;
        beforeFocus.current = undefined;
        setFocus(false);
        if (before === undefined) return;
        if (before.secondary) show("secondary", true);
        if (before.right) show("right", true);
        if (before.panel) togglePanel(true);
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
    panelOpen,
    togglePanel,
    hideRight,
    focus,
  ]);

  const picture = backdrop?.(activity, preferencesTab);
  const scene = picture !== undefined && picture !== null;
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
        className="relative flex min-h-0 w-full flex-col"
      >
        <div className="flex min-h-0 flex-1">
          {focus ? null : primary}
          <div className="flex min-w-0 flex-1">
            {narrow ? (
              <div className="min-w-0 flex-1">{mainArea}</div>
            ) : (
              <ResizablePanelGroup
                orientation="horizontal"
                className={cn("min-h-0 flex-1", sliding && SLIDE)}
                defaultLayout={
                  defaultLayout ?? { secondary: 18, main: 82, right: 0 }
                }
                onLayoutChanged={onLayoutChanged}
              >
                <ResizablePanel
                  id="secondary"
                  panelRef={secondaryPanel}
                  collapsible
                  collapsedSize={0}
                  minSize="200px"
                  maxSize="30%"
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
                  maxSize="45%"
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
          open={drawer !== undefined}
          onOpenChange={(next) => {
            if (!next) setDrawer(undefined);
          }}
        >
          <SheetContent
            side={drawer === "right" ? "right" : "left"}
            showCloseButton={false}
            className="w-[min(88vw,360px)] gap-0 bg-sidebar p-0"
          >
            <SheetHeader className="sr-only">
              <SheetTitle>{drawer ? TITLES[drawer].title : ""}</SheetTitle>
              <SheetDescription>
                {drawer ? TITLES[drawer].description : ""}
              </SheetDescription>
            </SheetHeader>
            <div className="min-h-0 flex-1">
              {drawer === "right"
                ? right
                : drawer === "secondary"
                  ? secondaryContent
                  : null}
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
