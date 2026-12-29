// The state of the open conversation and how each event changes it; use-conversation.ts feeds it.

import type {
  Attachments,
  Item,
  Live,
  LiveText,
  Page,
  Preferences,
  ProviderState,
  SendMode,
  Workspace,
} from "@workstation/protocol";
import type { Status } from "@/state/core/connection.ts";

export type Outgoing = {
  /** The conversation it was written in. */
  conversationId: number;
  clientId: string;
  text: string;
  state: "sending" | "sent";
  /** A steer joins the work under way; a follow-up (the default) waits for the answer. */
  mode?: SendMode;
  attachments?: Attachments;
};

type State = {
  status: Status;
  /** The conversation streamed, as Core's last snapshot named it. */
  conversationId: number | undefined;
  /** Projects, sections and every conversation. */
  workspace: Workspace | undefined;
  items: Map<number, Item>;
  /** Cursor for the next older page; undefined at the start of the conversation. */
  before: number | undefined;
  loadingOlder: boolean;
  live: Live;
  text: { generation: string; text: string } | undefined;
  outbox: Outgoing[];
  /** Model providers, the chosen model and any sign-in in progress. */
  providers: ProviderState | undefined;
  /** The owner's preferences, as Core last sent them. */
  preferences: Preferences | undefined;
  /** What each conversation last showed, so going back to one is instant while its own snapshot is on the way. */
  cache: Map<number, Shown>;
};

export type Shown = Pick<State, "items" | "before" | "live" | "text">;

type Action =
  | { type: "status"; status: Status }
  | {
      type: "snapshot";
      conversationId: number;
      page: Page;
      live: Live;
      text: LiveText | undefined;
    }
  | {
      type: "switch";
      requested: number | undefined;
      keepStatus: boolean;
      /** Its newest messages, when they were read before the click. */
      ahead: Page | undefined;
    }
  | { type: "workspace"; workspace: Workspace }
  | { type: "items"; items: Item[] }
  | { type: "finished"; items: readonly { id: number; at: number }[] }
  | { type: "live"; live: Live }
  | { type: "text"; text: { generation: string; text: string } }
  | { type: "older"; page: Page }
  | { type: "loadingOlder"; loading: boolean }
  | { type: "replace"; item: Item }
  | { type: "outbox"; outbox: Outgoing[] }
  | { type: "providers"; state: ProviderState }
  | { type: "preferences"; preferences: Preferences };

export const OUTBOX_KEY = "workstation.outbox";

export const EMPTY_LIVE: Live = { busy: false, tools: [], queued: [] };

export function loadOutbox(key: string): Outgoing[] {
  try {
    const stored = JSON.parse(localStorage.getItem(key) ?? "[]") as Outgoing[];
    // Messages kept before conversations had IDs cannot be placed; they are dropped.
    return stored
      .filter((message) => typeof message.conversationId === "number")
      .map((message) => ({ ...message, state: "sending" }));
  } catch {
    return [];
  }
}

export function saveOutbox(key: string, outbox: Outgoing[]): void {
  const waiting = outbox.filter((message) => message.state === "sending");
  try {
    localStorage.setItem(key, JSON.stringify(waiting));
  } catch {
    // The browser keeps about 5 MB: a message with larger files is only lost if the page closes while it is sent.
    localStorage.setItem(
      key,
      JSON.stringify(
        waiting.filter((message) => message.attachments === undefined),
      ),
    );
  }
}

function withItems(items: Map<number, Item>, added: Item[]): Map<number, Item> {
  // One that is known is kept, as all of its text may have been loaded, but for when its work ended.
  const fresh = added.flatMap((item) => {
    const known = items.get(item.id);
    if (known === undefined) return [item];
    return known.kind === "assistant" &&
      item.kind === "assistant" &&
      known.workFinishedAt === undefined &&
      item.workFinishedAt !== undefined
      ? [{ ...known, workFinishedAt: item.workFinishedAt }]
      : [];
  });
  // The same map when there is nothing new, so that the transcript is not sorted and drawn again for it.
  if (fresh.length === 0) return items;
  const next = new Map(items);
  for (const item of fresh) next.set(item.id, item);
  return next;
}

