// Every place in the app as an address after the `#`, so the browser's history can hold it: back and forward (the
// arrows, a mouse's side buttons, Alt+Left), reload and bookmarks all land on the same screen. The hash keeps the
// path at `/`, so Core and the dev server serve the app the same way whatever the place.
import {
  PREFERENCE_TABS,
  type PreferenceTab,
} from "@workstation/protocol/settings";
import type { StudioView } from "@/features/apps/studios/runtime.ts";
import type { ProjectTab } from "@/state/window/project-page.ts";
import type { Activity } from "@/state/window/shell.ts";

export type Place =
  | {
      kind: "area";
      area: Exclude<Activity, "preferences" | "conversations" | "studios">;
    }
  | { kind: "preferences"; tab: PreferenceTab; project?: string }
  | { kind: "studios"; view?: StudioView }
  | { kind: "project"; projectId: string; tab: ProjectTab }
  /** `beside` stands on its right. */
  | { kind: "conversation"; id: number; beside?: number }
  | { kind: "athena" }
  | { kind: "new"; sectionId?: string };

const AREAS = [
  "home",
  "artifacts",
  "inbox",
  "schedules",
  "activity",
  "gallery",
] as const;
const enc = encodeURIComponent;

/** Older links still land: these pages got another name or became part of another. */
const MOVED: Readonly<Record<string, PreferenceTab>> = {
  application: "behaviour",
  notifications: "behaviour",
  advanced: "system",
  runson: "providers",
  sound: "providers",
  prompts: "conversations",
  instructions: "conversations",
  memory: "conversations",
  personalization: "coordinator",
  computers: "tools",
  widgets: "studios",
};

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
      return `#/c/${place.id}${place.beside === undefined ? "" : `?beside=${place.beside}`}`;
    case "athena":
      return "#/athena";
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
  // Usage was a page of its own once.
  if (first === "usage") return { kind: "area", area: "activity" };
  if ((AREAS as readonly string[]).includes(first) && second === undefined)
    return { kind: "area", area: first as (typeof AREAS)[number] };
  if (first === "preferences") {
    if (second === "project" && third !== undefined)
      return { kind: "preferences", tab: "appearance", project: third };
    const name = MOVED[second ?? ""] ?? second;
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
    return {
      kind: "conversation",
      id: Number(second),
      ...(/^beside=\d+$/.test(query) ? { beside: Number(query.slice(7)) } : {}),
    };
  if (first === "athena") return { kind: "athena" };
  if (first === "new")
    return second === undefined
      ? { kind: "new" }
      : { kind: "new", sectionId: second };
  return undefined;
}
