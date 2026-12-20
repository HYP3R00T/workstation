// The global coordinator's tools, on its own Preferences page: every tool it can have, in the Tools page's groups, each
// with a switch for this conversation alone. The admin tools (the coordinator's own) are on by default; the rest follow
// the machine's switches on the Tools page until one is set here. A tool that cannot run here, such as the file tools
// in a conversation with no folder, says so on its row. A project's coordinator has the admin and delegation tools for
// its project only, and other conversations can switch the admin tools on for themselves, off by default.
import type { ConversationSetup, ToolCatalog } from "@workstation/protocol";
import {
  Badge,
  CodeBlock,
  CodeBlockActions,
  CodeBlockContent,
  CodeBlockCopyButton,
  Hint,
  ListRow,
  onePerPath,
  Section,
  SwitchGroup,
  ToggleGroup,
  ToggleGroupItem,
} from "@workstation/ui";
import { AlignLeftIcon, CodeIcon, FolderXIcon, ListIcon } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { AppFolders } from "@/components/AppFolders.tsx";
import { toolGroupIcon } from "@/features/setup/tool-icons.ts";
import { call } from "@/lib/api.ts";

type View = "names" | "descriptions" | "code";
const VIEW_KEY = "workstation.athena-tools-view";
const storedView = (): View => {
  const value = localStorage.getItem(VIEW_KEY);
  return value === "descriptions" || value === "code" ? value : "names";
};

export function AthenaTools({ name }: { name: string }) {
  const [catalog, setCatalog] = useState<ToolCatalog>();
  const [coordinator, setCoordinator] = useState<number>();
  const [setup, setSetup] = useState<ConversationSetup>();
  const [error, setError] = useState<string>();
  const [folders, setFolders] = useState<{ path: string; exists: boolean }[]>(
    [],
  );
  const changeFolders = async (body: { add?: string; remove?: string }) => {
    const response = await fetch("/api/workspace-folders", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }).catch(() => undefined);
    if (response === undefined) return "Could not reach Core.";
    const result = (await response.json().catch(() => ({}))) as {
      folders?: { path: string; exists: boolean }[];
      error?: string;
    };
    if (!response.ok) return result.error ?? "The folder was not changed.";
    setFolders(result.folders ?? []);
    if (coordinator !== undefined) void load(coordinator);
    return undefined;
  };
  const [view, setViewState] = useState<View>(storedView);
  const setView = (next: View) => {
    setViewState(next);
    localStorage.setItem(VIEW_KEY, next);
  };
  const load = useCallback(async (id: number) => {
    const response = await fetch(`/api/conversations/${id}/setup`).catch(
      () => undefined,
    );
    if (response?.ok) setSetup((await response.json()) as ConversationSetup);
  }, []);
  useEffect(() => {
    void fetch("/api/workspace-folders")
      .then((response) => (response.ok ? response.json() : undefined))
      .then((body: { folders: typeof folders } | undefined) =>
        setFolders(body?.folders ?? []),
      );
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
  if (setup === undefined || coordinator === undefined) return null;
  const set = (tools: Record<string, boolean>) => {
    setError(undefined);
    void call("PUT", `/api/conversations/${coordinator}/tools`, {
      tools,
    }).then((failed) => {
      if (failed !== undefined) setError(failed);
      else void load(coordinator);
    });
  };
  const all = setup.groups.flatMap((group) => group.tools);
  const details = (toolName: string) =>
    catalog?.groups
      .flatMap((group) => group.tools)
      .find((tool) => tool.name === toolName);
  return (
    <>
      <Section foldId="athena-workspace" title="Workspace folders">
        <AppFolders
          folders={folders.map((folder) => ({
            path: folder.path,
            exists: folder.exists,
          }))}
          onAdd={onePerPath((path) => changeFolders({ add: path }))}
          onRemove={(path) => void changeFolders({ remove: path })}
        />
      </Section>
      <Section
        title="Tools"
        count={`${all.filter((tool) => tool.enabled).length} of ${all.length} on`}
        countLabel={`${name}'s tools that are switched on`}
        actions={
          <ToggleGroup
            variant="segmented"
            aria-label="What a tool row shows"
            value={[view]}
            onValueChange={(next) => {
              if (next[0] !== undefined) setView(next[0]);
            }}
          >
            {[
              { value: "names", label: "Names only", icon: <ListIcon /> },
              {
                value: "descriptions",
                label: "Names with descriptions",
                icon: <AlignLeftIcon />,
              },
              {
                value: "code",
                label: "Argument schema first",
                icon: <CodeIcon />,
              },
            ].map((option) => (
              <Hint
                key={option.value}
                label={option.label}
                render={
                  <ToggleGroupItem
                    value={option.value}
                    aria-label={option.label}
                  />
                }
              >
                {option.icon}
              </Hint>
            ))}
          </ToggleGroup>
        }
      >
        {setup.groups.map((group) => {
          const Icon = toolGroupIcon(group.id);
          return (
            <SwitchGroup
              key={group.id}
              id={`athena-tools:${group.id}`}
              title={group.name}
              icon={<Icon />}
              hint={group.description}
              on={group.tools.filter((tool) => tool.enabled).length}
              of={group.tools.length}
              switchLabel={`All ${group.name} tools for ${name}`}
              onToggle={(checked) =>
                set(
                  Object.fromEntries(
                    group.tools.map((tool) => [tool.name, checked]),
                  ),
                )
              }
            >
              {group.tools.map((tool) => {
                const info = details(tool.name);
                const schema = (
                  <CodeBlock
                    key="schema"
                    size="sm"
                    aria-label={`${tool.name} schema`}
                  >
                    <CodeBlockActions>
                      <CodeBlockCopyButton
                        value={JSON.stringify(info?.parameters ?? {}, null, 2)}
                        aria-label={`Copy ${tool.name} schema`}
                      />
                    </CodeBlockActions>
                    <CodeBlockContent wrap className="max-h-80 text-xs">
                      {JSON.stringify(info?.parameters ?? {}, null, 2)}
                    </CodeBlockContent>
                  </CodeBlock>
                );
                const description = (
                  <p key="description" className="text-xs text-foreground/80">
                    {tool.description}
                  </p>
                );
                return (
                  <ListRow
                    key={tool.name}
                    indent={1}
                    title={tool.label}
                    titleClassName="w-44 shrink-0"
                    label={`${tool.label} details`}
                    muted={!tool.enabled}
                    meta={
                      view === "descriptions" ? (
                        <span className="font-sans">
                          <span className="font-mono">{tool.name}</span>
                          <span className="px-2">·</span>
                          {tool.description}
                        </span>
                      ) : (
                        tool.name
                      )
                    }
                    status={
                      tool.unavailable === undefined ? undefined : (
                        <Hint
                          label={tool.unavailable}
                          render={<Badge variant="secondary" />}
                        >
                          <FolderXIcon className="mr-1 size-3" />
                          Cannot run here
                        </Hint>
                      )
                    }
                    switchProps={{
                      checked: tool.enabled,
                      onChange: (checked) => set({ [tool.name]: checked }),
                      label: `${tool.label} for ${name}`,
                    }}
                  >
                    {view === "code"
                      ? [schema, description]
                      : [description, schema]}
                  </ListRow>
                );
              })}
            </SwitchGroup>
          );
        })}
        {error === undefined ? null : (
          <p role="alert" className="px-2 text-xs text-destructive">
            {error}
          </p>
        )}
      </Section>
    </>
  );
}
