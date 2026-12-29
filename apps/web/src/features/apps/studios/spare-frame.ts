// The page of a studio's frame, opened before a studio needs it: most of the wait for a studio is this page and the
// components it brings, which are the same for each. It belongs to no studio and asks nothing of Core. One is there
// while the person is near the studios, and it goes when they stay away.
import { FRAME } from "./frame.ts";

/** How long an unused one stays: it takes the memory of a small page. */
const STAY_MS = 60_000;
/** The name of a screen's frame: a spare one is for a screen. */
const SCREEN = "studio-screen";

/** Whether this browser can move a frame without loading it again. Without that, frames open and end as pages do. */
export const canMove = (): boolean => "moveBefore" in Element.prototype;

/** Moves an element that is in the page, with a frame in it as it is. */
export function move(element: Element, to: Element): void {
  (
    to as Element & { moveBefore: (node: Node, before: null) => void }
  ).moveBefore(element, null);
}

/** Where frames are while nobody sees them. */
let park: HTMLElement | undefined;
export function parking(): HTMLElement {
  if (park === undefined) {
    park = document.createElement("div");
    park.hidden = true;
    park.inert = true;
    document.body.append(park);
  }
  return park;
}

/** `name` has to be there before the frame is in the page: Core's `studio_screen` tool finds the screen's page by it. */
export function newFrame(name = ""): HTMLIFrameElement {
  const frame = document.createElement("iframe");
  if (name !== "") frame.name = name;
  frame.setAttribute("sandbox", FRAME.sandbox);
  frame.allow = FRAME.allow;
  frame.referrerPolicy = "no-referrer";
  frame.src = FRAME.src;
  return frame;
}

let spare: { frame: HTMLIFrameElement; ready: boolean } | undefined;
let leaving: ReturnType<typeof setTimeout> | undefined;

function onMessage({ source, data }: MessageEvent): void {
  if (
    spare === undefined ||
    source !== spare.frame.contentWindow ||
    data !== "studio-frame"
  )
    return;
  spare.ready = true;
  // The components and icons most studios use.
  spare.frame.contentWindow?.postMessage("warm", "*");
}

/** Sees to it that one is there soon; called again while the person is near, it stays. */
export function prepareFrame(): void {
  if (!canMove()) return;
  clearTimeout(leaving);
  leaving = setTimeout(() => {
    spare?.frame.remove();
    spare = undefined;
  }, STAY_MS);
  if (spare !== undefined) return;
  window.addEventListener("message", onMessage);
  spare = { frame: newFrame(SCREEN), ready: false };
  parking().append(spare.frame);
}

/** A frame in `place`: for a screen the spare one when its page is open, or a new one. */
export function takeFrame(
  place: Element,
  kind: string,
): {
  frame: HTMLIFrameElement;
  ready: boolean;
} {
  const name = `studio-${kind}`;
  if (name !== SCREEN || spare?.ready !== true || !place.isConnected) {
    const frame = newFrame(name);
    place.append(frame);
    return { frame, ready: false };
  }
  const { frame } = spare;
  spare = undefined;
  move(frame, place);
  return { frame, ready: true };
}
