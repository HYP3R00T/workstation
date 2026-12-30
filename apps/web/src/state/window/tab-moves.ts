// What the tabs across the top can do, as plain steps from one state to the next. A tab is a project, Athena, or a page
// of the app such as Home. What is open in a project or with Athena is a space, kept by its key and not by its tab, so
// that closing a tab or turning it into another project loses nothing. The store is tabs.ts.

/** Pages that are not a conversation. */
export const PAGES = [
  "home",
  "studios",
  "inbox",
  "artifacts",
  "schedules",
  "activity",
  "usage",
  "gallery",
  "preferences",
] as const;
export type Page = (typeof PAGES)[number];

/** Athena's space: she is the Lead of every conversation outside a project. */
export const ATHENA = "@athena";
/** What stands beside the pages: only terminals, such as one that signs in to an account. */
export const BESIDE_PAGES = "@pages";

/** What a conversation has beside it. */
export const TOOLS = [
  "activity",
  "agents",
  "artifact",
  "files",
  "git",
  "page",
  "setup",
  "uses",
] as const;
export type Tool = (typeof TOOLS)[number];

/** A conversation, or one not started yet. */
export type Talk =
  | { type: "conversation"; of: number }
  | { type: "new"; section?: string | undefined };

/** Something open on the right side. */
export type Item =
  | Talk
  | { type: "terminal"; shell: string; title: string }
  /** `of` is the conversation it belongs to; none for one not started yet. */
  | { type: Tool; of?: number | undefined };

export type Space = {
  /** The project's Lead, or Athena; none until it was first opened. */
  lead?: number | undefined;
  /** What stands on the left; the Lead when it is not set. */
  left?: Talk | undefined;
  items: Item[];
  /** The key of the item in view on the right; the overview when it is not set. */
  on?: string | undefined;
  /** The right side shows. Beside a studio it takes the place of the chat. */
  right: boolean;
  /** Beside a studio: the chat shows, and not only the message box over the studio. */
  chat: boolean;
  /** The studio open beside the chat. */
  studio?: string | undefined;
  /** The projects list, when it was turned on or off by hand; else it shows unless a studio does. */
  list?: boolean | undefined;
  /** The project's own page, in place of all this. */
  page?: "overview" | "board" | undefined;
};

export type Tab =
  | { id: string; space: string }
  /** `from` is the tab the person was on when it opened. */
  | { id: string; page: Page; from?: string | undefined };

export type Tabs = {
  tabs: readonly Tab[];
  on: string;
  spaces: Readonly<Record<string, Space>>;
};

export const EMPTY: Space = { items: [], right: false, chat: true };

export const keyOf = (item: Item): string =>
  item.type === "new"
    ? "new"
    : item.type === "terminal"
      ? `terminal:${item.shell}`
      : `${item.type}:${item.of ?? "new"}`;

export const spaceIn = (state: Tabs, key: string): Space =>
  state.spaces[key] ?? EMPTY;

export const tabOf = (state: Tabs): Tab =>
  state.tabs.find((tab) => tab.id === state.on) ??
  state.tabs[0] ?? { id: state.on, page: "home" };

/** The key of the space in view, or undefined on a page. */
export const spaceKey = (state: Tabs): string | undefined => {
  const tab = tabOf(state);
  return "space" in tab ? tab.space : undefined;
};

export const change = (
  state: Tabs,
  key: string,
  how: (space: Space) => Space,
): Tabs => ({
  ...state,
  spaces: { ...state.spaces, [key]: how(spaceIn(state, key)) },
});

/** An id no tab has. */
const freeId = (state: Tabs): string => {
  let n = state.tabs.length + 1;
  while (state.tabs.some((tab) => tab.id === `t${n}`)) n += 1;
  return `t${n}`;
};

const inserted = (state: Tabs, tab: Tab): readonly Tab[] => {
  const at = state.tabs.findIndex((item) => item.id === state.on);
  return [...state.tabs.slice(0, at + 1), tab, ...state.tabs.slice(at + 1)];
};

/**
 * Goes to a project or Athena: to its tab when it has one, else the tab in view turns into it. With `behind` it gets a
 * tab of its own after the one in view, which stays in view. A page that leads somewhere is done, so its tab goes.
 */
export function openSpace(state: Tabs, key: string, behind = false): Tabs {
  const has = state.tabs.find((tab) => "space" in tab && tab.space === key);
  if (behind)
    return has === undefined
      ? {
          ...state,
          tabs: inserted(state, { id: freeId(state), space: key }),
        }
      : state;
  const from = tabOf(state);
  if (has !== undefined)
    return {
      ...state,
      tabs:
        "page" in from ? state.tabs.filter((tab) => tab !== from) : state.tabs,
      on: has.id,
    };
  return {
    ...state,
    tabs: state.tabs.map((tab) =>
      tab === from ? { id: tab.id, space: key } : tab,
    ),
    on: from.id,
  };
}

