// Preferences › Tools: every tool Core offers, by group, each with a switch for whether it is on for the whole machine.
// That is the default every project and conversation inherits until it sets its own. Groups fold; a tool row is its name
// and its switch, and opens to the description the model gets (editable, the owner's own replaces it everywhere), the
// JSON schema of its arguments, how Durable runs it, and its code (read-only). A three-way view toggle sets what the
// closed row shows and which block opens first: names, names with descriptions, or the code first.
import type {
  ToolCatalog,
  ToolGroup,
  ToolInfo,
  ToolRule,
  ToolSourceFile,
} from "@workstation/protocol";
import {
  Chip,
  ControlButton,
  FilterBox,
  FoldGroup,
  FoldRow,
  IconChoice,
  PageBar,
  ReadBlock,
} from "@workstation/ui";
import {
  AlignLeftIcon,
  CodeIcon,
  FolderXIcon,
  ListIcon,
  XIcon,
} from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { toolGroupIcon } from "@/features/setup/tool-icons.ts";
import { ToolDescription } from "./ToolDescriptions.tsx";
import { ToolRules } from "./ToolRules.tsx";

type View = "names" | "descriptions" | "code";
const VIEW_KEY = "workstation.tools-view";
const storedView = (): View => {
  const value = localStorage.getItem(VIEW_KEY);
  return value === "descriptions" || value === "code" ? value : "names";
};

export function ToolsPage() {
  const [catalog, setCatalog] = useState<ToolCatalog>();
  const [error, setError] = useState<string>();

  useEffect(() => {
    void fetch("/api/tools")
      .then((response) => (response.ok ? response.json() : undefined))
      .then((body: ToolCatalog | undefined) => setCatalog(body))
      .catch(() => setError("Core did not answer. Is it running?"));
  }, []);

  const put = useCallback(async (path: string, body: unknown) => {
    setError(undefined);
    const response = await fetch(path, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }).catch(() => undefined);
    if (!response?.ok) return setError("The change could not be saved.");
    // The answer leaves out schemas and origins: keep those from the first read.
    const next = (await response.json()) as ToolCatalog;
    setCatalog((current) =>
      current === undefined
        ? next
        : {
            ...current,
            defaults: next.defaults,
            descriptions: next.descriptions,
            rules: next.rules ?? {},
          },
    );
  }, []);

  const [view, setViewState] = useState<View>(storedView);
  const [filter, setFilter] = useState("");
  const setView = (next: View) => {
    setViewState(next);
    localStorage.setItem(VIEW_KEY, next);
  };
  const needle = filter.trim().toLowerCase();
  const groups = (catalog?.groups ?? [])
    .filter((group) => group.scope === undefined)
    .map((group) => ({
      group,
      tools: group.tools.filter(
        (tool) =>
          needle === "" ||
          tool.name.toLowerCase().includes(needle) ||
          tool.label.toLowerCase().includes(needle),
      ),
    }))
    .filter(({ tools }) => tools.length > 0);

  return (
    <div className="flex flex-col py-2">
      <PageBar>
        <FilterBox value={filter} onChange={setFilter} label="Filter tools" />
        <IconChoice
          label="What a tool row shows"
          value={view}
          onChange={setView}
          options={[
            { value: "names", label: "Names only", icon: <ListIcon /> },
            {
              value: "descriptions",
              label: "Names with descriptions",
              icon: <AlignLeftIcon />,
            },
            {
              value: "code",
              label: "Code and schema first",
              icon: <CodeIcon />,
            },
          ]}
        />
      </PageBar>
      {error === undefined ? null : (
        <p role="alert" className="px-2 text-xs text-destructive">
          {error}
        </p>
      )}
      {catalog === undefined
        ? null
        : groups.map(({ group, tools }) => {
            const Icon = toolGroupIcon(group.id);
            const isOn = (tool: ToolInfo) =>
              (catalog.defaults[tool.name] ?? tool.enabledByDefault) === true;
            return (
              <FoldGroup
                key={group.id}
                id={`tools:${group.id}`}
                title={group.name}
                icon={<Icon />}
                hint={`${group.description}${group.needsFolder ? " Needs a project folder." : ""}`}
                on={group.tools.filter(isOn).length}
                of={group.tools.length}
                switchLabel={`All ${group.name} tools on the machine`}
                onToggle={(checked) =>
                  void put("/api/tools", {
                    tools: Object.fromEntries(
                      group.tools.map((tool) => [tool.name, checked]),
                    ),
                  })
                }
              >
                {tools.map((tool) => (
                  <ToolRow
                    key={tool.name}
                    group={group}
                    tool={tool}
                    view={view}
                    on={isOn(tool)}
                    onSwitch={(on) =>
                      put("/api/tools", { tools: { [tool.name]: on } })
                    }
                    own={catalog.descriptions[tool.name]}
                    onDescription={(text) =>
                      put("/api/tools/descriptions", {
                        descriptions: { [tool.name]: text },
                      })
                    }
                    rule={catalog.rules?.[tool.name]}
                    onRule={(rule) =>
                      put("/api/tools/rules", { rules: { [tool.name]: rule } })
                    }
                  />
                ))}
              </FoldGroup>
            );
          })}
    </div>
  );
}

