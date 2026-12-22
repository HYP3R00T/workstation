// The studios in the app: the list from Core, the screens and chat cards each switched-on studio registers, and its
// events. A studio's screens are one script Core builds (studios/host.ts in Core); it takes React, the shared UI and
// the icons from the app through `window.__workstationShared` rather than bundling its own. A rebuild is announced on
// the app's stream, and the screens are loaded again. The design note is docs/designs/studios.md.

import type {
  StudioInfo,
  StudioList,
  StudioStreamEvent,
} from "@workstation/protocol";
import type {
  Component,
  StudioScreenProps,
  StudioWebContext,
  StudioWidgetProps,
  ToolCardProps,
} from "@workstation/studio-api";
import {
  createElement,
  useEffect,
  useState,
  useSyncExternalStore,
} from "react";
import { read, request } from "@/lib/api.ts";
import { ActionButton, runAction } from "./actions.tsx";
import { select } from "./selection.ts";

type StudioScreen = {
  id: string;
  title: string;
  component: Component<StudioScreenProps>;
};

type LoadedStudio = {
  info: StudioInfo;
  screens: StudioScreen[];
  /** By the tool's full name, as the model calls it. */
  cards: ReadonlyMap<string, Component<ToolCardProps>>;
  /** By the widget's full id, `studio/widget`. */
  widgets: ReadonlyMap<string, Component<StudioWidgetProps>>;
  /** The build these screens came from; screens remount when it changes. */
  version: number | undefined;
  /** Why its screens could not be loaded here. */
  error?: string;
};

/** A studio screen open in the main area. */
export type StudioView = {
  studio: string;
  screen: string;
  params: Record<string, string>;
};

type StudiosState = {
  list: StudioList | undefined;
  loaded: Readonly<Record<string, LoadedStudio>>;
  view: StudioView | undefined;
};

let state: StudiosState = { list: undefined, loaded: {}, view: undefined };
const listeners = new Set<() => void>();
const eventListeners = new Map<
  string,
  Set<(type: string, data: unknown) => void>
>();
let navigate: ((view: StudioView) => void) | undefined;

function set(next: Partial<StudiosState>) {
  state = { ...state, ...next };
  for (const listener of listeners) listener();
}

export function useStudios(): StudiosState {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => state,
  );
}

/** The studios that are a place to go: the others bring only widgets, skills and the like. */
export const studiosWithScreens = (
  list: StudioList | undefined,
): StudioInfo[] =>
  (list?.studios ?? []).filter((studio) => studio.parts.includes("screens"));

/** How a studio's `open` reaches the shell: the app sets it once. */
export function setStudioNavigator(
  go: (view: StudioView) => void,
  conversation: (id: number) => void,
): void {
  navigate = go;
  openConversation = conversation;
}

/** What an agent shows: the app opens it when the person is where they would expect it. */
let shown: ((view: StudioView, conversationId: number) => void) | undefined;

export function onStudioShown(listener: NonNullable<typeof shown>): void {
  shown = listener;
}

/** Puts a view on the screen without going anywhere. */
export const setStudioView = (view: StudioView) => set({ view });

let openConversation: ((id: number) => void) | undefined;

export function openStudio(view: StudioView): void {
  set({ view });
  navigate?.(view);
}

/** Leaves the studio on screen, back to the studios' gallery. */
export function closeStudio(): void {
  set({ view: undefined });
}

/** The prefix Core puts before a studio's tool names (`video_cut`). */
function toolPrefix(id: string): string {
  return `${id.replace(/-/g, "_")}_`;
}

/** The studio card for a tool, if a studio drew one for it. */
export function studioCard(
  name: string,
  loaded: StudiosState["loaded"] = state.loaded,
): { studio: string; component: Component<ToolCardProps> } | undefined {
  for (const [id, studio] of Object.entries(loaded)) {
    const component = studio.cards.get(name);
    if (component !== undefined) return { studio: id, component };
  }
  return undefined;
}

type Shared = Record<string, unknown>;
let shared: Promise<void> | undefined;

