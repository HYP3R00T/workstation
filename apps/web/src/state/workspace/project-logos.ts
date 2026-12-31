// The logos found in the projects' own folders, by the project's id. Read again when a project or its folder changes.
import type { ProjectLogos, Workspace } from "@workstation/protocol";
import { useEffect } from "react";
import { createStore } from "@/lib/store.ts";
import { useFetched } from "@/lib/use-fetched.ts";

const EVERY_MS = 10 * 60_000;

export const projectLogos = createStore<ProjectLogos>({});

/** Keeps them read, once for the whole page. */
export function useProjectLogos(workspace: Workspace | undefined): void {
  const folders = workspace?.projects
    .map(({ id, folders }) => `${id} ${folders[0]}`)
    .join("\n");
  const { value } = useFetched<ProjectLogos>(
    folders === undefined ? undefined : "/api/project-logos",
    EVERY_MS,
    folders,
  );
  useEffect(() => {
    if (value !== undefined) projectLogos.set(value);
  }, [value]);
}
