// The tabs across the top and what is open in each, kept in this browser. The steps themselves are in tab-moves.ts; here
// is where they are kept, and what finds the space that a conversation belongs to.
import type { Workspace } from "@workstation/protocol";
import { createStore } from "@/lib/store.ts";
import { clientPreferences } from "@/state/settings/preferences.tsx";
import { leadIn, spaceOf } from "@/state/workspace/spaces.ts";
import { focusChatInput } from "./chat-input.ts";
import {
  ATHENA,
  began,
  change,
  drop,
  openPage as goToPage,
  openSpace as goToSpace,
  type Item,
  keyOf,
  leftOf,
  newTab,
  PAGES,
  put,
  type Space,
  showStudio,
  showTalk,
  spaceIn,
  spaceKey,
  type Tabs,
  type Talk,
  tabOf,
  tidy,
} from "./tab-moves.ts";

const KEY = "workstation.tabs.v1";

const HOME: Tabs = {
  tabs: [{ id: "t1", page: "home" }],
  on: "t1",
  spaces: {},
};

/** Usage was a page of its own once: its tab is the one of Activity, unless that is open too. */
function withoutUsage(value: Tabs): Tabs {
  const old = value.tabs.find(
    (tab) => "page" in tab && (tab.page as string) === "usage",
  );
  if (old === undefined) return value;
  const there = value.tabs.find(
    (tab) => "page" in tab && tab.page === "activity",
  );
  return {
    ...value,
    tabs:
      there === undefined
        ? value.tabs.map((tab) =>
            tab === old ? { id: old.id, page: "activity" } : tab,
          )
        : value.tabs.filter((tab) => tab !== old),
    on: there !== undefined && value.on === old.id ? there.id : value.on,
  };
}

/** What was kept, as far as this version knows it. */
export function readTabs(text: string | null): Tabs | undefined {
  try {
    const kept = JSON.parse(text ?? "null") as Tabs | null;
    if (kept === null || !Array.isArray(kept.tabs)) return undefined;
    const value = withoutUsage(kept);
    const tabs = value.tabs.filter((tab) =>
      "space" in tab
        ? typeof tab.space === "string"
        : (PAGES as readonly string[]).includes(tab.page),
    );
    const [first] = tabs;
    if (first === undefined) return undefined;
    return {
      tabs,
      on: tabs.some((tab) => tab.id === value.on) ? value.on : first.id,
      spaces: value.spaces ?? {},
    };
  } catch {
    return undefined;
  }
}

/** A reload finds everything as it was. A window that opens anew starts on Home, unless Appearance says otherwise. */
function start(): Tabs {
  if (typeof document === "undefined") return HOME;
  const here = readTabs(sessionStorage.getItem(KEY));
  if (here !== undefined) return here;
  const kept = readTabs(localStorage.getItem(KEY)) ?? HOME;
  return clientPreferences()?.values["appearance.openAtStart"] === "last"
    ? kept
    : goToPage(kept, "home");
}

const store = createStore<Tabs>(start());
export const useTabs = store.use;
export const tabsNow = store.get;

export function setTabs(how: (state: Tabs) => Tabs): void {
  const moved = how(store.get());
  // A space opened just now gets its Lead, and nothing that is gone comes back.
  const next = workspace === undefined ? moved : tidied(moved, workspace);
  if (next === store.get()) return;
  store.set(next);
  const text = JSON.stringify(next);
  try {
    sessionStorage.setItem(KEY, text);
    localStorage.setItem(KEY, text);
  } catch {
    // Storage is full or blocked: the tabs last until the page is closed.
  }
}

export const changeSpace = (key: string, how: (space: Space) => Space): void =>
  setTabs((state) => change(state, key, how));

/** The space in view, or undefined on a page. */
export function useSpace(): { key: string; space: Space } | undefined {
  const state = store.use();
  const key = spaceKey(state);
  return key === undefined ? undefined : { key, space: spaceIn(state, key) };
}

