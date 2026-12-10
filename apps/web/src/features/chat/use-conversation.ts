// The client side of Core's protocol: one SSE stream for live events, HTTP for pages and sends.
//
// Core replays nothing: every (re)connect starts with a snapshot, which replaces what is live and merges into the items
// the page already has. A message is kept in local storage until Core has admitted it, and is sent again after a
// reconnect with the same client ID, which Core never runs twice.
import type {
  Item,
  Live,
  LiveText,
  Page,
  Preferences,
  ProviderState,
  SendResult,
  ServerEvent,
} from "@workstation/protocol";
import { useCallback, useEffect, useMemo, useReducer, useRef } from "react";
import { call } from "@/lib/api.ts";

export type Status = "connecting" | "live" | "offline" | "signed-out";
export type Outgoing = {
  clientId: string;
  text: string;
  state: "sending" | "sent";
};

type State = {
  status: Status;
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
};

type Action =
  | { type: "status"; status: Status }
  | { type: "snapshot"; page: Page; live: Live; text: LiveText | undefined }
  | { type: "items"; items: Item[] }
  | { type: "live"; live: Live }
  | { type: "text"; text: { generation: string; text: string } }
  | { type: "older"; page: Page }
  | { type: "loadingOlder"; loading: boolean }
  | { type: "replace"; item: Item }
  | { type: "outbox"; outbox: Outgoing[] }
  | { type: "providers"; state: ProviderState }
  | { type: "preferences"; preferences: Preferences };

const OUTBOX_KEY = "workstation.outbox";
const EMPTY_LIVE: Live = { busy: false, tools: [], queued: [] };

function loadOutbox(): Outgoing[] {
  try {
    const stored = JSON.parse(
      localStorage.getItem(OUTBOX_KEY) ?? "[]",
    ) as Outgoing[];
    return stored.map((message) => ({ ...message, state: "sending" }));
  } catch {
    return [];
  }
}

function saveOutbox(outbox: Outgoing[]): void {
  localStorage.setItem(
    OUTBOX_KEY,
    JSON.stringify(outbox.filter((message) => message.state === "sending")),
  );
}

function withItems(items: Map<number, Item>, added: Item[]): Map<number, Item> {
  const next = new Map(items);
  for (const item of added) if (!next.has(item.id)) next.set(item.id, item);
  return next;
}

