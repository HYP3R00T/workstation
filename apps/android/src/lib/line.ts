// The live line to Core: one WebSocket for the whole app, with the open conversation on it. It closes while the app is
// not on screen, and opens again by itself.

import type {
  ConnectAddresses,
  ServerEvent,
  StudioInfo,
  Workspace,
} from "@workstation/protocol";
import { PROTOCOL_VERSION } from "@workstation/protocol/names";
import { AppState } from "react-native";
import { type Chat, changed } from "./chat";
import { settle } from "./outbox";
import { phone } from "./phone";
import { learn, origin, request, server } from "./server";
import { createStore } from "./store";
import { look } from "./way";

/** Core says something every 10 seconds. After this long without a word the line is dead. */
const SILENCE = 25_000;
const NETWORK_SETTLES = 700;

export type Status =
  | "connecting"
  | "live"
  /** Core did not answer; it is tried again and again. */
  | "away"
  /** Core speaks another version: one of the two needs an update. */
  | "other-version";

export const status = createStore<Status>("connecting");
export const workspace = createStore<Workspace | undefined>(undefined);
export const studios = createStore<readonly StudioInfo[] | undefined>(
  undefined,
);
/** The conversation on the line, once Core has told it. */
export const chat = createStore<Chat | undefined>(undefined);

/** What conversations last showed, so that going back to one is instant. */
const shown = new Map<number, Chat>();
let watched: number | undefined;
let close: (() => void) | undefined;
let retry: ReturnType<typeof setTimeout> | undefined;
let tries = 0;

/** Puts a conversation on the line. */
export function watch(id: number): void {
  if (watched === id) return;
  watched = id;
  const before = chat.get();
  if (before !== undefined) shown.set(before.id, before);
  chat.set(shown.get(id));
  if (close !== undefined) open();
}

/** Opens the line anew, also when one is open or a try is due. */
function open(): void {
  stop();
  if (server.get() === undefined) return;
  const socket = new WebSocket(
    `${origin.get().replace(/^http/, "ws")}/api/events?conversation=${watched ?? "none"}`,
  );
  let over = false;
  let told = false;
  let quiet: ReturnType<typeof setTimeout> | undefined;
  const end = () => {
    over = true;
    clearTimeout(quiet);
    socket.close();
  };
  const lost = () => {
    if (over) return;
    end();
    close = undefined;
    void again();
  };
  const listen = () => {
    clearTimeout(quiet);
    quiet = setTimeout(lost, SILENCE);
  };
  listen();
  socket.onmessage = ({ data }) => {
    if (over) return;
    listen();
    if (!told) {
      told = true;
      void askWhere();
    }
    if (!take(JSON.parse(String(data)) as ServerEvent)) lost();
  };
  socket.onclose = lost;
  socket.onerror = lost;
  close = end;
}

function stop(): void {
  clearTimeout(retry);
  close?.();
  close = undefined;
}

async function again(): Promise<void> {
  const wait = Math.min(5000, 250 * 2 ** tries);
  tries += 1;
  if (tries > 1 && status.get() !== "other-version") status.set("away");
  // The computer may be somewhere else now. And a line that is refused does not say why: this does, and signs the phone
  // out when that is it.
  const key = server.get()?.key;
  if ((await look()) !== undefined) await request("GET", "/api/session");
  if (server.get()?.key !== key || close !== undefined) return;
  if (AppState.currentState === "background") return;
  clearTimeout(retry);
  retry = setTimeout(open, wait);
}

/** Asks the computer where else it is, so that the app finds it when the phone changes its network. */
async function askWhere(): Promise<void> {
  const answer = await request<ConnectAddresses>(
    "GET",
    "/api/connect/addresses",
  );
  if (answer.ok && learn(answer.value)) await look();
}

/** Takes in one event. False when the line is of no more use. */
function take(event: ServerEvent): boolean {
  switch (event.type) {
    case "workspace":
      tries = 0;
      workspace.set(event.workspace);
      if (status.get() !== "other-version") status.set("live");
      return true;
    case "studios":
      studios.set(event.list.studios);
      return true;
    case "snapshot":
      if (event.protocol !== PROTOCOL_VERSION) {
        status.set("other-version");
        return true;
      }
      // It was asked for before another conversation was opened.
      if (watched !== undefined && event.conversationId !== watched)
        return true;
  }
  const next = changed(chat.get(), event);
  if (next === "lost") return false;
  chat.set(next);
  if (next !== undefined) settle(next);
  return true;
}

/** Keeps the line open while the phone is signed in and the app is on screen. Returns what ends that. */
export function follow(): () => void {
  tries = 0;
  status.set("connecting");
  open();
  void look();
  const watching = AppState.addEventListener("change", (state) => {
    if (state === "active" && close === undefined) {
      tries = 0;
      open();
      void look();
    } else if (state === "background") stop();
  });
  const moving = origin.listen(() => {
    tries = 0;
    if (server.get() !== undefined && AppState.currentState !== "background")
      open();
  });
  // A change comes as several in a row: one network goes, another comes, and a VPN follows.
  let settling: ReturnType<typeof setTimeout> | undefined;
  const changing = phone.onNetwork(() => {
    clearTimeout(settling);
    settling = setTimeout(() => {
      if (AppState.currentState !== "background") void look();
    }, NETWORK_SETTLES);
  });
  return () => {
    watching.remove();
    moving();
    changing();
    clearTimeout(settling);
    stop();
    watched = undefined;
    shown.clear();
    chat.set(undefined);
    workspace.set(undefined);
    studios.set(undefined);
  };
}