let workspace: Workspace | undefined;
/** Conversations made just now, which the workspace does not list yet, and the space each is in. */
const made = new Map<number, string>();
/** One to open as soon as it is listed. */
let awaited: { id: number; behind: boolean } | undefined;

const tidied = (state: Tabs, now: Workspace): Tabs =>
  tidy(state, {
    lead: (key) => leadIn(now, key),
    conversation: (id) =>
      made.has(id) || now.conversations.some((item) => item.id === id),
    section: (id) => now.sections.some((item) => item.id === id),
  });

/** The workspace as Core sent it: what is gone leaves the tabs, and what was awaited opens. */
export function setWorkspace(next: Workspace): void {
  workspace = next;
  const listed = new Set(next.conversations.map((item) => item.id));
  for (const id of made.keys()) if (listed.has(id)) made.delete(id);
  setTabs((state) => state);
  if (awaited !== undefined && listed.has(awaited.id)) {
    const { id, behind } = awaited;
    awaited = undefined;
    openConversation(id, behind);
  }
}

export const openPage = (page: (typeof PAGES)[number]): void =>
  setTabs((state) => goToPage(state, page));

/** Opens a new tab on Home, with the message box ready to write in. */
export function openNewTab(): void {
  setTabs(newTab);
  // Once Home is drawn, and after what was pressed took the focus.
  setTimeout(focusChatInput, 0);
}

/** Whether a click asks for a tab of its own: with Ctrl or Cmd held, or with the middle button. */
export const asksBehind = (event: {
  ctrlKey: boolean;
  metaKey: boolean;
  button: number;
}): boolean => event.ctrlKey || event.metaKey || event.button === 1;

/** Goes to a project or Athena. In view already, it brings its Lead back. */
export function openSpace(key: string, behind = false): void {
  setTabs((state) =>
    !behind && spaceKey(state) === key
      ? change(state, key, (space) =>
          space.lead === undefined
            ? { ...space, page: undefined }
            : showTalk(space, { type: "conversation", of: space.lead }),
        )
      : goToSpace(state, key, behind),
  );
}

/** Opens a conversation in the tab of its project, or with Athena when it has none. */
export function openConversation(id: number, behind = false) {
  const key = made.get(id) ?? spaceOf(workspace, id);
  if (key === undefined) {
    awaited = { id, behind };
    return;
  }
  setTabs((state) =>
    change(goToSpace(state, key, behind), key, (space) =>
      showTalk(space, { type: "conversation", of: id }),
    ),
  );
}

/** Opens a conversation from one in this space; one made from it just now, such as a fork, is in this space too. */
export function openMade(key: string, id: number) {
  if (spaceOf(workspace, id) !== undefined) return openConversation(id);
  made.set(id, key);
  changeSpace(key, (space) =>
    showTalk(space, { type: "conversation", of: id }),
  );
}

/** Shows a conversation in the tab in view, wherever it belongs. */
export function openHere(id: number) {
  const key = spaceKey(tabsNow());
  if (key === undefined) return openConversation(id);
  if (spaceOf(workspace, id) === undefined) made.set(id, key);
  changeSpace(key, (space) =>
    showTalk(space, { type: "conversation", of: id }),
  );
}

/** Puts a conversation on the right of what is in view, or takes it away when it is there. */
export function toggleBeside(id: number) {
  const key = spaceKey(tabsNow());
  const item: Item = { type: "conversation", of: id };
  if (key === undefined) return openConversation(id);
  changeSpace(key, (space) => {
    const left = leftOf(space);
    if (left !== undefined && keyOf(left) === keyOf(item)) return space;
    if (!space.right || space.on !== keyOf(item))
      return space.studio === undefined
        ? put(space, item)
        : showTalk(space, item);
    const next = drop(space, keyOf(item));
    return next.items.length === 0 ? { ...next, right: false } : next;
  });
}

/** Shows or hides the right side of the tab in view. */
export function toggleRight(): void {
  const key = spaceKey(tabsNow());
  if (key !== undefined)
    changeSpace(key, (space) => ({
      ...space,
      right: !space.right,
      chat: true,
      page: undefined,
    }));
}

