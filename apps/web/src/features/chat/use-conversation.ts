// The client side of Core's protocol: one SSE stream for the chosen conversation's live events and the workspace,
// HTTP for pages and sends. Choosing another conversation opens a new stream. With no conversation chosen (a new one
// not yet started) the stream carries only the workspace, providers and preferences.
//
// Core replays nothing: every (re)connect starts with a snapshot, which replaces what is live and merges into the items
// the page already has. A message is kept in local storage until Core has admitted it, and is sent again after a
// reconnect with the same client ID, which Core never runs twice.
import type {
  AskAnswer,
  ConversationInfo,
  ImageAttachment,
  Item,
  Live,
  LiveText,
  Page,
  Preferences,
  ProviderState,
  SendMode,
  SendResult,
  ServerEvent,
  Workspace,
} from "@workstation/protocol";
import { useCallback, useEffect, useMemo, useReducer, useRef } from "react";
import { call } from "@/lib/api.ts";
import { prefillComposer, unsent } from "./prefill.ts";

export type Status = "connecting" | "live" | "offline" | "signed-out";
export type Outgoing = {
  /** The conversation it was written in. */
  conversationId: number;
  clientId: string;
  text: string;
  state: "sending" | "sent";
  /** A steer joins the work under way; a follow-up (the default) waits for the answer. */
  mode?: SendMode;
  images?: readonly ImageAttachment[];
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

type Shown = Pick<State, "items" | "before" | "live" | "text">;

type Action =
  | { type: "status"; status: Status }
  | {
      type: "snapshot";
      conversationId: number;
      page: Page;
      live: Live;
      text: LiveText | undefined;
    }
  | { type: "switch"; requested: number | undefined; keepStatus: boolean }
  | { type: "workspace"; workspace: Workspace }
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

function loadOutbox(key: string): Outgoing[] {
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

function saveOutbox(key: string, outbox: Outgoing[]): void {
  localStorage.setItem(
    key,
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
          : cache.get(action.requested);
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

/** The address of one of Durable's controls on the conversation streamed now. */
function actionPath(
  state: { current: { conversationId: number | undefined } },
  action: string,
): string {
  return `/api/conversations/${state.current.conversationId}/${action}`;
}

/**
 * Streams conversation `requested`; with none, only the workspace, providers and preferences. Each user of the hook
 * keeps its unsent messages under its own `outboxKey`.
 */
export function useConversation(
  requested: number | undefined,
  outboxKey = OUTBOX_KEY,
  split = false,
) {
  const [state, dispatch] = useReducer(reducer, undefined, () => ({
    status: "connecting" as Status,
    conversationId: undefined,
    workspace: undefined,
    items: new Map<number, Item>(),
    before: undefined,
    loadingOlder: false,
    live: EMPTY_LIVE,
    text: undefined,
    outbox: loadOutbox(outboxKey),
    providers: undefined,
    preferences: undefined,
    cache: new Map<number, Shown>(),
  }));
  const stateRef = useRef(state);
  stateRef.current = state;

  useEffect(
    () => saveOutbox(outboxKey, state.outbox),
    [outboxKey, state.outbox],
  );

  const post = useCallback(async (message: Outgoing): Promise<void> => {
    const response = await fetch(
      `/api/conversations/${message.conversationId}/messages`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          clientId: message.clientId,
          text: message.text,
          ...(message.mode === undefined ? {} : { mode: message.mode }),
          ...(message.images === undefined ? {} : { images: message.images }),
        }),
      },
    ).catch(() => undefined);
    if (response === undefined || response.status >= 500) return; // Sent again after the next reconnect.
    if (!response.ok) {
      // The conversation is gone, or Core refused the message: sending again would not help.
      dispatch({
        type: "outbox",
        outbox: stateRef.current.outbox.filter(
          (queued) => queued.clientId !== message.clientId,
        ),
      });
      return;
    }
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

  const openStream = useCallback(
    ({
      url,
      app,
      conversation,
      first,
      requested,
    }: {
      url: string;
      app: boolean;
      conversation: boolean;
      first?: () => void;
      requested: number | undefined;
    }) => {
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
          return app && dispatch({ type: "status", status: "signed-out" });
        if (response?.ok === true) return connect();
        retry();
      };

      const connect = () => {
        if (app) dispatch({ type: "status", status: "connecting" });
        const events = new EventSource(url);
        source = events;
        // Core pings every 10 seconds. A stream silent for longer is dead even if the browser has not noticed.
        const lost = () => {
          clearTimeout(watchdog);
          events.close();
          if (app) dispatch({ type: "status", status: "offline" });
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
            app &&
            event.type === "preferences" &&
            dispatch({ type: "preferences", preferences: event.preferences }),
        );
        on("workspace", (event) => {
          if (!app || event.type !== "workspace") return;
          dispatch({ type: "workspace", workspace: event.workspace });
          // Without a conversation, the workspace is all there is to wait for.
          if (requested === undefined || !conversation) {
            attempt = 0;
            dispatch({ type: "status", status: "live" });
          }
        });
        on(
          "providers",
          (event) =>
            app &&
            event.type === "providers" &&
            dispatch({ type: "providers", state: event.state }),
        );
        on("snapshot", (event) => {
          if (!conversation || event.type !== "snapshot") return;
          attempt = 0;
          dispatch({
            type: "snapshot",
            conversationId: event.conversationId,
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
            conversation &&
            event.type === "items" &&
            dispatch({ type: "items", items: event.items }),
        );
        on(
          "live",
          (event) =>
            conversation &&
            event.type === "live" &&
            dispatch({ type: "live", live: event.live }),
        );
        on("text", (event) => {
          if (!conversation || event.type !== "text") return;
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

      first?.();
      connect();
      return () => {
        stopped = true;
        source?.close();
        clearTimeout(timer);
        clearTimeout(watchdog);
      };
    },
    [post],
  );
  // One stream for the app (workspace, providers, preferences, and the connection state) that stays open while the
  // conversation changes, and one for the conversation shown. The coordinator's window has only its own conversation
  // and keeps both on one stream (`split` false).
  useEffect(() => {
    if (split) return;
    return openStream({
      url: `/api/events?conversation=${requested ?? "none"}`,
      app: true,
      conversation: true,
      first: () => dispatch({ type: "switch", requested, keepStatus: false }),
      requested,
    });
  }, [split, requested, openStream]);
  useEffect(() => {
    if (!split) return;
    return openStream({
      url: "/api/events?conversation=none",
      app: true,
      conversation: false,
      requested: undefined,
    });
  }, [split, openStream]);
  useEffect(() => {
    if (!split) return;
    dispatch({ type: "switch", requested, keepStatus: true });
    if (requested === undefined) return;
    return openStream({
      url: `/api/events?conversation=${requested}`,
      app: false,
      conversation: true,
      requested,
    });
  }, [split, requested, openStream]);

  const send = useCallback(
    (text: string, mode?: SendMode, images?: readonly ImageAttachment[]) => {
      const conversationId = stateRef.current.conversationId;
      if (conversationId === undefined) return;
      const message: Outgoing = {
        conversationId,
        clientId: crypto.randomUUID(),
        text,
        state: "sending",
        ...(mode === undefined ? {} : { mode }),
        ...(images === undefined || images.length === 0 ? {} : { images }),
      };
      dispatch({
        type: "outbox",
        outbox: [...stateRef.current.outbox, message],
      });
      void post(message);
    },
    [post],
  );

  /**
   * Starts a conversation with its first message, in a section or on its own. Core keeps a conversation only once
   * something is said in it. Resolves to its ID, or a problem to show.
   */
  const start = useCallback(
    async (
      sectionId: string | undefined,
      text: string,
      images?: readonly ImageAttachment[],
    ): Promise<{ id: number } | { error: string }> => {
      const clientId = crypto.randomUUID();
      const response = await fetch("/api/conversations", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          ...(sectionId === undefined ? {} : { sectionId }),
          message: {
            clientId,
            text,
            ...(images === undefined ? {} : { images }),
          },
        }),
      }).catch(() => undefined);
      if (response === undefined) return { error: "Core is not answering." };
      const body = (await response.json().catch(() => ({}))) as {
        id?: number;
        error?: string;
      };
      if (!response.ok || body.id === undefined)
        return { error: body.error ?? `Core answered ${response.status}.` };
      // Shown as sent until the new conversation's snapshot has it.
      dispatch({
        type: "outbox",
        outbox: [
          ...stateRef.current.outbox,
          { conversationId: body.id, clientId, text, state: "sent" },
        ],
      });
      return { id: body.id };
    },
    [],
  );

  const loadOlder = useCallback(async () => {
    const { before, loadingOlder, conversationId } = stateRef.current;
    if (before === undefined || loadingOlder || conversationId === undefined)
      return;
    dispatch({ type: "loadingOlder", loading: true });
    const response = await fetch(
      `/api/conversations/${conversationId}/messages?before=${before}&limit=30`,
    ).catch(() => undefined);
    if (
      response?.ok !== true ||
      stateRef.current.conversationId !== conversationId
    )
      return dispatch({ type: "loadingOlder", loading: false });
    dispatch({ type: "older", page: (await response.json()) as Page });
  }, []);

  const loadFull = useCallback(async (id: number) => {
    const conversationId = stateRef.current.conversationId;
    if (conversationId === undefined) return;
    const response = await fetch(
      `/api/conversations/${conversationId}/messages/${id}`,
    ).catch(() => undefined);
    if (
      response?.ok === true &&
      stateRef.current.conversationId === conversationId
    )
      dispatch({ type: "replace", item: (await response.json()) as Item });
  }, []);

  const items = useMemo(
    () => [...state.items.values()].sort((a, b) => a.id - b.id),
    [state.items],
  );

  /**
   * Stop the answer being written. What the owner sent and the agent had not read yet goes back to the message box.
   * Resolves to a problem to show, or undefined.
   */
  const stop = useCallback(async () => {
    const { conversationId, live } = stateRef.current;
    const back = unsent(live.queued).map((item) => item.text);
    const problem = await call(
      "POST",
      `/api/conversations/${conversationId}/stop`,
    );
    if (
      problem === undefined &&
      back.length > 0 &&
      stateRef.current.conversationId === conversationId
    )
      prefillComposer(back.join("\n\n"));
    return problem;
  }, []);

  // Durable's other controls. Each resolves to a problem to show, or undefined.
  /** Take back a queued message before the agent gets it. */
  const withdraw = useCallback(
    (submissionId: number) =>
      call("DELETE", actionPath(stateRef, `queued/${submissionId}`)),
    [],
  );
  /** Reply to a question the agent is waiting on (`ask_human`). */
  const answer = useCallback(
    (callId: string, reply: AskAnswer) =>
      call("POST", actionPath(stateRef, "answer"), { callId, answer: reply }),
    [],
  );
  /** Answer again from where a stopped or failed answer left off. */
  const continueAnswer = useCallback(
    () => call("POST", actionPath(stateRef, "continue")),
    [],
  );
  /** Summarize older messages now, so the model reads a summary instead of them. */
  const compact = useCallback(
    async (instructions?: string): Promise<string | undefined> => {
      const response = await fetch(actionPath(stateRef, "compact"), {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(
          instructions === undefined ? {} : { instructions },
        ),
      }).catch(() => undefined);
      if (response === undefined) return "Core did not answer. Is it running?";
      const body = (await response.json().catch(() => ({}))) as {
        compacted?: boolean;
        error?: string;
      };
      if (!response.ok)
        return body.error ?? `Core answered ${response.status}.`;
      return body.compacted === false
        ? "There is too little to summarize yet."
        : undefined;
    },
    [],
  );
  /** Start a new context, from nothing or from a handoff note. The messages stay in the transcript. */
  const reset = useCallback(
    (handoff?: string) =>
      call(
        "POST",
        actionPath(stateRef, "reset"),
        handoff === undefined ? {} : { handoff },
      ),
    [],
  );
  /**
   * A new conversation with this one's messages up to item `at`; with `text`, user message `at` is replaced by it.
   * `side` makes a side chat with every message so far.
   * Resolves to the new conversation's ID, or a problem to show.
   */
  const fork = useCallback(
    async (
      at: number | "side",
      text?: string,
    ): Promise<{ id: number } | { error: string }> => {
      const response = await fetch(actionPath(stateRef, "fork"), {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          ...(at === "side" ? { side: true } : { at }),
          ...(text === undefined
            ? {}
            : { message: { clientId: crypto.randomUUID(), text } }),
        }),
      }).catch(() => undefined);
      if (response === undefined)
        return { error: "Core did not answer. Is it running?" };
      const body = (await response.json().catch(() => ({}))) as Partial<
        ConversationInfo & { error: string }
      >;
      if (!response.ok || body.id === undefined)
        return { error: body.error ?? `Core answered ${response.status}.` };
      return { id: body.id };
    },
    [],
  );

  // Only this conversation's unsent messages show in it, also while it connects.
  const showing = state.conversationId ?? requested;
  const outbox = useMemo(
    () => state.outbox.filter((message) => message.conversationId === showing),
    [state.outbox, showing],
  );

  // The conversation asked for has not shown yet; with a connection that is up, only it is loading.
  const loading = requested !== undefined && state.conversationId !== requested;
  return {
    ...state,
    loading,
    outbox,
    items,
    send,
    start,
    loadOlder,
    loadFull,
    stop,
    withdraw,
    answer,
    continueAnswer,
    compact,
    reset,
    fork,
  };
}
