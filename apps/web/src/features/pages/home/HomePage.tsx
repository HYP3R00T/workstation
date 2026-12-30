// Home: one page for everything. On its left Athena says where to start, and under her are all projects; on its right are
// the cards: what needs the person, then the widgets. It scrolls as one, over the picture the person chose, or none.
import {
  type GitHubItems,
  isForHome,
  type ProviderState,
  type Workspace,
} from "@workstation/protocol";
import { useMemo, useState } from "react";
import { WidgetGrid } from "@/features/apps/widgets/WidgetGrid.tsx";
import {
  useEntries,
  useNeedsYou,
} from "@/features/pages/inbox/inbox-entries.ts";
import { useFetched } from "@/lib/use-fetched.ts";
import { useNotToday } from "@/state/workspace/not-today.ts";
import { useBrief, useTasks } from "@/state/workspace/tasks.ts";
import { Athena } from "./Athena.tsx";
import { HomeMenu } from "./HomeMenu.tsx";
import { useHome } from "./home.ts";
import { NeedsYou } from "./NeedsYou.tsx";
import { inOrder, lineOf, needsOf } from "./needs.ts";
import { Projects } from "./Projects.tsx";
import { Scene } from "./Scene.tsx";
import { Tasks } from "./Tasks.tsx";

const PULLS_EVERY_MS = 3 * 60_000;

/** The picture behind all of Home, for the app to draw under it. */
export function HomeBackdrop() {
  const { scene } = useHome();
  return scene === "none" ? null : <Scene scene={scene} />;
}

/** What needs the person now, with pull requests and unread results of Athena and the Leads. */
function useNeeds(workspace: Workspace | undefined) {
  const needs = useNeedsYou(workspace);
  const { entries, now } = useEntries(workspace);
  const off = useNotToday();
  const brief = useBrief();
  const { value } = useFetched<GitHubItems>(
    "/api/github/pulls",
    PULLS_EVERY_MS,
  );
  return useMemo(
    () =>
      workspace === undefined
        ? []
        : inOrder(
            needsOf(workspace, {
              needs,
              results: entries.all.filter(
                ({ unread, kind, item }) =>
                  unread &&
                  kind !== "question" &&
                  kind !== "error" &&
                  item !== undefined &&
                  isForHome(item, workspace),
              ),
              pulls: value?.items ?? [],
              now,
            }).filter(({ key }) => !off(key)),
            brief,
          ),
    [workspace, needs, entries, value, now, off, brief],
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
  const needs = useNeeds(workspace);
  const brief = useBrief();
  const tasks = useTasks();
  if (workspace === undefined) return null;
  return (
    <div data-home className="@container h-full overflow-y-auto">
      <div className="grid items-start @4xl:grid-cols-2">
        <div className="min-w-0">
          <Athena
            workspace={workspace}
            providers={providers}
            {...lineOf(needs[0], brief, tasks)}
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
          <Tasks workspace={workspace} />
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
