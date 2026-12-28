// The window: the rail at the left, the tabs across the top, under them what the tab in view shows, and the status bar
// along the bottom. A tab's content sits in a rounded box of its own (components/Box.tsx) on the window's frame. A list
// stands beside it as a column of the frame, never over it: the projects beside a conversation, or the parts of a page.
//
// On a narrow window the list and the box take turns, with a button in the box's header that goes to the list. On a
// phone the rail lies along the bottom.

import type { PreferenceTab } from "@workstation/protocol/settings";
import { IconButton, PageStartProvider } from "@workstation/ui";
import { ArrowLeftIcon, PanelLeftIcon } from "lucide-react";
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { useShortcut } from "@/commands/CommandProvider.tsx";
import { Sash } from "@/components/Sash.tsx";
import { preferencesAsked } from "@/state/window/project-settings.ts";
import {
  type Activity,
  type Shell,
  ShellContext,
} from "@/state/window/shell.ts";
import {
  closeTab,
  openPage as goToPage,
  listShows,
  spaceIn,
  spaceKey,
  tabOf,
} from "@/state/window/tab-moves.ts";
import {
  changeSpace,
  openPage,
  setTabs,
  useTabs,
} from "@/state/window/tabs.ts";
import { DevMark } from "./DevMark.tsx";
import {
  keepListWidth,
  LIST_WIDTH,
  listWidth,
  useNarrow,
  within,
} from "./shell-layout.ts";

/** What the way back is called on a page that has a list. */
const LIST_NAMES: Partial<Record<Activity, string>> = {
  inbox: "the Inbox",
  activity: "Activity",
  preferences: "Preferences",
};

export function ShellLayout({
  rail,
  tabs,
  list,
  main,
  statusBar,
}: {
  rail: ReactNode;
  tabs: ReactNode;
  /** The list beside what is in view, or undefined when it has none. */
  list: (activity: Activity, preferencesTab: PreferenceTab) => ReactNode;
  main: (activity: Activity, preferencesTab: PreferenceTab) => ReactNode;
  statusBar: ReactNode;
}) {
  const narrow = useNarrow();
  const state = useTabs();
  const tab = tabOf(state);
  const key = spaceKey(state);
  const activity: Activity = "page" in tab ? tab.page : "conversations";
  /** The Preferences category last shown, kept while something else is in view. */
  const [category, setCategory] = useState<PreferenceTab>("providers");
  const preferencesTab = activity === "preferences" ? category : undefined;
  const [focus, setFocus] = useState(false);
  /** On a narrow window: the list stands in the place of the box. */
  const [atList, setAtList] = useState(false);
  // Going anywhere shows it, not the list it was chosen from.
  // biome-ignore lint/correctness/useExhaustiveDependencies: any move is the reason
  useEffect(() => setAtList(false), [state, category]);
  const wanted = key === undefined || listShows(spaceIn(state, key));
  const shows = narrow ? atList : wanted && !focus;

  const shell = useMemo<Shell>(
    () => ({
      narrow,
      activity,
      selectActivity: openPage,
      list: {
        shows,
        toggle: (next = !shows) => {
          if (narrow) return setAtList(next);
          setFocus(false);
          if (key !== undefined)
            changeSpace(key, (space) => ({ ...space, list: next }));
        },
      },
      preferencesTab,
      openPreferences: (next) => {
        preferencesAsked(next);
        if (next !== undefined) setCategory(next);
        openPage("preferences");
      },
      closePreferences: () =>
        setTabs((now) => {
          const tab = tabOf(now);
          if (!("page" in tab) || tab.page !== "preferences") return now;
          return now.tabs.length > 1
            ? closeTab(now, tab.id)
            : goToPage(now, "home");
        }),
      focus,
      toggleFocus: () => setFocus(!focus),
    }),
    [narrow, activity, shows, key, preferencesTab, focus],
  );

  const column = list(activity, category);
  const has = column !== undefined && column !== null;
  const listKey = useShortcut("view.toggleSecondarySidebar");
  const start = !has ? null : key !== undefined ? (
    <IconButton
      label={shell.list.shows ? "Hide the projects" : "Show the projects"}
      {...(listKey === undefined ? {} : { shortcut: listKey })}
      side="bottom"
      aria-pressed={shell.list.shows}
      className={shell.list.shows ? "-ml-2 bg-foreground/8" : "-ml-2"}
      onClick={() => shell.list.toggle()}
    >
      <PanelLeftIcon />
    </IconButton>
  ) : narrow ? (
    <IconButton
      label={`Back to ${LIST_NAMES[activity] ?? "the list"}`}
      className="-ml-2"
      onClick={() => shell.list.toggle(true)}
    >
      <ArrowLeftIcon />
    </IconButton>
  ) : null;

  return (
    <ShellContext.Provider value={shell}>
      <div className="relative flex h-svh flex-col bg-sidebar text-foreground max-sm:[&>footer:not(:has([role=status]))]:hidden">
        <DevMark />
        <div className="flex min-h-0 flex-1 max-sm:flex-col-reverse">
          {focus ? null : rail}
          <div className="flex min-h-0 min-w-0 flex-1 flex-col">
            {focus ? null : tabs}
            <div className="flex min-h-0 min-w-0 flex-1 sm:pr-2">
              {has && shows ? <Column narrow={narrow}>{column}</Column> : null}
              <main
                className={
                  narrow && atList && has ? "hidden" : "h-full min-w-0 flex-1"
                }
              >
                <PageStartProvider value={start}>
                  {main(activity, category)}
                </PageStartProvider>
              </main>
            </div>
          </div>
        </div>
        {statusBar}
      </div>
    </ShellContext.Provider>
  );
}

/** The list at the left, as wide as its edge was dragged. */
function Column({
  narrow,
  children,
}: {
  narrow: boolean;
  children: ReactNode;
}) {
  const [width, setWidth] = useState(listWidth);
  const box = useRef<HTMLElement>(null);
  const move = (px: number, done: boolean) => {
    const next = within(px, LIST_WIDTH);
    setWidth(next);
    if (done) keepListWidth(next);
  };
  return (
    <>
      <aside
        ref={box}
        aria-label="List"
        style={narrow ? undefined : { width }}
        className={
          narrow
            ? "flex h-full min-w-0 flex-1 flex-col overflow-hidden text-sidebar-foreground"
            : "flex h-full shrink-0 flex-col overflow-hidden text-sidebar-foreground"
        }
      >
        {children}
      </aside>
      {narrow ? null : (
        <Sash
          label="Width of the list"
          gap
          value={(width / LIST_WIDTH.max) * 100}
          onDrag={(x, done) =>
            move(x - (box.current?.getBoundingClientRect().left ?? 0), done)
          }
          onStep={(by) => move(width + by, true)}
          onReset={() => move(LIST_WIDTH.initial, true)}
        />
      )}
    </>
  );
}
