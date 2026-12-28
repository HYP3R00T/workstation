// Core's tools and their switches for the whole machine, for the pages of tools and of MCP servers.
import type { ToolCatalog, ToolGroup, ToolInfo } from "@workstation/protocol";
import { mayRun, onByDefault } from "@workstation/protocol";
import { useCallback, useEffect, useState } from "react";
import { shownGroup } from "@/features/agent/switches/groups.tsx";
import { request } from "@/lib/api.ts";

export function useToolCatalog() {
  const [catalog, setCatalog] = useState<ToolCatalog>();
  const [error, setError] = useState<string>();
  const reload = useCallback(async () => {
    const answer = await request<ToolCatalog>("GET", "/api/tools");
    if (answer.ok) setCatalog(answer.value);
    else setError(answer.problem);
  }, []);
  useEffect(() => void reload(), [reload]);
  const put = async (tools: Record<string, boolean | null>) => {
    const answer = await request<ToolCatalog>("PUT", "/api/tools", { tools });
    setError(answer.ok ? undefined : answer.problem);
    if (!answer.ok) return;
    // The answer leaves out schemas and origins: keep those from the first read.
    const { defaults } = answer.value;
    setCatalog((current) => ({ ...(current ?? answer.value), defaults }));
  };
  return {
    catalog,
    error,
    reload,
    put,
    /** Those of every project: a project's own are on its page. */
    groups: (catalog?.groups ?? []).filter(
      (group) =>
        group.scope === undefined && group.only !== true && shownGroup(group),
    ),
    isOn: (tool: ToolInfo, group: ToolGroup) =>
      mayRun(tool) &&
      (catalog?.defaults[tool.name] ?? onByDefault(tool, group)),
  };
}
