// The cards someone had hidden while Home kept its layout in the browser: taken off its first layout in Core, once.
import { type Placed, START_LAYOUTS, widgetId } from "@workstation/protocol";

const KEY = "workstation.home.v2";
const GIT: Record<string, string> = {
  git: "git/activity",
  pulls: "git/pulls",
  issues: "git/issues",
};

/** The first layout without what is hidden in a stored look, or undefined when nothing was changed. */
export function layoutWithout(stored: string | null): Placed[] | undefined {
  let hidden: unknown;
  try {
    hidden = JSON.parse(stored ?? "null")?.hidden;
  } catch {}
  if (!Array.isArray(hidden)) return undefined;
  const ids = hidden.map((id) =>
    widgetId(String(id).includes("/") ? String(id) : (GIT[id] ?? `app/${id}`)),
  );
  const start = START_LAYOUTS.home ?? [];
  const kept = start.filter(({ widget }) => !ids.includes(widget));
  if (!ids.includes("own/results"))
    kept.push({ widget: "own/results", size: [12, 5] });
  return kept.length === start.length &&
    kept.every((item, at) => item === start[at])
    ? undefined
    : kept;
}

/** Takes the old choice out of the browser and gives the layout it meant, if there was one. */
export function takeOldLayout(): Placed[] | undefined {
  const stored = localStorage.getItem(KEY);
  const layout = layoutWithout(stored);
  if (stored !== null) {
    const { hidden: _hidden, ...look } = JSON.parse(stored);
    localStorage.setItem(KEY, JSON.stringify(look));
  }
  return layout;
}
