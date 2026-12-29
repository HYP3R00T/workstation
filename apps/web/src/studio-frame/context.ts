// What a studio's screens are given: `ctx`, each part of it a question to the app around the frame.
import type { StudioActionResult, StudioInfo } from "@workstation/protocol";
import type {
  ActionButtonProps,
  StudioWebContext,
} from "@workstation/studio-api";
import {
  createElement,
  lazy,
  Suspense,
  useEffect,
  useState,
  useSyncExternalStore,
} from "react";
import type { Asks, FromFrame } from "@/features/apps/studios/frame-words.ts";

const NONE: [] = [];

/** Loaded once a studio draws one: it brings the app's components with it. */
const ActionButton = lazy(async () => ({
  default: (await import("@/features/apps/studios/ActionButton.tsx"))
    .ActionButton,
}));

export type App = {
  say: (message: FromFrame) => void;
  ask: <Name extends keyof Asks, T = unknown>(
    what: Name,
    args: Asks[Name],
  ) => Promise<T>;
  /** Counts `work` among what the screen still waits for. */
  during: <T>(work: Promise<T>) => Promise<T>;
  /** Resolves when it waits for nothing any more, after `most` ms at the latest. */
  settled: (most: number) => Promise<void>;
  events: Set<(type: string, data: unknown) => void>;
  /** The studio as it is now. */
  studio: () => StudioInfo | undefined;
  /** Hears that the studio changed; returns what stops it. */
  onStudio: (listener: () => void) => () => void;
};

function listen(
  app: App,
  listener: (type: string, data: unknown) => void,
): () => void {
  app.events.add(listener);
  return () => app.events.delete(listener);
}

/** What a route answers, read again when the studio's data changes. */
/** The last answers of the routes a screen reads, so that one it goes back to is there at once and is then read anew. */
const last = new Map<string, unknown>();
const MOST_LAST = 50;

function useRoute<T>(app: App, path: string) {
  const [answer, setAnswer] = useState<{
    path?: string;
    data: T | undefined;
    error?: string;
  }>({ data: undefined });
  useEffect(() => {
    let live = true;
    const read = () =>
      void app.ask<"api", T>("api", { method: "GET", path }).then(
        (data) => {
          last.delete(path);
          last.set(path, data);
          for (const old of last.keys()) {
            if (last.size <= MOST_LAST) break;
            last.delete(old);
          }
          if (live) setAnswer({ path, data });
        },
        (error: Error) =>
          live &&
          setAnswer((before) => ({
            path,
            data:
              before.path === path
                ? before.data
                : (last.get(path) as T | undefined),
            error: error.message,
          })),
      );
    read();
    const stop = listen(app, (type) => type === "data" && read());
    return () => {
      live = false;
      stop();
    };
  }, [app, path]);
  // Never the answer of another path.
  return answer.path === path
    ? answer
    : { data: last.get(path) as T | undefined };
}

export function contextOf(
  app: App,
  studio: StudioInfo,
  media: string,
  adds: Pick<StudioWebContext, "screens" | "cards" | "widgets">,
): StudioWebContext {
  const call = <T>(method: string, path: string, body?: object): Promise<T> =>
    app.ask("api", { method, path, ...body });
  const act = (name: string, args?: Record<string, unknown>) =>
    app.ask<"run", StudioActionResult>("run", { name, ...(args && { args }) });
  return {
    id: studio.id,
    projectId: studio.projectId,
    ...adds,
    workstation: { get: (path) => app.ask("workstation", { path }) },
    api: {
      get: (path) => call("GET", path),
      post: (path, body) => call("POST", path, { body: body ?? {} }),
      put: (path, body) => call("PUT", path, { body: body ?? {} }),
      delete: (path) => call("DELETE", path),
      use: (path) => useRoute(app, path),
    },
    events: { on: (listener) => listen(app, listener) },
    actions: {
      run: async (name, args) => (await act(name, args)).text,
      data: async <T>(name: string, args?: Record<string, unknown>) =>
        (await act(name, args)).data as T,
      Button: (props: ActionButtonProps) =>
        createElement(
          Suspense,
          { fallback: null },
          createElement(ActionButton, {
            ...props,
            studio: app.studio() ?? studio,
            press: (name, args) =>
              app.ask("press", { name, ...(args && { args }) }),
          }),
        ),
    },
    jobs: {
      use: () =>
        useSyncExternalStore(app.onStudio, () => app.studio()?.jobs ?? NONE),
      stop: (job) => app.ask("stopJob", { job }),
    },
    open: (screen, params) =>
      app.say({ say: "open", screen, ...(params && { params }) }),
    select: (selection) =>
      app.say({ say: "select", ...(selection && { selection }) }),
    openConversation: (id, options) =>
      app.say({
        say: "conversation",
        id,
        ...(options?.draft !== undefined && { draft: options.draft }),
      }),
    file: (path) => app.ask("file", { path }),
    mediaUrl: (path) => `${media}${encodeURIComponent(path)}`,
  };
}