/** Puts React, the shared UI and the icons where a studio's script looks for them, once. */
function ensureShared(): Promise<void> {
  shared ??= (async () => {
    const [react, jsx, dom, client, ui, icons] = await Promise.all([
      import("react"),
      import("react/jsx-runtime"),
      import("react-dom"),
      import("react-dom/client"),
      import("@workstation/ui"),
      import("lucide-react"),
    ]);
    (window as unknown as { __workstationShared: Shared }).__workstationShared =
      {
        react,
        "react/jsx-runtime": jsx,
        "react-dom": dom,
        "react-dom/client": client,
        "@workstation/ui": ui,
        "lucide-react": icons,
      };
  })();
  return shared;
}

async function call<T>(
  id: string,
  method: string,
  path: string,
  body?: unknown,
): Promise<T> {
  const answer = await request<T>(
    method,
    `/api/studios/${id}/api${path.startsWith("/") ? path : `/${path}`}`,
    body,
  );
  if (!answer.ok) throw new Error(answer.problem);
  return answer.value;
}

/** What a studio's route answers, read again when the studio's data changes. */
function useRoute<T>(id: string, path: string) {
  const [answer, setAnswer] = useState<{
    path?: string;
    data: T | undefined;
    error?: string;
  }>({ data: undefined });
  useEffect(() => {
    let live = true;
    const read = () =>
      void call<T>(id, "GET", path).then(
        (data) => live && setAnswer({ path, data }),
        (error: Error) =>
          live &&
          setAnswer((last) => ({
            path,
            data: last.data,
            error: error.message,
          })),
      );
    read();
    const stop = listen(id, (type) => type === "data" && read());
    return () => {
      live = false;
      stop();
    };
  }, [id, path]);
  // Never the answer of another path.
  return answer.path === path ? answer : { data: undefined };
}

/** Hears a studio's events; returns what stops it. */
function listen(
  id: string,
  listener: (type: string, data: unknown) => void,
): () => void {
  const own = eventListeners.get(id) ?? new Set();
  eventListeners.set(id, own);
  own.add(listener);
  return () => own.delete(listener);
}

/** Puts the stylesheet of a studio's build in the page, in place of its last one. */
function applyStyles(id: string, version: number): void {
  const marker = `studio-styles-${id}`;
  const link = document.createElement("link");
  link.rel = "stylesheet";
  link.href = `/api/studios/${id}/web.css?v=${version}`;
  link.dataset.studio = marker;
  const old = document.querySelectorAll(`link[data-studio="${marker}"]`);
  // The old one goes once the new one is in, so the screen never shows unstyled.
  link.onload = () => {
    for (const item of old) item.remove();
  };
  document.head.append(link);
}

function dropStyles(id: string): void {
  for (const item of document.querySelectorAll(
    `link[data-studio="studio-styles-${id}"]`,
  ))
    item.remove();
}

