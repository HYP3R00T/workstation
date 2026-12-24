// Every place in the app as an address after the `#`, so the browser's history can hold it: back and forward (the
// arrows, a mouse's side buttons, Alt+Left), reload and bookmarks all land on the same screen. The hash keeps the
// path at `/`, so Core and the dev server serve the app the same way whatever the place.
import {
  PREFERENCE_TABS,
  type PreferenceTab,
} from "@workstation/protocol/settings";
import type { StudioView } from "@/features/studios/runtime.ts";
import type { ProjectTab } from "@/state/project-page.ts";
import type { Activity } from "@/state/shell.ts";

export type Place =
  | {
      kind: "area";
      area: Exclude<Activity, "preferences" | "conversations" | "studios">;
    }
  | { kind: "preferences"; tab: PreferenceTab; project?: string }
  | { kind: "studios"; view?: StudioView }
  | { kind: "project"; projectId: string; tab: ProjectTab }
  | { kind: "conversation"; id: number }
  | { kind: "athena" }
  /** What Athena sends for a preview: it opens from Preferences, About. */
  | { kind: "preview"; id: string }
  | { kind: "new"; sectionId?: string };

const AREAS = [
  "home",
  "inbox",
  "schedules",
  "activity",
  "usage",
  "gallery",
] as const;
const enc = encodeURIComponent;

export function hashOf(place: Place): string {
  switch (place.kind) {
    case "area":
      return `#/${place.area}`;
    case "preferences":
      return place.project === undefined
        ? `#/preferences/${place.tab}`
        : `#/preferences/project/${enc(place.project)}`;
    case "studios": {
      if (place.view === undefined) return "#/studios";
      const params = new URLSearchParams(place.view.params).toString();
      return `#/studios/${enc(place.view.studio)}/${enc(place.view.screen)}${params === "" ? "" : `?${params}`}`;
    }
    case "project":
      return `#/projects/${enc(place.projectId)}/${place.tab}`;
    case "conversation":
      return `#/c/${place.id}`;
    case "athena":
      return "#/athena";
    case "preview":
      return `#/preview/${enc(place.id)}`;
    case "new":
      return place.sectionId === undefined
        ? "#/new"
        : `#/new/${enc(place.sectionId)}`;
  }
}

/** The place an address names, or undefined for one that names none. */
export function placeOf(hash: string): Place | undefined {
  const [path = "", query = ""] = hash.replace(/^#\/?/, "").split("?");
  const parts = path
    .split("/")
    .filter((part) => part !== "")
    .map(decodeURIComponent);
  const [first, second, third] = parts;
  if (first === undefined) return undefined;
  if ((AREAS as readonly string[]).includes(first) && second === undefined)
    return { kind: "area", area: first as (typeof AREAS)[number] };
  if (first === "preview")
    return second === undefined
      ? { kind: "preferences", tab: "about" }
      : { kind: "preview", id: second };
  if (first === "preferences") {
    if (second === "project" && third !== undefined)
      return { kind: "preferences", tab: "appearance", project: third };
    // Notifications became Application; older links still land there.
    const name = second === "notifications" ? "application" : second;
    const tab = PREFERENCE_TABS.find((item) => item.id === name)?.id;
    return tab === undefined ? undefined : { kind: "preferences", tab };
  }
  if (first === "studios") {
    if (second === undefined) return { kind: "studios" };
    return {
      kind: "studios",
      view: {
        studio: second,
        screen: third ?? "",
        params: Object.fromEntries(new URLSearchParams(query)),
      },
    };
  }
  if (first === "projects" && second !== undefined)
    return {
      kind: "project",
      projectId: second,
      tab: third === "board" ? "board" : "overview",
    };
  if (first === "c" && second !== undefined && /^\d+$/.test(second))
    return { kind: "conversation", id: Number(second) };
  if (first === "athena") return { kind: "athena" };
  if (first === "new")
    return second === undefined
      ? { kind: "new" }
      : { kind: "new", sectionId: second };
  return undefined;
}
