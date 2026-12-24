// Keeps the browser's history in step with where you are. Each move to another place (an area, a project page, a
// conversation, Athena, a studio screen, a Preferences page) adds a history entry; going back or forward (the
// browser's arrows, a mouse's side buttons) takes you to the place that entry names, and a reload opens it again.
import { useEffect, useRef } from "react";
import {
  closeStudio,
  openStudio,
  useStudios,
} from "@/features/studios/runtime.ts";
import { followPreview } from "@/state/previews.ts";
import {
  closeProjectPage,
  openProjectPage,
  useProjectPage,
} from "@/state/project-page.ts";
import {
  openProjectSettings,
  useProjectSettingsTarget,
} from "@/state/project-settings.ts";
import { useShell } from "@/state/shell.ts";
import { hashOf, type Place, placeOf } from "./places.ts";

/** How long the app takes to settle on a place it was sent to; moves within it are its own, not yours. */
const SETTLE_MS = 600;

export function HistoryHost({
  coordinator,
  selected,
  draftSection,
  select,
  startDraft,
}: {
  /** Athena's conversation, once the workspace is in. */
  coordinator: number | undefined;
  selected: number | undefined;
  draftSection: string | undefined;
  select: (id: number) => void;
  startDraft: (sectionId: string | undefined) => void;
}) {
  const shell = useShell();
  const board = useProjectPage();
  const projectSettings = useProjectSettingsTarget();
  const studios = useStudios();
  const here: Place =
    shell.preferencesTab !== undefined
      ? {
          kind: "preferences",
          tab: shell.preferencesTab,
          ...(projectSettings === undefined
            ? {}
            : { project: projectSettings }),
        }
      : shell.activity === "studios"
        ? {
            kind: "studios",
            ...(studios.view === undefined ? {} : { view: studios.view }),
          }
        : shell.activity === "conversations" || shell.activity === "preferences"
          ? board !== undefined
            ? { kind: "project", ...board }
            : selected !== undefined && selected === coordinator
              ? { kind: "athena" }
              : selected !== undefined
                ? { kind: "conversation", id: selected }
                : {
                    kind: "new",
                    ...(draftSection === undefined
                      ? {}
                      : { sectionId: draftSection }),
                  }
          : { kind: "area", area: shell.activity };
  const hash = hashOf(here);
  const latest = useRef({ hash, shell, coordinator, select, startDraft });
  latest.current = { hash, shell, coordinator, select, startDraft };
  const quietUntil = useRef(0);
  const started = useRef(false);

  // Goes to a place an address names, then, once the app has settled, writes down where it landed.
  const go = useRef((place: Place) => {
    const { shell, coordinator, select, startDraft } = latest.current;
    quietUntil.current = Date.now() + SETTLE_MS;
    switch (place.kind) {
      case "area":
        shell.selectActivity(place.area);
        break;
      case "preferences":
        if (place.project !== undefined) openProjectSettings(place.project);
        else shell.openPreferences(place.tab);
        break;
      case "preview":
        shell.openPreferences("about");
        // First, or going back from the preview would open it again.
        history.replaceState(
          null,
          "",
          hashOf({ kind: "preferences", tab: "about" }),
        );
        void followPreview(place.id);
        break;
      case "studios":
        if (place.view === undefined) closeStudio();
        else openStudio(place.view);
        shell.selectActivity("studios");
        break;
      case "project":
        openProjectPage(place.projectId, place.tab);
        shell.selectActivity("conversations");
        break;
      case "conversation":
      case "athena": {
        const id = place.kind === "athena" ? coordinator : place.id;
        closeProjectPage();
        if (id !== undefined) select(id);
        shell.selectActivity("conversations");
        break;
      }
      case "new":
        closeProjectPage();
        startDraft(place.sectionId);
        shell.selectActivity("conversations");
        break;
    }
    setTimeout(() => {
      if (window.location.hash !== latest.current.hash)
        history.replaceState(null, "", latest.current.hash);
    }, SETTLE_MS);
  });

  // The first time the workspace is in: open the place the address names, or name the place already open.
  useEffect(() => {
    if (started.current || coordinator === undefined) return;
    started.current = true;
    const place = placeOf(window.location.hash);
    if (place === undefined)
      history.replaceState(null, "", latest.current.hash);
    // After the panes have their first layout, so the place's own panes win.
    else if (hashOf(place) !== latest.current.hash)
      setTimeout(() => go.current(place), 250);
  }, [coordinator]);

  // Back and forward.
  useEffect(() => {
    const onPop = () => {
      const place = placeOf(window.location.hash);
      if (place !== undefined) go.current(place);
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  // Every move of yours to another place is a step back can return to.
  useEffect(() => {
    if (!started.current || Date.now() < quietUntil.current) return;
    if (window.location.hash === hash) return;
    history.pushState(null, "", hash);
  }, [hash]);

  return null;
}
