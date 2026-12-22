// A project's coordinator section: the admin tools it has for this project, on by default. They are the same tools
// the global coordinator has for everything; here they reach this project only. Turning one off here turns it off for
// the project's coordinator alone.

import type { Project, ToolCatalog } from "@workstation/protocol";
import { ErrorLine } from "@workstation/ui";
import { useState } from "react";
import { SwitchRows } from "@/features/switches/SwitchList.tsx";
import { setSwitches } from "@/features/switches/switches.ts";
import { useFetched } from "@/lib/use-fetched.ts";

export function ProjectCoordinator({ project }: { project: Project }) {
  const catalog = useFetched<ToolCatalog>("/api/tools").value;
  const [error, setError] = useState<string>();
  const group = catalog?.groups.find((item) => item.scope === "coordinators");
  if (group === undefined) return null;
  return (
    <section aria-label="Coordinator" className="flex flex-col gap-2">
      <h3 className="text-sm font-semibold">Coordinator</h3>
      <p className="text-xs text-muted-foreground">
        Its admin tools, for this project only: its conversations and sections,
        and this project's instructions. On by default.
      </p>
      <div className="flex flex-col">
        <SwitchRows
          items={group.tools.map((tool) => ({
            name: tool.name,
            label: tool.label,
            on: project.tools?.[tool.name] ?? true,
            row: { hint: tool.description },
          }))}
          onChange={(tools) =>
            void setSwitches(
              { at: "project", id: project.id },
              "tools",
              tools,
            ).then(setError)
          }
        />
      </div>
      <ErrorLine className="text-sm">{error}</ErrorLine>
    </section>
  );
}
