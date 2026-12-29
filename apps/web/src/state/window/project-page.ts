// A project's own page, its Overview or its Board, in place of its conversations in its tab.
import { change, openSpace as goToSpace } from "./tab-moves.ts";
import { changeSpace, setTabs, useSpace } from "./tabs.ts";

export type ProjectTab = "overview" | "board";

export function openProjectPage(projectId: string, tab: ProjectTab) {
  setTabs((state) =>
    change(goToSpace(state, projectId), projectId, (space) => ({
      ...space,
      page: tab,
    })),
  );
}

export const closeProjectPage = (projectId: string): void =>
  changeSpace(projectId, (space) => ({ ...space, page: undefined }));

/** The project page in view, if any. */
export function useProjectPage():
  | { projectId: string; tab: ProjectTab }
  | undefined {
  const place = useSpace();
  return place?.space.page === undefined
    ? undefined
    : { projectId: place.key, tab: place.space.page };
}
