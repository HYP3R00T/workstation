// Preferences › MCPs: what agents reach in every project. On Claude Code its own servers and those of plugins first. The
// owner's own are for both programs: each with its file, the person's yes to it, and a switch for each of its tools.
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
import { MadeFile } from "@/features/agent/switches/MadeFile.tsx";
import { SwitchRows } from "@/features/agent/switches/SwitchList.tsx";
import { ToolDetails } from "@/features/agent/switches/ToolDetails.tsx";
import { ConnectionsSection } from "@/features/settings/connections/ConnectionsSection.tsx";
import { PlacePath } from "@/features/settings/connections/PlacePath.tsx";
import { ServicesSection } from "@/features/settings/connections/ServicesSection.tsx";
import { useOnClaudeCode } from "@/state/settings/mode.ts";
import { useToolCatalog } from "./tool-catalog.ts";

export function McpPage() {
  return (
    <div className="flex flex-col gap-10 py-2">
      {useOnClaudeCode() ? <ConnectionsSection /> : null}
      <OwnServers />
    </div>
  );
}

function OwnServers() {
  const { catalog, error, reload, put, groups, isOn } = useToolCatalog();
  const onClaudeCode = useOnClaudeCode();
  const servers = groups.filter((group) => group.server !== undefined);
  const own = servers.filter((group) => group.plugin === undefined);
  // On Claude Code those of plugins are its own to start.
  const plugins = onClaudeCode
    ? []
    : servers.filter((group) => group.plugin !== undefined);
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
        {...(tools.length === 0 || server.plugin !== undefined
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
    <>
      <ErrorLine className="px-2">{error}</ErrorLine>
      <Section
        title="Workstation"
        badge={<PlacePath path="~/Workstation/mcp" />}
        info="Yours, for both programs: one file each. Ask an agent to find one. A server runs after your yes to its file."
        actions={
          <IconButton label="Look again" onClick={() => void reload()}>
            <RefreshCwIcon />
          </IconButton>
        }
      >
        {catalog !== undefined && own.length === 0 ? (
          <p className="px-2 text-xs text-muted-foreground">None yet.</p>
        ) : null}
        <div className="flex flex-col">{own.map(row)}</div>
      </Section>
      {plugins.length === 0 ? null : (
        <Section
          title="From plugins"
          info="On and off with their plugin. Each runs after your yes to it."
        >
          <div className="flex flex-col">{plugins.map(row)}</div>
        </Section>
      )}
      {onClaudeCode ? null : (
        <ServicesSection onChanged={() => void reload()} />
      )}
    </>
  );
}