/** Opens Home in a tab of its own at the end, however many show it already. */
export function newTab(state: Tabs): Tabs {
  const id = freeId(state);
  return {
    ...state,
    tabs: [...state.tabs, { id, page: "home", from: state.on }],
    on: id,
  };
}

/** Goes to a page: in the tab in view when that is a page, else in one that is, best the one that shows it. */
export function openPage(state: Tabs, page: Page): Tabs {
  const now = tabOf(state);
  const pages = state.tabs.filter((tab) => "page" in tab);
  const has =
    "page" in now ? now : (pages.find((tab) => tab.page === page) ?? pages[0]);
  if (has === undefined) return openPage(newTab(state), page);
  return {
    ...state,
    tabs: state.tabs.map((tab) =>
      tab.id === has.id
        ? { id: tab.id, page, from: has === now ? has.from : state.on }
        : tab,
    ),
    on: has.id,
  };
}

export function closeTab(state: Tabs, id: string): Tabs {
  const at = state.tabs.findIndex((tab) => tab.id === id);
  const tab = state.tabs[at];
  if (tab === undefined) return state;
  const tabs = state.tabs.filter((item) => item !== tab);
  if (tabs.length === 0)
    return { ...state, tabs: [{ id, page: "home" }], on: id };
  if (state.on !== id) return { ...state, tabs };
  const from =
    "page" in tab ? tabs.find((item) => item.id === tab.from) : undefined;
  const next = from ?? tabs[at] ?? tabs[at - 1];
  return { ...state, tabs, on: next?.id ?? state.on };
}

export function moveTab(state: Tabs, id: string, to: number): Tabs {
  const tab = state.tabs.find((item) => item.id === id);
  if (tab === undefined || state.tabs[to] === tab) return state;
  const rest = state.tabs.filter((item) => item !== tab);
  return { ...state, tabs: [...rest.slice(0, to), tab, ...rest.slice(to)] };
}

/** The tab before or after the one in view, going round. */
export function stepTab(state: Tabs, by: 1 | -1): Tabs {
  const { length } = state.tabs;
  const at = state.tabs.findIndex((tab) => tab.id === state.on);
  const next = state.tabs[(at + by + length) % length];
  return next === undefined ? state : { ...state, on: next.id };
}

/** What stands on the left; undefined only while a project has no Lead yet. */
export const leftOf = ({ left, lead }: Space): Talk | undefined =>
  left ?? (lead === undefined ? undefined : { type: "conversation", of: lead });

const sameTalk = (one: Talk | undefined, other: Talk | undefined): boolean =>
  one !== undefined && other !== undefined && keyOf(one) === keyOf(other);

/** Puts one on the left; the Lead is what stands there when nothing is said. */
const withLeft = (space: Space, talk: Talk | undefined): Space => ({
  ...space,
  left:
    talk?.type === "conversation" && talk.of === space.lead ? undefined : talk,
});

export const itemOn = ({ items, on }: Space): Item | undefined =>
  items.find((item) => keyOf(item) === on);

/** Opens something on the right, or brings it up when it is open there. */
export function put(space: Space, item: Item): Space {
  const key = keyOf(item);
  const has = space.items.some((other) => keyOf(other) === key);
  return {
    ...space,
    items: has
      ? // A new conversation may be meant for another section now.
        space.items.map((other) => (keyOf(other) === key ? item : other))
      : [...space.items, item],
    on: key,
    right: true,
    chat: true,
    page: undefined,
  };
}

/**
 * Closes what is open on the right under this key; the one beside it comes into view. After the last one the overview
 * does, but beside a studio, where it would stand over the chat, the chat is back.
 */
export function drop(space: Space, key: string): Space {
  const at = space.items.findIndex((item) => keyOf(item) === key);
  if (at < 0) return space;
  const items = space.items.filter((_, index) => index !== at);
  const next = items[at] ?? items[at - 1];
  return {
    ...space,
    items,
    right: space.right && (space.studio === undefined || items.length > 0),
    ...(space.on === key
      ? { on: next === undefined ? undefined : keyOf(next) }
      : {}),
  };
}

/**
 * Shows a conversation: beside the Lead, or in place of the chat where a studio has the room beside it. The Lead always
 * goes left, and what stood there goes right.
 */
