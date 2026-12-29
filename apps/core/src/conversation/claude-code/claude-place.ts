// The project and the switches that say what Claude Code brings there. Its connections and plugins are switched beside
// the tools, under names no tool has (`connectionKey`, `pluginKey`).
import type { Project } from "@workstation/protocol";
import type { Place } from "../../models/claude-code/connections/connections.ts";

type Switches = Readonly<Record<string, boolean>> | undefined;

export const placeFor = (
  project: Project | undefined,
  { defaults, project: own }: { defaults: Switches; project?: Switches },
): Place => ({
  ...(project === undefined
    ? {}
    : {
        project: {
          id: project.id,
          name: project.name,
          folder: project.folders[0],
        },
      }),
  switches: { computer: defaults, project: own },
});
