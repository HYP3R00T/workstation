// Preferences › Connections: what agents reach in every project. On Claude Code its own servers and plugins; on pi each
// server with its file, the person's yes to it, and a switch for each of its tools.
import type { ToolGroup } from "@workstation/protocol";
import { mayRun } from "@workstation/protocol";
import {
  Badge,
  ErrorLine,
  Hint,
  IconButton,
  ListRow,
  Section,
} from "@workstation/ui";
import { PlugIcon, RefreshCwIcon } from "lucide-react";
import { MadeFile } from "@/features/switches/MadeFile.tsx";
import { SwitchRows } from "@/features/switches/SwitchList.tsx";
import { ToolDetails } from "@/features/switches/ToolDetails.tsx";
import { ConnectionsSection } from "@/features/uses/ConnectionsSection.tsx";
import { ServicesSection } from "@/features/uses/ServicesSection.tsx";
import { useOnClaudeCode } from "@/state/mode.ts";
import { useToolCatalog } from "./tool-catalog.ts";

export function McpPage() {
  return useOnClaudeCode() ? (
    <div className="flex flex-col gap-10 py-2">
      <ConnectionsSection />
    </div>
  ) : (
    <OwnServers />
  );
}

function OwnServers() {
  const { catalog, error, reload, put, groups, isOn } = useToolCatalog();
  const servers = groups.filter((group) => group.server !== undefined);
  const row = (server: ToolGroup) => {
    // Every tool of a server carries its file.
    const made = server.tools[0]?.made;
    const tools = server.tools.filter(mayRun);
    return (
      <ListRow
        key={server.id}
        icon={<PlugIcon />}
        title={server.name}
        hint={server.description}
        label={`${server.name} details`}
        muted={tools.length === 0}
        status={
          made?.problem !== undefined ? (
            <Hint label={made.problem} render={<Badge variant="destructive" />}>
              Problem
            </Hint>
          ) : tools.length === 0 ? (
            <Badge variant="secondary">Waits for you</Badge>
          ) : (
            <Badge variant="secondary">{tools.length} tools</Badge>
          )
        }
        {...(tools.length === 0
          ? {}
          : {
              switchProps: {
                checked: tools.some((tool) => isOn(tool, server)),
                label: `${server.name} on the machine`,
                onChange: (on: boolean) =>
                  void put(
                    Object.fromEntries(tools.map((tool) => [tool.name, on])),
                  ),
              },
            })}
      >
        {made === undefined ? null : (
          <MadeFile
            made={made}
            name={server.name}
            onChanged={() => void reload()}
          />
        )}
        <div className="flex flex-col">
          <SwitchRows
            items={tools.map((tool) => ({
              name: tool.name,
              label: tool.label,
              on: isOn(tool, server),
              switchLabel: `${tool.label} on the machine`,
              row: {
                label: `${tool.label} details`,
                muted: !isOn(tool, server),
                children: <ToolDetails tool={{ ...tool, made: undefined }} />,
              },
            }))}
            onChange={(tools) => void put(tools as Record<string, boolean>)}
          />
        </div>
      </ListRow>
    );
  };
  return (
    <div className="flex flex-col gap-8 py-2">
      <ErrorLine className="px-2">{error}</ErrorLine>
      <Section
        title="MCP servers"
        info="Tools from other services and programs. Ask an agent to find one, or put a file in mcp/ of your Workstation folder. A server runs after your yes to its file."
        count={servers.length}
        countLabel="servers"
        actions={
          <IconButton label="Look again" onClick={() => void reload()}>
            <RefreshCwIcon />
          </IconButton>
        }
      >
        {catalog !== undefined && servers.length === 0 ? (
          <p className="px-2 text-xs text-muted-foreground">None yet.</p>
        ) : null}
        <div className="flex flex-col">{servers.map(row)}</div>
      </Section>
      <ServicesSection onChanged={() => void reload()} />
    </div>
  );
}