/** A conversation written as a new one in this space has begun. */
export function hasBegun(key: string, id: number): void {
  made.set(id, key);
  changeSpace(key, (space) => began(space, id));
}

const sectionSpace = (section: string | undefined): string =>
  workspace?.sections.find((item) => item.id === section)?.projectId ?? ATHENA;

/** Opens a new conversation in a section, or outside every project. Core keeps it once its first message is sent. */
export function startDraft(section: string | undefined): void {
  const key = sectionSpace(section);
  const talk: Talk = {
    type: "new",
    ...(section === undefined ? {} : { section }),
  };
  setTabs((state) =>
    change(goToSpace(state, key), key, (space) => {
      const left = leftOf(space);
      // It stands on the left already: only its section changes.
      return left?.type === "new"
        ? { ...space, left: talk, page: undefined }
        : showTalk(space, talk);
    }),
  );
}

/** The conversation not started yet in this space goes to another section, whose project may have another tab. */
export function moveDraft(key: string, section: string | undefined): void {
  if (sectionSpace(section) !== key)
    changeSpace(key, (space) =>
      space.left?.type === "new"
        ? { ...space, left: undefined }
        : drop(space, "new"),
    );
  startDraft(section);
}

/** A new conversation in the space in view: in its project's first section. */
export function startDraftHere(): void {
  const key = spaceKey(tabsNow());
  startDraft(workspace?.sections.find((item) => item.projectId === key)?.id);
}

/** Opens something beside a conversation: in the space in view, or the conversation's own when a page is in view. */
export function openBeside(item: Item, of: number | undefined): void {
  if (spaceKey(tabsNow()) === undefined && of !== undefined)
    openConversation(of);
  const key = spaceKey(tabsNow());
  if (key !== undefined) changeSpace(key, (space) => put(space, item));
}

/** Opens a studio beside the chat of its project, or of Athena when it has none. */
export function openStudioIn(
  studio: string,
  { behind = false, key }: { behind?: boolean; key?: string } = {},
): void {
  const at =
    key ??
    workspace?.projects.find((item) => item.studio === studio)?.id ??
    ATHENA;
  setTabs((state) =>
    change(goToSpace(state, at, behind), at, (space) =>
      showStudio(space, studio),
    ),
  );
}

/** Where the person was: what a step back or forward returns to. */
export type Moment =
  | { page: (typeof PAGES)[number] }
  | {
      space: string;
      left?: Talk | undefined;
      /** The conversation that was in view on the right. */
      beside?: Talk | undefined;
      studio?: string | undefined;
      page?: Space["page"];
    };

export function momentOf(state: Tabs): Moment {
  const tab = tabOf(state);
  if ("page" in tab) return { page: tab.page };
  const { left, studio, page, ...space } = spaceIn(state, tab.space);
  const on = space.right
    ? space.items.find((item) => keyOf(item) === space.on)
    : undefined;
  return {
    space: tab.space,
    left,
    studio,
    page,
    beside: on?.type === "conversation" || on?.type === "new" ? on : undefined,
  };
}

/** Returns to a moment; false when its project is gone. */
export function returnTo(moment: Moment): boolean {
  if (!("space" in moment)) {
    openPage(moment.page);
    return true;
  }
  const { space: key, left, beside, studio, page } = moment;
  if (workspace !== undefined && leadIn(workspace, key) === false) return false;
  setTabs((state) =>
    change(goToSpace(state, key), key, (space) => {
      const on = space.items.find((item) => keyOf(item) === space.on);
      const talks = on?.type === "conversation" || on?.type === "new";
      const now = {
        ...space,
        left,
        studio,
        ...(studio === space.studio ? {} : { chat: true, list: undefined }),
      };
      return {
        ...(beside === undefined
          ? { ...now, right: talks ? false : now.right }
          : put(now, beside)),
        page,
      };
    }),
  );
  return true;
}
