// The global coordinator's folders and tools, on its own Preferences page. Every tool it can have is listed, each with a
// switch for this conversation alone: the admin tools (the coordinator's own) are on by default, the file and shell
// tools and notes start off, and the rest follow the machine's switches on the Tools page. A tool that cannot run here,
// such as the file tools in a conversation with no folder, says so on its row.
import type { ConversationSetup, ToolCatalog } from "@workstation/protocol";
import { Badge, ErrorLine, Hint, onePerPath, Section } from "@workstation/ui";
import { FolderXIcon } from "lucide-react";
import { useState } from "react";
import { AppFolders } from "@/components/AppFolders.tsx";
import { toolItems } from "@/features/agent/switches/groups.tsx";
import { SwitchList } from "@/features/agent/switches/SwitchList.tsx";
import {
  type SwitchChange,
  setSwitches,
} from "@/features/agent/switches/switches.ts";
import { ToolDetails } from "@/features/agent/switches/ToolDetails.tsx";
import { call } from "@/lib/api.ts";
import { useFetched } from "@/lib/use-fetched.ts";

export function AthenaTools({
  name,
  onChange,
}: {
  name: string;
  /** After a switch is saved, for whatever shows what she receives. */
  onChange?: () => void;
}) {
  const [error, setError] = useState<string>();
  const folders = useFetched<{ folders: { path: string; exists: boolean }[] }>(
    "/api/workspace-folders",
  );
  const catalog = useFetched<ToolCatalog>("/api/tools").value;
  const coordinator = useFetched<{ coordinator: number }>("/api/workspace")
    .value?.coordinator;
  const setup = useFetched<ConversationSetup>(
    coordinator === undefined
      ? undefined
      : `/api/conversations/${coordinator}/setup`,
  );
  if (setup.value === undefined || coordinator === undefined) return null;
  const changeFolders = async (body: { add?: string; remove?: string }) => {
    const problem = await call("PUT", "/api/workspace-folders", body);
    folders.reload();
    setup.reload();
    return problem;
  };
  const change = async (tools: SwitchChange) => {
    const problem = await setSwitches(
      { at: "conversation", id: coordinator },
      "tools",
      tools,
    );
    setError(problem);
    setup.reload();
    if (problem === undefined) onChange?.();
  };
  const { groups } = setup.value;
  const all = groups.flatMap((group) => group.tools);
  /** The tool with its arguments, which a conversation's setup leaves out. */
  const details = new Map(
    catalog?.groups.flatMap((group) =>
      group.tools.map(({ origin: _origin, ...tool }) => [tool.name, tool]),
    ),
  );
  return (
    <>
      <Section foldId="athena-workspace" title="Workspace folders">
        <AppFolders
          folders={folders.value?.folders ?? []}
          onAdd={onePerPath((path) => changeFolders({ add: path }))}
          onRemove={(path) => void changeFolders({ remove: path })}
        />
      </Section>
      <Section
        foldId="athena-tools"
        title="Tools"
        info="Open a tool to see what it does and its arguments."
        count={`${all.filter((tool) => tool.enabled).length}/${all.length}`}
        countLabel={`${name}'s tools that are switched on`}
      >
        <SwitchList
          id="athena-tools"
          noun="tools"
          where={` for ${name}`}
          groups={toolItems(groups, (tool) => ({
            on: tool.enabled,
            switchLabel: `${tool.label} for ${name}`,
            row: {
              titleClassName: "w-44 shrink-0",
              label: `${tool.label} details`,
              muted: !tool.enabled,
              meta: tool.name,
              status:
                tool.unavailable === undefined ? undefined : (
                  <Hint
                    label={tool.unavailable}
                    render={<Badge variant="secondary" />}
                  >
                    <FolderXIcon className="mr-1 size-3" />
                    Cannot run here
                  </Hint>
                ),
              children: <ToolDetails tool={details.get(tool.name) ?? tool} />,
            },
          }))}
          onChange={(values) => void change(values)}
        />
        <ErrorLine className="px-2">{error}</ErrorLine>
      </Section>
    </>
  );
}
