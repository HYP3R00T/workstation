// Whether Core serves another page than the one that is open, as after an update or going back, and moving to it. The
// page looks each time it finds Core again, because every way to another version starts Core anew. It goes by the names
// of the built files, which change with what is in them, so it also works between two builds without a version. The dev
// server has no such names, and changes the open page itself.
//
// In the desktop app that may be new too. Opening it again brings the new page as well, so then only that is done.
import type { UpdateCheck } from "@workstation/protocol";
import { request } from "@/lib/api.ts";
import { desktopApp } from "@/lib/desktop-app.ts";
import { createStore } from "@/lib/store.ts";
import { losesNothing } from "@/state/drafts/typed.ts";

/** The page this one was opened again for. If that did not bring it, trying on would never end. */
const MOVED = "workstation.moved-to";
const LOOK_MS = 1000;
/** How long the end of an update is waited for, which is when the desktop app is known to be new or not. */
const ENDS_WITHIN_MS = 10_000;

/** The built files that a page names in its head, as one text to compare. */
export const filesOf = (html: string): string =>
  [
    ...new Set(
      [...html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map(
        ([, file]) => file,
      ),
    ),
  ]
    .sort()
    .join(" ");

/** Read as this page starts, before it adds files of its own. */
const opened =
  typeof document === "undefined" ? "" : filesOf(document.head.innerHTML);

/** Whether another page waits, until this one can go. */
export const newerPage = createStore(false);
/** Whether another version of the desktop app does. */
export const newerApp = createStore(false);
/** The app was asked to open again. Once: if it did not, trying on would not help. */
let isAsked = false;

let served = opened;
let timer: ReturnType<typeof setInterval> | undefined;

/** Opens the page Core serves now. The text in the message box is kept. */
export function openNewer(): void {
  sessionStorage.setItem(MOVED, served);
  window.location.reload();
}

function moveWhenFree(): void {
  if (!losesNothing()) return;
  if (newerApp.get()) {
    if (isAsked) return;
    isAsked = true;
    desktopApp?.startAgain().catch(() => {});
  } else if (newerPage.get() && sessionStorage.getItem(MOVED) !== served)
    openNewer();
}

function keepTrying(): void {
  clearInterval(timer);
  if (!newerPage.get() && !newerApp.get()) return;
  timer = setInterval(moveWhenFree, LOOK_MS);
  moveWhenFree();
}

/** What the desktop app says of itself: it opens again by itself as soon as nothing gets lost. */
export function appIsNewer(is: boolean): void {
  newerApp.set(is);
  keepTrying();
}

/** After an update the app changes a moment later than Core: waits for that, so that the window changes once. */
async function lookAtApp(app: NonNullable<typeof desktopApp>): Promise<void> {
  for (let waited = 0; waited < ENDS_WITHIN_MS; waited += 500) {
    const answer = await request<UpdateCheck>("GET", "/api/about/updates");
    if (answer.ok && answer.value.running !== true) break;
    await new Promise((done) => setTimeout(done, 500));
  }
  const about = await app.about().catch(() => undefined);
  if (about !== undefined) newerApp.set(about.newer !== undefined);
}

/** Looks which page Core serves, and moves to it as soon as nothing gets lost. */
export async function lookForNewer(): Promise<void> {
  if (opened === "") return;
  const html = await fetch("/", { cache: "no-store" }).then(
    (answer) => (answer.ok ? answer.text() : ""),
    () => "",
  );
  const files = filesOf(html);
  if (files === "") return;
  served = files;
  if (served === opened) sessionStorage.removeItem(MOVED);
  else if (desktopApp !== undefined) await lookAtApp(desktopApp);
  newerPage.set(served !== opened);
  keepTrying();
}
