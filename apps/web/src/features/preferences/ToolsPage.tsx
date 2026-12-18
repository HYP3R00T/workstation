// Preferences › Tools: every tool Core offers, by group, each with a switch for whether it is on for the whole machine.
// That is the default every project and conversation inherits until it sets its own. Groups fold; a tool row is its name
// and its switch, and opens to the description the model gets (editable, the owner's own replaces it everywhere), the
// JSON schema of its arguments, how Durable runs it, and its code (read-only). A three-way view toggle sets what the
// closed row shows and which block opens first: names, names with descriptions, or the code first.
import type {
  ToolCatalog,
  ToolGroup,
  ToolInfo,
  ToolSourceFile,
} from "@workstation/protocol";
import {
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
  TerminalSquareIcon,
  XIcon,
} from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { toolGroupIcon } from "@/features/setup/tool-icons.ts";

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
      {needle === "" ? <CommandLine /> : null}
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
}: {
  group: ToolGroup;
  tool: ToolInfo;
  view: View;
  on: boolean;
  onSwitch: (on: boolean) => Promise<void>;
}) {
  const code = view === "code";
  const blocks = {
    description: (
      <Detail key="description" title="What it does">
        <p className="text-xs leading-relaxed">{tool.description}</p>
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
        group.needsFolder ? (
          <span
            title="Needs a project folder"
            className="text-muted-foreground"
          >
            <FolderXIcon className="size-3.5" />
          </span>
        ) : undefined
      }
      switchProps={{
        checked: on,
        onChange: (checked) => void onSwitch(checked),
        label: `${tool.label} on the machine`,
      }}
    >
      {code
        ? [blocks.schema, blocks.code, blocks.description]
        : [blocks.description, blocks.schema, blocks.code]}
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

type FoundCommand = { name: string; for: string; path?: string };

/** The programs on this machine an agent's shell can find, read once from Core when the page opens. */
function CommandLine() {
  const [commands, setCommands] = useState<FoundCommand[]>();
  useEffect(() => {
    void fetch("/api/machine/commands")
      .then((response) => (response.ok ? response.json() : undefined))
      .then((body: { commands: FoundCommand[] } | undefined) =>
        setCommands(body?.commands),
      )
      .catch(() => undefined);
  }, []);
  if (commands === undefined) return null;
  const found = commands.filter((command) => command.path !== undefined);
  return (
    <section
      aria-label="Command line"
      className="flex flex-col gap-1 px-2 pb-4"
    >
      <div className="flex items-center gap-2.5 py-1.5">
        <TerminalSquareIcon className="size-4 text-muted-foreground" />
        <h3 className="text-sm font-medium">Command line</h3>
        <span className="text-xs text-muted-foreground tabular-nums">
          {found.length} of {commands.length} found
        </span>
      </div>
      <p className="pl-6.5 text-xs text-muted-foreground">
        Programs on this machine an agent's bash can run, found on Core's PATH.
        Install one and it is there from the next command.
      </p>
      <ul className="grid gap-x-6 gap-y-0.5 py-1 pr-2 pl-6.5 sm:grid-cols-2 xl:grid-cols-3">
        {commands.map((command) => (
          <li
            key={command.name}
            title={command.path ?? "Not found on the PATH"}
            className="flex min-w-0 items-center gap-2 py-1 text-sm"
          >
            <span
              className={
                command.path === undefined
                  ? "size-1.5 shrink-0 rounded-full bg-muted-foreground/30"
                  : "size-1.5 shrink-0 rounded-full bg-success"
              }
            />
            <span
              className={
                command.path === undefined
                  ? "font-mono text-muted-foreground"
                  : "font-mono"
              }
            >
              {command.name}
            </span>
            <span className="truncate text-xs text-muted-foreground">
              {command.path === undefined ? "not found" : command.for}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
