// A project's coordinator section: the admin tools it has for this project, on by default. They are the same tools
// the global coordinator has for everything; here they reach this project only. Turning one off here turns it off for
// the project's coordinator alone.
import type { Project, ToolCatalog } from "@workstation/protocol";
import { useEffect, useState } from "react";
import { AdminToolSwitches } from "@/features/coordinator/AdminToolSwitches.tsx";
import { call } from "@/lib/api.ts";

export function ProjectCoordinator({ project }: { project: Project }) {
  const [catalog, setCatalog] = useState<ToolCatalog>();
  const [error, setError] = useState<string>();
  useEffect(() => {
    void fetch("/api/tools")
      .then((response) => (response.ok ? response.json() : undefined))
      .then((body: ToolCatalog | undefined) => setCatalog(body));
  }, []);
  const group = catalog?.groups.find((item) => item.scope === "coordinators");
  if (group === undefined) return null;
  return (
    <section aria-label="Coordinator" className="flex flex-col gap-2">
      <h3 className="text-sm font-semibold">Coordinator</h3>
      <p className="text-xs text-muted-foreground">
        Its admin tools, for this project only: its conversations and sections,
        and this project's instructions. On by default.
      </p>
      <AdminToolSwitches
        tools={group.tools}
        isOn={(name) => project.tools?.[name] ?? true}
        onChange={(name, checked) => {
          setError(undefined);
          void call("PUT", `/api/projects/${project.id}/tools`, {
            tools: { [name]: checked },
          }).then((failed) => setError(failed));
        }}
      />
      {error === undefined ? null : (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </section>
  );
}
