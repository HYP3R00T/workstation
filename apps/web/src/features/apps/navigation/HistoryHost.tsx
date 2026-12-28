// Keeps the browser's history in step with where you are. Each move to another place (a page, a project, another
// conversation, a studio, a Preferences page) adds a history entry; going back or forward (the browser's arrows, a
// mouse's side buttons) takes you to the moment that entry holds, and a reload opens it again. The address alone names
// the place too, for a link. A studio is one place, whatever screen of it shows: back and forward between its own pages
// are in features/apps/studios/trail.ts.
import type { Workspace } from "@workstation/protocol";
import { useEffect, useRef } from "react";
import {
  openStudio,
  setStudioView,
  useStudios,
} from "@/features/apps/studios/runtime.ts";
import { goBackOrForward, trails } from "@/features/apps/studios/trails.ts";
import { onBackOrForward } from "@/lib/side-buttons.ts";
import { openProjectPage } from "@/state/window/project-page.ts";
import {
  openProjectSettings,
  useProjectSettingsTarget,
} from "@/state/window/project-settings.ts";
import { useShell } from "@/state/window/shell.ts";
import { ATHENA, leftOf, spaceIn } from "@/state/window/tab-moves.ts";
import {
  type Moment,
  momentOf,
  openConversation,
  openPage,
  openSpace,
  returnTo,
  startDraft,
  toggleBeside,
  useTabs,
} from "@/state/window/tabs.ts";
import { hashOf, type Place, placeOf } from "./places.ts";

/** How long the app takes to settle on a place it was sent to; moves within it are its own, not yours. */
const SETTLE_MS = 600;

type Held = { moment?: Moment };

export function HistoryHost({
  workspace,
}: {
  workspace: Workspace | undefined;
}) {
  const shell = useShell();
  const state = useTabs();
  const projectSettings = useProjectSettingsTarget();
  const studios = useStudios();
  const moment = momentOf(state);
  const here = placeNow();
  const hash = hashOf(here);
  // Two moments may share an address, such as a new conversation beside two Leads.
  const mark = `${hash} ${JSON.stringify(moment)}`;
  const latest = useRef({ hash, moment, shell });
  latest.current = { hash, moment, shell };
  const quietUntil = useRef(0);
  const started = useRef(false);

  function placeNow(): Place {
    if (!("space" in moment))
      return moment.page === "preferences"
        ? {
            kind: "preferences",
            tab: shell.preferencesTab ?? "providers",
            ...(projectSettings === undefined
              ? {}
              : { project: projectSettings }),
          }
        : moment.page === "studios"
          ? { kind: "studios" }
          : { kind: "area", area: moment.page };
    const { space: key, page, studio, beside } = moment;
    if (page !== undefined)
      return { kind: "project", projectId: key, tab: page };
    if (studio !== undefined)
      return {
        kind: "studios",
        view:
          studios.view?.studio === studio
            ? studios.view
            : { studio, screen: "", params: {} },
      };
    const left = leftOf(spaceIn(state, key));
    if (left?.type === "new")
      return {
        kind: "new",
        ...(left.section === undefined ? {} : { sectionId: left.section }),
      };
    const side = beside?.type === "conversation" ? beside.of : undefined;
    if (left === undefined || (key === ATHENA && side === undefined))
      return left === undefined || left.of === workspace?.coordinator
        ? key === ATHENA
          ? { kind: "athena" }
          : { kind: "project", projectId: key, tab: "overview" }
        : { kind: "conversation", id: left.of };
    return {
      kind: "conversation",
      id: left.of,
      ...(side === undefined ? {} : { beside: side }),
    };
  }

  /** Waits until the app has settled, then writes down where it landed. */
  const settle = useRef(() => {
    quietUntil.current = Date.now() + SETTLE_MS;
    setTimeout(() => {
      const { hash, moment } = latest.current;
      history.replaceState({ moment } satisfies Held, "", hash);
    }, SETTLE_MS);
  });

  // Goes to a place an address names.
  const go = useRef((place: Place) => {
    const { shell } = latest.current;
    settle.current();
    switch (place.kind) {
      case "area":
        return openPage(place.area);
      case "preferences":
        if (place.project !== undefined)
          return openProjectSettings(place.project);
        return shell.openPreferences(place.tab);
      case "studios":
        if (place.view === undefined) return openPage("studios");
        return openStudio(place.view);
      case "project":
        return openProjectPage(place.projectId, place.tab);
      case "conversation":
        openConversation(place.id);
        if (place.beside !== undefined) toggleBeside(place.beside);
        return;
      case "athena":
        return openSpace(ATHENA);
      case "new":
        return startDraft(place.sectionId);
    }
  });

  // The first time the workspace is in: open the place the address names, or name the place already open.
  const ready = workspace !== undefined;
  useEffect(() => {
    if (started.current || !ready) return;
    started.current = true;
    const place = placeOf(window.location.hash);
    const { hash, moment } = latest.current;
    if (place === undefined || hashOf(place) === hash)
      history.replaceState({ moment } satisfies Held, "", hash);
    else go.current(place);
  }, [ready]);

  // Back and forward.
  useEffect(() => {
    const onPop = (event: PopStateEvent) => {
      const held = (event.state as Held | null)?.moment;
      const place = placeOf(window.location.hash);
      // Which category of Preferences, and which screen of a studio, only the address says.
      if (held !== undefined && place?.kind !== "preferences") {
        settle.current();
        if (place?.kind === "studios" && place.view !== undefined)
          setStudioView(place.view);
        if (returnTo(held)) return;
      }
      if (place !== undefined) go.current(place);
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  useEffect(() => onBackOrForward(goBackOrForward), []);

  const view = here.kind === "studios" ? here.view : undefined;
  const latestView = useRef(view);
  latestView.current = view;
  const shownStudio = useRef<string>(undefined);

  // Every move of yours to another place is a step back can return to.
  // biome-ignore lint/correctness/useExhaustiveDependencies: the mark is the place and the moment
  useEffect(() => {
    const studio = latestView.current?.studio;
    const stays = studio !== undefined && studio === shownStudio.current;
    shownStudio.current = studio;
    trails.show(latestView.current);
    if (!started.current || Date.now() < quietUntil.current) return;
    const held = (history.state as Held | null)?.moment;
    const same = JSON.stringify(held) === JSON.stringify(moment);
    if (same && window.location.hash === hash) return;
    // A Lead that was made only now gives its project another address, which is no move.
    if (stays || (same && "space" in moment))
      history.replaceState({ moment } satisfies Held, "", hash);
    else history.pushState({ moment } satisfies Held, "", hash);
  }, [mark]);

  return null;
}