function ToolRow({
  group,
  tool,
  view,
  on,
  onSwitch,
  own,
  onDescription,
  rule,
  onRule,
}: {
  group: ToolGroup;
  tool: ToolInfo;
  view: View;
  on: boolean;
  onSwitch: (on: boolean) => Promise<void>;
  own: string | undefined;
  onDescription: (text: string | null) => Promise<void>;
  rule: ToolRule | undefined;
  onRule: (rule: ToolRule | null) => Promise<void>;
}) {
  const code = view === "code";
  const blocks = {
    description: (
      <Detail key="description" title="Description the model gets">
        <ToolDescription tool={tool} own={own} onSave={onDescription} inline />
      </Detail>
    ),
    schema: (
      <Detail key="schema" title="Arguments (JSON schema)">
        <ReadBlock
          label={`${tool.name} schema`}
          text={JSON.stringify(tool.parameters ?? {}, null, 2)}
        />
      </Detail>
    ),
    rules: <ToolRules key="rules" tool={tool} rule={rule} onChange={onRule} />,
    code: <Source key="code" group={group} tool={tool} auto={code} />,
  };
  return (
    <FoldRow
      indent={1}
      title={tool.label}
      titleClassName="w-44 shrink-0"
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
      label={`${tool.label} details`}
      muted={!on}
      status={
        <>
          {own === undefined ? null : (
            <Chip tone="accent">Description edited</Chip>
          )}
          {rule === undefined ? null : <Chip tone="accent">Rules changed</Chip>}
          {group.needsFolder ? (
            <span
              title="Needs a project folder"
              className="text-muted-foreground"
            >
              <FolderXIcon className="size-3.5" />
            </span>
          ) : null}
        </>
      }
      switchProps={{
        checked: on,
        onChange: (checked) => void onSwitch(checked),
        label: `${tool.label} on the machine`,
      }}
    >
      {code
        ? [blocks.schema, blocks.code, blocks.description, blocks.rules]
        : [blocks.description, blocks.schema, blocks.rules, blocks.code]}
    </FoldRow>
  );
}

function Detail({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-1">
      <h3 className="text-xs font-semibold text-foreground/80">{title}</h3>
      {children}
    </div>
  );
}

/** Where the code is; its text is read once the row asks for it (at once in the code view), read-only. */
function Source({
  group,
  tool,
  auto,
}: {
  group: ToolGroup;
  tool: ToolInfo;
  auto: boolean;
}) {
  const [file, setFile] = useState<ToolSourceFile>();
  const [error, setError] = useState<string>();
  const origin = tool.origin;
  const hasFile = origin?.file !== undefined;
  // biome-ignore lint/correctness/useExhaustiveDependencies: read once when the view asks for it
  useEffect(() => {
    if (!auto || !hasFile || file !== undefined) return;
    void fetch(`/api/tools/source?name=${encodeURIComponent(tool.name)}`)
      .then((response) => (response.ok ? response.json() : undefined))
      .then((body: ToolSourceFile | undefined) => {
        if (body === undefined) setError("Core cannot show this tool's code.");
        else setFile(body);
      })
      .catch(() => setError("Core cannot show this tool's code."));
  }, [auto, hasFile, tool.name]);
  const show = async () => {
    if (file !== undefined) return setFile(undefined);
    setError(undefined);
    const response = await fetch(
      `/api/tools/source?name=${encodeURIComponent(tool.name)}`,
    ).catch(() => undefined);
    if (response?.ok) setFile((await response.json()) as ToolSourceFile);
    else setError("Core cannot show this tool's code.");
  };
  return (
    <Detail title="Code">
      <div className="flex items-center gap-2 text-xs">
        <span className="min-w-0 flex-1 truncate" title={origin?.file}>
          {origin?.source ?? group.kind}
          {origin?.file === undefined ? "" : ` · ${origin.file}`}
        </span>
        {hasFile ? (
          <ControlButton
            label={file === undefined ? "Show the code" : "Hide the code"}
            onClick={() => void show()}
          >
            {file === undefined ? <CodeIcon /> : <XIcon />}
          </ControlButton>
        ) : null}
      </div>
      {error === undefined ? null : (
        <p className="text-xs text-destructive">{error}</p>
      )}
      {file === undefined ? null : (
        <ReadBlock label={`${tool.name} code`} text={file.text} />
      )}
    </Detail>
  );
}