/** Runs a studio's script and its `activate`, collecting what it registers. */
async function loadScreens(info: StudioInfo): Promise<LoadedStudio> {
  const base: LoadedStudio = {
    info,
    screens: [],
    cards: new Map(),
    widgets: new Map(),
    version: info.webVersion,
  };
  if (!info.hasWeb || info.webVersion === undefined) return base;
  const name = `__workstationStudio_${info.id.replace(/-/g, "_")}`;
  const holder = window as unknown as Record<string, unknown>;
  // The script declares a global `var`, which cannot be deleted: it is emptied instead.
  holder[name] = undefined;
  try {
    await ensureShared();
    await new Promise<void>((resolve, reject) => {
      const script = document.createElement("script");
      script.src = `/api/studios/${info.id}/web.js?v=${info.webVersion}`;
      script.async = true;
      script.onload = () => {
        script.remove();
        resolve();
      };
      script.onerror = () => {
        script.remove();
        reject(new Error("Its screens could not be fetched."));
      };
      document.head.append(script);
    });
    applyStyles(info.id, info.webVersion);
    const module = holder[name] as { default?: unknown } | undefined;
    if (typeof module?.default !== "function")
      throw new Error("Its screens have no default export activate(ctx).");
    const screens: StudioScreen[] = [];
    const cards = new Map<string, Component<ToolCardProps>>();
    const widgets = new Map<string, Component<StudioWidgetProps>>();
    const prefix = toolPrefix(info.id);
    const ctx: StudioWebContext = {
      id: info.id,
      projectId: info.projectId,
      screens: { add: (screen) => void screens.push(screen) },
      cards: {
        tool: (tool, component) =>
          void cards.set(`${prefix}${tool}`, component),
      },
      widgets: {
        add: (id, component) => void widgets.set(`${info.id}/${id}`, component),
      },
      workstation: {
        get: async <T>(path: string) => {
          const answer = await request<T>("GET", path);
          if (!answer.ok) throw new Error(answer.problem);
          return answer.value;
        },
      },
      api: {
        get: (path) => call(info.id, "GET", path),
        post: (path, body) => call(info.id, "POST", path, body ?? {}),
        put: (path, body) => call(info.id, "PUT", path, body ?? {}),
        delete: (path) => call(info.id, "DELETE", path),
        use: (path) => useRoute(info.id, path),
      },
      events: {
        on: (listener) => listen(info.id, listener),
      },
      actions: {
        run: async (name, args) => (await runAction(info.id, name, args)).text,
        Button: (props) =>
          createElement(ActionButton, {
            ...props,
            studio:
              state.list?.studios.find((item) => item.id === info.id) ?? info,
          }),
      },
      open: (screen, params) =>
        openStudio({ studio: info.id, screen, params: params ?? {} }),
      select: (selection) => {
        const { view } = state;
        if (view?.studio !== info.id) return;
        select(
          selection === undefined
            ? undefined
            : {
                studio: info.id,
                screen: view.screen || (screens[0]?.id ?? ""),
                label: selection.label.slice(0, 200) || info.name,
                ...(selection.detail === undefined
                  ? {}
                  : { detail: selection.detail.slice(0, 20_000) }),
              },
        );
      },
      openConversation: (id) => openConversation?.(id),
      mediaUrl: (path) =>
        `/api/files/media?${new URLSearchParams({ project: info.projectId ?? "", path })}`,
    };
    await (module.default as (ctx: StudioWebContext) => unknown)(ctx);
    return { ...base, screens, cards, widgets };
  } catch (error) {
    return {
      ...base,
      error: error instanceof Error ? error.message : String(error),
    };
  } finally {
    holder[name] = undefined;
  }
}

/** What Core says of one studio: a new build loads its screens again; its events go to its screens. */
export function studioSaid(id: string, event: StudioStreamEvent): void {
  if (event.kind === "info") return void apply(event.studio);
  if (event.kind === "show") {
    const { screen, params, conversationId } = event;
    shown?.({ studio: id, screen, params }, conversationId);
    return;
  }
  for (const listener of eventListeners.get(id) ?? []) {
    try {
      listener(event.type, event.data);
    } catch {}
  }
}

function unfollow(id: string): void {
  dropStyles(id);
  eventListeners.delete(id);
}

/** Brings one studio up to date: loads its screens when its build changed, drops them when it is off. */
async function apply(info: StudioInfo): Promise<void> {
  const list = state.list;
  if (list !== undefined)
    set({
      list: {
        ...list,
        studios: list.studios.map((item) =>
          item.id === info.id ? info : item,
        ),
      },
    });
  if (!info.enabled) {
    unfollow(info.id);
    const { [info.id]: _gone, ...rest } = state.loaded;
    set({
      loaded: rest,
      ...(state.view?.studio === info.id ? { view: undefined } : {}),
    });
    return;
  }
  const current = state.loaded[info.id];
  if (current !== undefined && current.version === info.webVersion) {
    set({ loaded: { ...state.loaded, [info.id]: { ...current, info } } });
    return;
  }
  const loaded = await loadScreens(info);
  set({ loaded: { ...state.loaded, [info.id]: loaded } });
}

/** Reads the list from Core and loads every switched-on studio's screens. */
export async function refreshStudios(): Promise<void> {
  const list = await read<StudioList>("/api/studios");
  if (list !== undefined) await showStudios(list);
}

/** Takes the list of studios from Core: loads the screens of those switched on, and drops those of the rest. */
export async function showStudios(list: StudioList): Promise<void> {
  set({ list });
  for (const id of Object.keys(state.loaded))
    if (!list.studios.some((item) => item.id === id && item.enabled))
      await apply({
        ...(state.loaded[id] as LoadedStudio).info,
        enabled: false,
      });
  await Promise.all(
    list.studios.filter((item) => item.enabled).map((item) => apply(item)),
  );
}