/** Messages Core has placed or queued no longer need their local copy. */
function settleOutbox(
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

function reducer(state: State, action: Action): State {
  switch (action.type) {
    case "status":
      return { ...state, status: action.status };
    case "providers":
      return { ...state, providers: action.state };
    case "preferences":
      return { ...state, preferences: action.preferences };
    case "snapshot": {
      // Keep the pages already loaded when they join up with the snapshot; otherwise start again from it.
      const newestKnown = Math.max(0, ...state.items.keys());
      const joins =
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

export function useConversation() {
  const [state, dispatch] = useReducer(reducer, undefined, () => ({
    status: "connecting" as Status,
    items: new Map<number, Item>(),
    before: undefined,
    loadingOlder: false,
    live: EMPTY_LIVE,
    text: undefined,
    outbox: loadOutbox(),
    providers: undefined,
    preferences: undefined,
  }));
  const stateRef = useRef(state);
  stateRef.current = state;

  useEffect(() => saveOutbox(state.outbox), [state.outbox]);

  const post = useCallback(async (message: Outgoing): Promise<void> => {
    const response = await fetch("/api/messages", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ clientId: message.clientId, text: message.text }),
    }).catch(() => undefined);
    if (response?.ok !== true) return; // Sent again after the next reconnect.
    (await response.json()) as SendResult;
    const outbox = stateRef.current.outbox.map((queued) =>
      queued.clientId === message.clientId
        ? { ...queued, state: "sent" as const }
        : queued,
    );
    dispatch({
      type: "outbox",
      outbox: settleOutbox(
        outbox,
        stateRef.current.items.values(),
        stateRef.current.live,
      ),
    });
  }, []);

  useEffect(() => {
    let source: EventSource | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let attempt = 0;
    let watchdog: ReturnType<typeof setTimeout> | undefined;
    let stopped = false;

    const retry = () => {
      if (stopped) return;
      const delay = Math.min(5000, 250 * 2 ** attempt);
      attempt += 1;
      timer = setTimeout(probe, delay);
    };

    // Before reconnecting, tell "Core is down" from "this browser is signed out".
    const probe = async () => {
      const response = await fetch("/api/session").catch(() => undefined);
      if (stopped) return;
      if (response?.status === 401)
        return dispatch({ type: "status", status: "signed-out" });
      if (response?.ok === true) return connect();
      retry();
    };

    const connect = () => {
      dispatch({ type: "status", status: "connecting" });
      const events = new EventSource("/api/events");
      source = events;
      // Core pings every 10 seconds. A stream silent for longer is dead even if the browser has not noticed.
      const lost = () => {
        clearTimeout(watchdog);
        events.close();
        dispatch({ type: "status", status: "offline" });
        retry();
      };
      const alive = () => {
        clearTimeout(watchdog);
        watchdog = setTimeout(lost, 25_000);
      };
      alive();
      const on = (
        type: ServerEvent["type"],
        handle: (event: ServerEvent) => void,
      ) =>
        events.addEventListener(type, (message) => {
          alive();
          handle(JSON.parse((message as MessageEvent<string>).data));
        });
      on("ping", () => {});
      on(
        "preferences",
        (event) =>
          event.type === "preferences" &&
          dispatch({ type: "preferences", preferences: event.preferences }),
      );
      on(
        "providers",
        (event) =>
          event.type === "providers" &&
          dispatch({ type: "providers", state: event.state }),
      );
      on("snapshot", (event) => {
        if (event.type !== "snapshot") return;
        attempt = 0;
        dispatch({
          type: "snapshot",
          page: event.page,
          live: event.live,
          text: event.text,
        });
        for (const message of stateRef.current.outbox)
          if (message.state === "sending") void post(message);
      });
      on(
        "items",
        (event) =>
          event.type === "items" &&
          dispatch({ type: "items", items: event.items }),
      );
      on(
        "live",
        (event) =>
          event.type === "live" && dispatch({ type: "live", live: event.live }),
      );
      on("text", (event) => {
        if (event.type !== "text") return;
        const { generation, offset, text } = event.text;
        const current = stateRef.current.text;
        if (offset === 0)
          return dispatch({ type: "text", text: { generation, text } });
        if (
          current?.generation === generation &&
          current.text.length === offset
        ) {
          return dispatch({
            type: "text",
            text: { generation, text: current.text + text },
          });
        }
        // Out of step: reconnect for a fresh snapshot.
        clearTimeout(watchdog);
        events.close();
        retry();
      });
      events.onerror = lost;
    };

    connect();
    return () => {
      stopped = true;
      source?.close();
      clearTimeout(timer);
      clearTimeout(watchdog);
    };
  }, [post]);

  const send = useCallback(
    (text: string) => {
      const message: Outgoing = {
        clientId: crypto.randomUUID(),
        text,
        state: "sending",
      };
      dispatch({
        type: "outbox",
        outbox: [...stateRef.current.outbox, message],
      });
      void post(message);
    },
    [post],
  );

  const loadOlder = useCallback(async () => {
    const { before, loadingOlder } = stateRef.current;
    if (before === undefined || loadingOlder) return;
    dispatch({ type: "loadingOlder", loading: true });
    const response = await fetch(
      `/api/messages?before=${before}&limit=30`,
    ).catch(() => undefined);
    if (response?.ok !== true)
      return dispatch({ type: "loadingOlder", loading: false });
    dispatch({ type: "older", page: (await response.json()) as Page });
  }, []);

  const loadFull = useCallback(async (id: number) => {
    const response = await fetch(`/api/messages/${id}`).catch(() => undefined);
    if (response?.ok === true)
      dispatch({ type: "replace", item: (await response.json()) as Item });
  }, []);

  const items = useMemo(
    () => [...state.items.values()].sort((a, b) => a.id - b.id),
    [state.items],
  );

  /** Stop the answer being written. Resolves to a problem to show, or undefined. */
  const stop = useCallback(() => call("POST", "/api/stop"), []);

  return { ...state, items, send, loadOlder, loadFull, stop };
}
