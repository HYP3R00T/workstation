// The studios in the app: the list from Core, the screens and chat cards each switched-on studio registers, and its
// events. A studio's screens are one script Core builds (apps/studios/host.ts in Core), and each screen, widget and card
// runs in a frame of its own (StudioFrame.tsx), away from the app. Here a hidden one runs first, once for every build,
// and tells what the studio has. The design note is docs/develop/studios.md.

import type {
  StudioInfo,
  StudioJobInfo,
  StudioList,
  StudioStreamEvent,
  StudioWeb,
} from "@workstation/protocol";
import { useSyncExternalStore } from "react";
import { call, read, request } from "@/lib/api.ts";
import { connect, lookNow } from "./frame.ts";
import type { Added } from "./frame-words.ts";
import { newFrame } from "./spare-frame.ts";

export type LoadedStudio = {
  info: StudioInfo;
  /** The tools it draws cards for and the widgets it draws are named as the studio names them. */
  added: Added;
  /** What its frames run. */
  web?: StudioWeb;
  /** The build these screens came from; screens remount when it changes. */
  version: number | undefined;
  /** Another for every time they were loaded: a frame runs what it was opened with, so other screens need another. */
  run: number;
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

/** Whether it has a process now, rests until something needs it, failed to run, or is switched off. */
export type StudioState = "awake" | "asleep" | "stopped" | "off";
export const studioState = (studio: StudioInfo): StudioState => {
  if (!studio.enabled) return "off";
  // One that is screens only has no process at all.
  if (!studio.running) return studio.error === undefined ? "asleep" : "stopped";
  return studio.resting === true ? "asleep" : "awake";
};

/** The studios with a job that waits or runs, and those jobs. */
export function useStudioJobs(): {
  id: string;
  name: string;
  jobs: StudioJobInfo[];
}[] {
  return (useStudios().list?.studios ?? []).flatMap(({ id, name, jobs }) => {
    const live = (jobs ?? []).filter((job) => job.endedAt === undefined);
    return live.length === 0 ? [] : [{ id, name, jobs: live }];
  });
}

/** Whether a studio that is on has screens still to come: Core builds them, or this page is loading them. */
export const screensToCome = (
  info: StudioInfo | undefined,
  loaded: LoadedStudio | undefined,
): boolean =>
  info?.enabled === true &&
  info.hasWeb &&
  info.error === undefined &&
  loaded?.version === undefined;

/** How a studio's `open` reaches the shell: the app sets it once. */
export function setStudioNavigator(
  go: (view: StudioView) => void,
  conversation: NonNullable<typeof openConversation>,
): void {
  navigate = go;
  openConversation = conversation;
}

/** What an agent shows: the app opens it when the person is where they would expect it. */
let shown: ((view: StudioView, conversationId: number) => void) | undefined;

export function onStudioShown(listener: NonNullable<typeof shown>): void {
  shown = listener;
}

/** Where the person was in each studio, which is where it opens again. */
const views = new Map<string, StudioView>();

/** Puts a view on the screen without going anywhere. */
export function setStudioView(view: StudioView): void {
  views.set(view.studio, view);
  set({ view });
}

/** The studio on screen is this one now, or none is. */
export function studioInView(studio: string | undefined): void {
  if (studio === state.view?.studio) return;
  set({ view: studio === undefined ? undefined : viewOf(studio) });
}

/** The view a studio opens with: where the person was in it, or its first screen. */
export const viewOf = (studio: string): StudioView =>
  views.get(studio) ?? { studio, screen: "", params: {} };

let openConversation:
  | ((studio: string, id: number, draft?: string) => void)
  | undefined;

export function openStudio(view: StudioView): void {
  setStudioView(view);
  navigate?.(view);
}

/** The prefix Core puts before a studio's tool names (`video_cut`). */
function toolPrefix(id: string): string {
  return `${id.replace(/-/g, "_")}_`;
}

/** The studio that draws a card for a tool, and the tool's name there. */
export function studioCard(
  name: string,
  loaded: StudiosState["loaded"] = state.loaded,
): { studio: LoadedStudio; tool: string } | undefined {
  for (const studio of Object.values(loaded)) {
    const tool = studio.added.cards.find(
      (item) => `${toolPrefix(studio.info.id)}${item}` === name,
    );
    if (tool !== undefined) return { studio, tool };
  }
  return undefined;
}

/** Opens a conversation beside a studio, with `draft` in its message box. */
export const openStudioConversation = (
  studio: string,
  id: number,
  draft?: string,
) => openConversation?.(studio, id, draft);

/** Hears a studio's events; returns what stops it. */
export function listen(
  id: string,
  listener: (type: string, data: unknown) => void,
): () => void {
  const own = eventListeners.get(id) ?? new Set();
  eventListeners.set(id, own);
  own.add(listener);
  return () => own.delete(listener);
}

const NOTHING: Added = { screens: [], cards: [], widgets: [] };
/** How long a studio gets to say what it has. */
const TELL_MS = 20_000;

/** Runs a studio's script in a frame nobody sees, for what it adds to the app. */
function whatItAdds(studio: StudioInfo, web: StudioWeb): Promise<Added> {
  const frame = newFrame();
  frame.hidden = true;
  let ended = () => {};
  return new Promise<Added>((resolve, reject) => {
    const { end } = connect(
      frame,
      () => ({ studio, web, look: lookNow("", "") }),
      (said) => {
        if (said.say === "added") resolve(said);
        if (said.say === "failed") reject(new Error(said.problem));
      },
    );
    const late = setTimeout(
      () => reject(new Error("Its screens took too long to start.")),
      TELL_MS,
    );
    document.body.append(frame);
    ended = () => {
      clearTimeout(late);
      end();
      frame.remove();
    };
  }).finally(() => ended());
}

let runs = 0;

async function loadScreens(info: StudioInfo): Promise<LoadedStudio> {
  const base: LoadedStudio = {
    info,
    added: NOTHING,
    version: info.webVersion,
    run: ++runs,
  };
  if (!info.hasWeb || info.webVersion === undefined) return base;
  const answer = await request<StudioWeb>("GET", `/api/studios/${info.id}/web`);
  if (!answer.ok) return { ...base, error: answer.problem };
  const web = answer.value;
  try {
    return { ...base, web, added: await whatItAdds(info, web) };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    void request("POST", "/api/client-errors", {
      where: `studio ${info.id}`,
      message,
    });
    return { ...base, error: message };
  }
}

/**
 * The builds being loaded now. A page that opens hears of the studios several times at once, from the list and from
 * Core's events; each build is loaded and run one time all the same.
 */
const loading = new Map<
  string,
  { version: number | undefined; done: Promise<LoadedStudio> }
>();

/** Loads a studio's screens again, after they could not be. */
export async function retryStudio(id: string): Promise<void> {
  const info = state.loaded[id]?.info;
  if (info === undefined) return;
  const { [id]: _failed, ...rest } = state.loaded;
  set({ loaded: rest });
  await apply(info);
}

/**
 * Starts a studio afresh from its files: its process, and its screens in a new build. Answers why it could not. What
 * worked before stays on screen then.
 */
export async function reloadStudio(id: string): Promise<string | undefined> {
  const answer = await request<StudioInfo>("POST", `/api/studios/${id}/reload`);
  if (!answer.ok) return answer.problem;
  await apply(answer.value);
  return answer.value.error ?? state.loaded[id]?.error;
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
    eventListeners.delete(info.id);
    loading.delete(info.id);
    const { [info.id]: _gone, ...rest } = state.loaded;
    set({ loaded: rest });
    return;
  }
  const current = state.loaded[info.id];
  if (current !== undefined && current.version === info.webVersion) {
    set({ loaded: { ...state.loaded, [info.id]: { ...current, info } } });
    return;
  }
  let load = loading.get(info.id);
  if (load === undefined || load.version !== info.webVersion) {
    load = { version: info.webVersion, done: loadScreens(info) };
    loading.set(info.id, load);
  }
  const loaded = await load.done;
  // Taken already, or a newer build came or it was switched off meanwhile.
  if (loading.get(info.id) !== load) return;
  loading.delete(info.id);
  const now = state.list?.studios.find((item) => item.id === info.id) ?? info;
  set({ loaded: { ...state.loaded, [info.id]: { ...loaded, info: now } } });
}

/** Whether its switch must first show what it asks for: that is in Preferences, beside its switch there. */
export const waitsForYes = (studio: StudioInfo): boolean =>
  studio.asks?.agreed === false || studio.move !== undefined;

/** Switches one on or off; answers what went wrong. Off ends its process after it tidied up, and stops its jobs. */
export async function switchStudio(
  id: string,
  enabled: boolean,
): Promise<string | undefined> {
  const problem = await call("PUT", `/api/studios/${id}`, { enabled });
  await refreshStudios();
  return problem;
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
