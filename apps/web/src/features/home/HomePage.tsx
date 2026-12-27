// Home: one page for everything. On its left Athena says where to start, and under her are all projects; on its right are
// the cards: what needs the person, then the widgets. It scrolls as one, over the picture the person chose, or none.
import type {
  GitHubItems,
  ProviderState,
  Workspace,
} from "@workstation/protocol";
import { useEffect, useMemo, useState } from "react";
import { useEntries, useNeedsYou } from "@/features/inbox/inbox-entries.ts";
import { arrange, useWidgetState } from "@/features/widgets/surfaces.ts";
import { WidgetGrid } from "@/features/widgets/WidgetGrid.tsx";
import { useFetched } from "@/lib/use-fetched.ts";
import { useNotToday } from "@/state/not-today.ts";
import { Athena } from "./Athena.tsx";
import { HomeMenu } from "./HomeMenu.tsx";
import { useHome } from "./home.ts";
import { NeedsYou } from "./NeedsYou.tsx";
import { lineOf, needsOf } from "./needs.ts";
import { takeOldLayout } from "./old-hidden.ts";
import { Projects } from "./Projects.tsx";
import { Scene } from "./Scene.tsx";

const PULLS_EVERY_MS = 3 * 60_000;

/** The picture behind all of Home, for the app to draw under it. */
export function HomeBackdrop() {
  const { scene } = useHome();
  return scene === "none" ? null : <Scene scene={scene} />;
}

/** What needs the person now, with pull requests and results nobody read. */
function useNeeds(workspace: Workspace | undefined) {
  const needs = useNeedsYou(workspace);
  const { entries, now } = useEntries(workspace);
  const off = useNotToday();
  const { value } = useFetched<GitHubItems>(
    "/api/github/pulls",
    PULLS_EVERY_MS,
  );
  return useMemo(
    () =>
      workspace === undefined
        ? []
        : needsOf(workspace, {
            needs,
            results: entries.all.filter(
              ({ unread, kind }) =>
                unread && kind !== "question" && kind !== "error",
            ),
            pulls: value?.items ?? [],
            now,
          }).filter(({ key }) => !off(key)),
    [workspace, needs, entries, value, now, off],
  );
}

export function HomePage({
  workspace,
  providers,
  onOpen,
}: {
  workspace: Workspace | undefined;
  providers: ProviderState | undefined;
  onOpen: (id: number) => void;
}) {
  const [arranging, setArranging] = useState(false);
  const placed = useWidgetState();
  useEffect(() => {
    if (placed === undefined || placed.surfaces.home !== undefined) return;
    const old = takeOldLayout();
    if (old !== undefined) void arrange("home", old);
  }, [placed]);
  const needs = useNeeds(workspace);
  if (workspace === undefined) return null;
  return (
    <div data-home className="@container h-full overflow-y-auto">
      <div className="grid items-start @4xl:grid-cols-2">
        <div className="min-w-0">
          <Athena
            workspace={workspace}
            providers={providers}
            {...lineOf(needs[0])}
            onOpen={onOpen}
          />
          <Projects workspace={workspace} />
        </div>
        <div className="flex min-w-0 flex-col gap-3 px-4 pb-6 @4xl:py-4 @4xl:pr-6 @4xl:pl-2">
          <NeedsYou
            workspace={workspace}
            needs={needs}
            menu={<HomeMenu onArrange={() => setArranging(true)} />}
          />
          <WidgetGrid
            surface="home"
            arranging={arranging}
            onArranged={() => setArranging(false)}
          />
        </div>
      </div>
    </div>
  );
}
