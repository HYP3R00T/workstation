// How high each widget's content was when it was last seen, so that a page opens with its cards where they end up, and not
// with cards that grow under the pointer.
import { createContext } from "react";

const KEY = "workstation.widget-heights";
/** For one never seen: about two lines. */
const FIRST = 48;
const MOST_KEPT = 300;

/** The most a widget's content may take, in pixels, where its card is as high as what it shows. */
export const MostHeightContext = createContext<number | undefined>(undefined);

let known: Record<string, number> | undefined;
let saving: ReturnType<typeof setTimeout> | undefined;

function heights(): Record<string, number> {
  if (known === undefined)
    try {
      known = { ...JSON.parse(localStorage.getItem(KEY) ?? "{}") };
    } catch {
      known = {};
    }
  return known ?? {};
}

const keyOf = (id: string, projectId: string | undefined) =>
  `${projectId ?? ""} ${id}`;

export function heightOf(id: string, projectId: string | undefined): number {
  const height = heights()[keyOf(id, projectId)];
  return typeof height === "number" ? height : FIRST;
}

export function keepHeight(
  id: string,
  projectId: string | undefined,
  height: number,
): void {
  const key = keyOf(id, projectId);
  const { [key]: was, ...others } = heights();
  if (was === height) return;
  known = Object.fromEntries(
    [...Object.entries(others), [key, height]].slice(-MOST_KEPT),
  );
  clearTimeout(saving);
  saving = setTimeout(() => {
    try {
      localStorage.setItem(KEY, JSON.stringify(known));
    } catch {
      // A full or closed store: the cards settle a moment later instead.
    }
  }, 500);
}
