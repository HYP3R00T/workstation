// Whether Core serves another page than the one that is open, as after an update or going back, and moving to it. The
// page looks each time it finds Core again, because every way to another version starts Core anew. It goes by the names
// of the built files, which change with what is in them, so it also works between two builds without a version. The dev
// server has no such names, and changes the open page itself.
import { createStore } from "@/lib/store.ts";
import { losesNothing } from "./typed.ts";

/** The page this one was opened again for. If that did not bring it, trying on would never end. */
const MOVED = "workstation.moved-to";
const LOOK_MS = 1000;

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

let served = opened;
let timer: ReturnType<typeof setInterval> | undefined;

/** Opens the page Core serves now. The text in the message box is kept. */
export function openNewer(): void {
  sessionStorage.setItem(MOVED, served);
  window.location.reload();
}

function moveWhenFree(): void {
  if (sessionStorage.getItem(MOVED) !== served && losesNothing()) openNewer();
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
  clearInterval(timer);
  newerPage.set(served !== opened);
  if (served === opened) return sessionStorage.removeItem(MOVED);
  timer = setInterval(moveWhenFree, LOOK_MS);
  moveWhenFree();
}