/** Messages Core has placed or queued no longer need their local copy. */
export function settleOutbox(
  outbox: Outgoing[],
  items: Iterable<Item>,
  live: Live,
): Outgoing[] {
  const known = new Set<string>();
  for (const item of items)
    if (item.kind === "user" && item.clientId !== undefined)
      known.add(item.clientId);
  for (const queued of live.queued)
    if (queued.clientId !== undefined) known.add(queued.clientId);
  const next = outbox.filter(
    (message) => message.state === "sending" || !known.has(message.clientId),
  );
  return next.length === outbox.length ? outbox : next;
}

/** A conversation not opened before, as it shows from the messages read ahead until its snapshot comes. */
function shownAhead(
  { workspace }: State,
  { requested, ahead }: Extract<Action, { type: "switch" }>,
): Shown | undefined {
  if (ahead === undefined) return undefined;
  const busy = workspace?.conversations.some(
    (item) => item.id === requested && item.busy,
  );
  return {
    items: withItems(new Map(), ahead.items),
    before: ahead.before,
    live: busy === true ? { ...EMPTY_LIVE, busy } : EMPTY_LIVE,
    text: undefined,
  };
}

export function reducer(state: State, action: Action): State {
  switch (action.type) {
    case "status":
      return { ...state, status: action.status };
    case "providers":
      return { ...state, providers: action.state };
    case "preferences":
      return { ...state, preferences: action.preferences };
    case "workspace":
      return { ...state, workspace: action.workspace };
    case "switch": {
      // Keep what the conversation we leave showed, and show what the one we enter last showed, if anything.
      const cache = new Map(state.cache);
      if (state.conversationId !== undefined)
        cache.set(state.conversationId, {
          items: state.items,
          before: state.before,
          live: state.live,
          text: state.text,
        });
      for (const id of cache.keys()) {
        if (cache.size <= 12) break;
        if (id !== action.requested) cache.delete(id);
      }
      const known =
        action.requested === undefined
          ? undefined
          : (cache.get(action.requested) ?? shownAhead(state, action));
      return {
        ...state,
        ...(action.keepStatus ? {} : { status: "connecting" as Status }),
        conversationId: known === undefined ? undefined : action.requested,
        items: known?.items ?? new Map(),
        before: known?.before,
        loadingOlder: false,
        live: known?.live ?? EMPTY_LIVE,
        text: known?.text,
        cache,
      };
    }
    case "snapshot": {
      // Keep the pages already loaded when they join up with the snapshot; otherwise start again from it.
      const newestKnown = Math.max(0, ...state.items.keys());
      const joins =
        state.conversationId === action.conversationId &&
        state.items.size > 0 &&
        action.page.before !== undefined &&
        newestKnown >= action.page.before;
      const items = joins
        ? withItems(state.items, action.page.items)
        : withItems(new Map(), action.page.items);
      const text =
        action.text === undefined
          ? undefined
          : { generation: action.text.generation, text: action.text.text };
      return {
        ...state,
        status: "live",
        conversationId: action.conversationId,
        items,
        before: joins ? state.before : action.page.before,
        live: action.live,
        text,
        outbox: settleOutbox(state.outbox, items.values(), action.live),
      };
    }
    case "items": {
      const items = withItems(state.items, action.items);
      return {
        ...state,
        items,
        outbox: settleOutbox(state.outbox, items.values(), state.live),
      };
    }
    case "finished": {
      const items = new Map(state.items);
      for (const { id, at } of action.items) {
        const item = items.get(id);
        if (item?.kind === "assistant")
          items.set(id, { ...item, workFinishedAt: at });
      }
      return { ...state, items };
    }
    case "live":
      return {
        ...state,
        live: action.live,
        text: action.live.generation === undefined ? undefined : state.text,
        outbox: settleOutbox(state.outbox, state.items.values(), action.live),
      };
    case "text":
      return { ...state, text: action.text };
    case "older":
      return {
        ...state,
        items: withItems(state.items, action.page.items),
        before: action.page.before,
        loadingOlder: false,
      };
    case "loadingOlder":
      return { ...state, loadingOlder: action.loading };
    case "replace": {
      const items = new Map(state.items);
      items.set(action.item.id, action.item);
      return { ...state, items };
    }
    case "outbox":
      return { ...state, outbox: action.outbox };
  }
}
