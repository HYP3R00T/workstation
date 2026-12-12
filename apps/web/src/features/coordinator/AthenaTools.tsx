// The global coordinator's tools, on its own Preferences page: the admin tools that change this running Workstation.
// They are on for it by default and cover everything; a project's coordinator has the same tools for its project only,
// and any other conversation can switch them on for itself (off by default), for its own project.
import type { ConversationSetup, ToolCatalog } from "@workstation/protocol";
import { useCallback, useEffect, useState } from "react";
import { call } from "@/lib/api.ts";
import { AdminToolSwitches } from "./AdminToolSwitches.tsx";

export function AthenaTools({ name }: { name: string }) {
  const [catalog, setCatalog] = useState<ToolCatalog>();
  const [coordinator, setCoordinator] = useState<number>();
  const [setup, setSetup] = useState<ConversationSetup>();
  const [error, setError] = useState<string>();
  const load = useCallback(async (id: number) => {
    const response = await fetch(`/api/conversations/${id}/setup`).catch(
      () => undefined,
    );
    if (response?.ok) setSetup((await response.json()) as ConversationSetup);
  }, []);
  useEffect(() => {
    void fetch("/api/tools")
      .then((response) => (response.ok ? response.json() : undefined))
      .then((body: ToolCatalog | undefined) => setCatalog(body));
    void fetch("/api/workspace")
      .then((response) => (response.ok ? response.json() : undefined))
      .then((body: { coordinator: number } | undefined) => {
        if (body === undefined) return;
        setCoordinator(body.coordinator);
        void load(body.coordinator);
      });
  }, [load]);
  const group = catalog?.groups.find((item) => item.scope === "coordinators");
  if (group === undefined || coordinator === undefined) return null;
  const on = (toolName: string) =>
    setup?.groups
      .flatMap((item) => item.tools)
      .find((tool) => tool.name === toolName)?.enabled ?? true;
  return (
    <section aria-label={`${name}'s tools`} className="grid gap-2">
      <h2 className="text-sm font-medium">Tools</h2>
      <p className="text-xs text-muted-foreground">
        {name} changes this running Workstation: its conversations, sections and
        projects, never its source code. On by default for {name}. A project's
        coordinator has the same tools for its own project only, and other
        conversations can switch them on for themselves, off by default.
      </p>
      <AdminToolSwitches
        tools={group.tools}
        isOn={on}
        onChange={(toolName, checked) => {
          setError(undefined);
          void call("PUT", `/api/conversations/${coordinator}/tools`, {
            tools: { [toolName]: checked },
          }).then((failed) => {
            if (failed !== undefined) setError(failed);
            else void load(coordinator);
          });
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
