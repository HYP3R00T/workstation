// The client side of Core's protocol: one live line for the chosen conversation's live events and the workspace,
// HTTP for pages and sends. Choosing another conversation opens a new stream. With no conversation chosen (a new one
// not yet started) the stream carries only the workspace, providers and preferences.
//
// Core replays nothing: every (re)connect starts with a snapshot, which replaces what is live and merges into the items
// the page already has. A message is kept in local storage until Core has admitted it, and is sent again after a
// reconnect with the same client ID, which Core never runs twice.

import type {
  AskAnswer,
  Attachments,
  Item,
  Page,
  SendMode,
  SendResult,
  ServerEvent,
  Session,
} from "@workstation/protocol";
import { useCallback, useEffect, useMemo, useReducer, useRef } from "react";
import {
  artifactShown,
  showArtifacts,
} from "@/features/apps/artifacts/artifacts.ts";
import { showStudios, studioSaid } from "@/features/apps/studios/runtime.ts";
import {
  showWidgetData,
  showWidgets,
} from "@/features/apps/widgets/surfaces.ts";
import { call, compactConversation, create, read, request } from "@/lib/api.ts";
import { forgetAnswers } from "@/lib/kept-answers.ts";
import { openLine } from "@/lib/live.ts";
import { holdKey } from "@/lib/page-key.ts";
import {
  forgetThreads,
  threadAhead,
} from "@/state/conversations/threads-ahead.ts";
import type { Status } from "@/state/core/connection.ts";
import { plansChanged } from "@/state/core/machine.ts";
import { lookForNewer } from "@/state/core/newer-page.ts";
import { showSignIns } from "@/state/core/sign-ins.ts";
import {
  conversationPlace,
  giveBackMessage,
} from "@/state/drafts/message-drafts.ts";
import { prefillComposer, unsent } from "@/state/drafts/prefill.ts";
import { useUnderWay } from "@/state/drafts/typed.ts";
import { showPrograms } from "@/state/settings/programs.ts";
import { showTasks } from "@/state/workspace/tasks.ts";
import {
  EMPTY_LIVE,
  loadOutbox,
  OUTBOX_KEY,
  type Outgoing,
  reducer,
  type Shown,
  saveOutbox,
  settleOutbox,
} from "./conversation-state.ts";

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
  // Its files may be too large for the browser to keep.
  useUnderWay(
    state.outbox.some(
      (message) =>
        message.state === "sending" && message.attachments !== undefined,
    ),
  );

  /** Sends a message; resolves to why Core refused it, or undefined. */
  const post = useCallback(async (message: Outgoing) => {
    const answer = await request<SendResult>(
      "POST",
      `/api/conversations/${message.conversationId}/messages`,
      {
        clientId: message.clientId,
        text: message.text,
        ...(message.mode === undefined ? {} : { mode: message.mode }),
        ...message.attachments,
      },
    );
    if (!answer.ok && (answer.status === 0 || answer.status >= 500))
      return undefined; // Sent again after the next reconnect.
    if (!answer.ok) {
      // The conversation is gone, or Core refused the message: sending again would not help.
      dispatch({
        type: "outbox",
        outbox: stateRef.current.outbox.filter(
          (queued) => queued.clientId !== message.clientId,
        ),
      });
      // They get their words back: in its box, or where that is gone in the next one.
      if (answer.status === 404) prefillComposer(message.text);
      else
        giveBackMessage(
          conversationPlace(message.conversationId),
          message.text,
          message.attachments,
        );
      return answer.problem;
    }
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
    return undefined;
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
      let close = () => {};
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
        const answer = await request<Session>("GET", "/api/session");
        // Core is there, perhaps in another version.
        if (app && (answer.ok || answer.status === 401)) void lookForNewer();
        const held = answer.ok && (await holdKey(answer.value));
        if (stopped) return;
        if (held) return connect();
        if (answer.ok || answer.status === 401) {
          forgetAnswers();
          forgetThreads();
          return app && dispatch({ type: "status", status: "signed-out" });
        }
        retry();
      };

      const connect = () => {
        if (app) dispatch({ type: "status", status: "connecting" });
        // Core pings every 10 seconds. A line silent for longer is dead even if the browser has not noticed.
        const lost = () => {
          clearTimeout(watchdog);
          close();
          if (app) dispatch({ type: "status", status: "offline" });
          retry();
        };
        const alive = () => {
          clearTimeout(watchdog);
          watchdog = setTimeout(lost, 25_000);
        };
        const ofApp = (event: ServerEvent) => {
          switch (event.type) {
            case "preferences":
              return dispatch({
                type: "preferences",
                preferences: event.preferences,
              });
            case "workspace":
              dispatch({ type: "workspace", workspace: event.workspace });
              // Without a conversation, the workspace is all there is to wait for.
              if (requested === undefined || !conversation) {
                attempt = 0;
                dispatch({ type: "status", status: "live" });
              }
              return;
            case "providers":
              showPrograms(event.state);
              return dispatch({ type: "providers", state: event.state });
            case "plans":
              return plansChanged();
            case "studios":
              return void showStudios(event.list);
            case "studio":
              return studioSaid(event.id, event.event);
            case "widgets":
              return showWidgets(event.state);
            case "widget":
              return showWidgetData(event.id, event.data);
            case "tasks":
              return showTasks(event.state);
            case "artifacts":
              return showArtifacts(event.list);
            case "artifact-shown":
              return artifactShown(event);
            case "sign-ins":
              return showSignIns(event.waiting, event.asks);
          }
        };
        const ofConversation = (event: ServerEvent) => {
          switch (event.type) {
            case "snapshot":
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
              return;
            case "items":
              return dispatch({ type: "items", items: event.items });
            case "finished":
              return dispatch({ type: "finished", items: event.items });
            case "live":
              return dispatch({ type: "live", live: event.live });
            case "text": {
              const { generation, offset, text } = event.text;
              const current = stateRef.current.text;
              if (offset === 0)
                return dispatch({ type: "text", text: { generation, text } });
              if (
                current?.generation === generation &&
                current.text.length === offset
              )
                return dispatch({
                  type: "text",
                  text: { generation, text: current.text + text },
                });
              // Out of step: reconnect for a fresh snapshot.
              clearTimeout(watchdog);
              close();
              return retry();
            }
          }
        };
        alive();
        close = openLine<ServerEvent>(url, {
          event: (event) => {
            alive();
            if (app) ofApp(event);
            if (conversation) ofConversation(event);
          },
          lost,
        });
      };

      first?.();
      // The app takes the page's key before anything can change.
      if (app) void probe();
      else connect();
      return () => {
        stopped = true;
        close();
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
      first: () =>
        dispatch({
          type: "switch",
          requested,
          keepStatus: false,
          ahead: threadAhead(requested),
        }),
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
    dispatch({
      type: "switch",
      requested,
      keepStatus: true,
      ahead: threadAhead(requested),
    });
    if (requested === undefined) return;
    return openStream({
      url: `/api/events?conversation=${requested}`,
      app: false,
      conversation: true,
      requested,
    });
  }, [split, requested, openStream]);

  const send = useCallback(
    async (text: string, mode?: SendMode, attachments?: Attachments) => {
      const conversationId = stateRef.current.conversationId;
      if (conversationId === undefined) return undefined;
      const message: Outgoing = {
        conversationId,
        clientId: crypto.randomUUID(),
        text,
        state: "sending",
        ...(mode === undefined ? {} : { mode }),
        ...(attachments === undefined ? {} : { attachments }),
      };
      dispatch({
        type: "outbox",
        outbox: [...stateRef.current.outbox, message],
      });
      return post(message);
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
      attachments?: Attachments,
    ): Promise<{ id: number } | { error: string }> => {
      const clientId = crypto.randomUUID();
      const made = await create("/api/conversations", {
        ...(sectionId === undefined ? {} : { sectionId }),
        message: {
          clientId,
          text,
          ...attachments,
        },
      });
      if ("error" in made) return made;
      // Shown as sent until the new conversation's snapshot has it.
      dispatch({
        type: "outbox",
        outbox: [
          ...stateRef.current.outbox,
          { conversationId: made.id, clientId, text, state: "sent" },
        ],
      });
      return made;
    },
    [],
  );

  const loadOlder = useCallback(async (limit = 30) => {
    const { before, loadingOlder, conversationId } = stateRef.current;
    if (before === undefined || loadingOlder || conversationId === undefined)
      return;
    dispatch({ type: "loadingOlder", loading: true });
    const page = await read<Page>(
      `/api/conversations/${conversationId}/messages?before=${before}&limit=${limit}`,
    );
    if (
      page === undefined ||
      stateRef.current.conversationId !== conversationId
    )
      return dispatch({ type: "loadingOlder", loading: false });
    dispatch({ type: "older", page });
  }, []);

  const loadFull = useCallback(async (id: number) => {
    const conversationId = stateRef.current.conversationId;
    if (conversationId === undefined) return;
    const item = await read<Item>(
      `/api/conversations/${conversationId}/messages/${id}`,
    );
    if (
      item !== undefined &&
      stateRef.current.conversationId === conversationId
    )
      dispatch({ type: "replace", item });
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
      conversationId !== undefined
    )
      giveBackMessage(conversationPlace(conversationId), back.join("\n\n"));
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
    (instructions?: string) =>
      compactConversation(stateRef.current.conversationId, instructions),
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
      return create(actionPath(stateRef, "fork"), {
        ...(at === "side" ? { side: true } : { at }),
        ...(text === undefined
          ? {}
          : { message: { clientId: crypto.randomUUID(), text } }),
      });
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
    /** The conversation asked for, also while it loads. */
    requested,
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