export function showTalk(space: Space, talk: Talk): Space {
  const now = { ...space, page: undefined, chat: true };
  const left = leftOf(space);
  if (space.studio !== undefined)
    return {
      ...withLeft(drop(now, keyOf(talk)), talk),
      right: false,
    };
  if (left === undefined || sameTalk(left, talk)) return withLeft(now, talk);
  if (talk.type === "conversation" && talk.of === space.lead)
    return put(withLeft(drop(now, keyOf(talk)), talk), left);
  return put(now, talk);
}

/** Changes the conversation in view on the right with the one on the left. */
export function swap(space: Space): Space {
  const item = itemOn(space);
  const left = leftOf(space);
  if (
    left === undefined ||
    (item?.type !== "conversation" && item?.type !== "new")
  )
    return space;
  return {
    ...withLeft(space, item),
    items: space.items.map((other) => (other === item ? left : other)),
    on: keyOf(left),
  };
}

/** Closes the conversation on the left: the one on the right takes its place, or a studio has all the room. */
export function closeLeft(space: Space): Space {
  if (space.studio !== undefined)
    return { ...space, chat: false, right: false };
  const on = itemOn(space);
  const talks = space.items.filter(
    (item) => item.type === "conversation" || item.type === "new",
  );
  const next = talks.find((item) => item === on) ?? talks[0];
  if (next !== undefined)
    return withLeft(drop(space, keyOf(next)), next as Talk);
  return { ...space, left: undefined };
}

/** Whether something stands where the conversation on the left could go to when it is closed. */
export const canCloseLeft = (space: Space): boolean =>
  space.studio !== undefined ||
  space.left !== undefined ||
  space.items.some(
    (item) => item.type === "conversation" || item.type === "new",
  );

/** Opens a studio beside the chat, or closes it. */
export function showStudio(space: Space, studio: string | undefined): Space {
  if (space.studio === studio) return { ...space, page: undefined };
  return {
    ...space,
    studio,
    right: false,
    chat: true,
    list: undefined,
    page: undefined,
  };
}

/** A conversation written as a new one has begun: it stands where that stood. */
export function began(space: Space, id: number): Space {
  const talk: Talk = { type: "conversation", of: id };
  if (space.left?.type === "new") return withLeft(space, talk);
  return {
    ...space,
    items: space.items.map((item) => (item.type === "new" ? talk : item)),
    on: space.on === "new" ? keyOf(talk) : space.on,
  };
}

export const listShows = (space: Space): boolean =>
  space.list ?? space.studio === undefined;

/** Takes away what belongs to conversations and projects that are gone. */
export function tidy(
  state: Tabs,
  has: {
    /** The Lead of a space, if it has one; false when the space is gone. */
    lead: (key: string) => number | undefined | false;
    conversation: (id: number) => boolean;
    section: (id: string) => boolean;
  },
): Tabs {
  let next = state;
  const gone = (item: Item): boolean =>
    item.type === "terminal"
      ? false
      : item.type === "new"
        ? item.section !== undefined && !has.section(item.section)
        : item.of !== undefined && !has.conversation(item.of);
  const keys = new Set([
    ...Object.keys(state.spaces),
    ...state.tabs.flatMap((tab) => ("space" in tab ? [tab.space] : [])),
  ]);
  for (const key of keys) {
    if (key === BESIDE_PAGES) continue;
    const space = spaceIn(state, key);
    const lead = has.lead(key);
    if (lead === false) {
      const { [key]: _, ...spaces } = next.spaces;
      next = { ...next, spaces };
      continue;
    }
    let now = space;
    if (now.lead !== lead) now = { ...now, lead };
    if (now.left !== undefined && gone(now.left))
      now = { ...now, left: undefined };
    for (const item of now.items) if (gone(item)) now = drop(now, keyOf(item));
    if (now !== space) next = change(next, key, () => now);
  }
  for (const tab of state.tabs)
    if ("space" in tab && has.lead(tab.space) === false)
      next = closeTab(next, tab.id);
  return next;
}

/** The conversations a space shows now; `covers` when its right side lies over the chat. */
export function onScreen(space: Space, covers: boolean): number[] {
  if (space.page !== undefined) return [];
  const over = covers || space.studio !== undefined;
  const left =
    space.right && over
      ? undefined
      : space.studio !== undefined && !space.chat
        ? undefined
        : leftOf(space);
  const right = space.right ? itemOn(space) : undefined;
  return [left, right].flatMap((item) =>
    item?.type === "conversation" ? [item.of] : [],
  );
}

/** The conversation being worked in: of two side by side the one last used, and one that covers the other. */
export function talkInUse(
  space: Space,
  covers: boolean,
  side: "left" | "right",
): Talk | undefined {
  const item = space.right ? itemOn(space) : undefined;
  return (item?.type === "conversation" || item?.type === "new") &&
    (covers || side === "right")
    ? item
    : leftOf(space);
}
