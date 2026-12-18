// Preferences › Tools: the programs an agent's bash can find and rtk's shorter output; every tool Core offers, by group, each with a switch for whether it is on for the whole machine.
// That is the default every project and conversation inherits until it sets its own. Groups fold; a tool row is its name
// and its switch, and opens to the description the model gets (editable, the owner's own replaces it everywhere), the
// JSON schema of its arguments, how Durable runs it, and its code (read-only). A three-way view toggle sets what the
// closed row shows and which block opens first: names, names with descriptions, or the code first. Below the groups:
// the web tools, code mode's settings, image generation (coming), and the limits Durable fixes.
import type {
  ToolCatalog,
  ToolGroup,
  ToolInfo,
  ToolSourceFile,
} from "@workstation/protocol";
import {
  Button,
  ComingSoonBadge,
  ComingSoonRow,
  ControlButton,
  FilterBox,
  FoldGroup,
  FoldRow,
  IconChoice,
  PageBar,
  ReadBlock,
  SettingSelect,
  SettingsGroup,
  SettingsRow,
  SettingsSection,
  Switch,
} from "@workstation/ui";
import {
  AlignLeftIcon,
  CodeIcon,
  FolderXIcon,
  ListIcon,
  RefreshCwIcon,
  TerminalSquareIcon,
  XIcon,
} from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { toolGroupIcon } from "@/features/setup/tool-icons.ts";
import { useFetched } from "@/lib/use-fetched.ts";
import { DeclaredRows, Fact } from "./rows.tsx";

type RtkStatus = { found: boolean; version?: string; problem?: string };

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
      {needle === "" ? (
        <>
          <CommandLine />
          <ShortOutput />
        </>
      ) : null}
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
      {needle === "" ? (
        <div className="flex flex-col gap-10 px-2 pt-8">
          <WebSection />
          <CodeModeSection
            catalog={catalog}
            onSwitch={(on) => put("/api/tools", { tools: { [CODEMODE]: on } })}
          />
          <ImageSection />
          <SettingsSection
            title="Fixed by Durable"
            line="How every tool's results are kept in bounds; these cannot be changed."
          >
            <SettingsGroup>
              <Fact title="Fit images">
                Shrinks or converts every image a tool returns to what the model
                accepts. Always on: an image the provider rejects would fail
                every later request.
              </Fact>
              <Fact title="Tool output">
                Each tool result is cut at 50 KB or 2,000 lines; commands keep
                the end, code mode keeps up to 4 MB.
              </Fact>
            </SettingsGroup>
          </SettingsSection>
        </div>
      ) : null}
    </div>
  );
}

const CODEMODE = "codemode";

/** Shorter command output through rtk: whether it is installed, and the switch, shown when it is. */
function ShortOutput() {
  const { value: rtk, reload } = useFetched<RtkStatus>("/api/tools/rtk");
  const [checking, setChecking] = useState(false);
  const recheck = async () => {
    setChecking(true);
    await fetch("/api/tools/rtk?refresh=1").catch(() => undefined);
    reload();
    setChecking(false);
  };
  if (rtk === undefined) return null;
  return (
    <SettingsGroup className="mx-2 mb-4">
      {rtk.found ? (
        <DeclaredRows keys={["tools.shortOutput"]} />
      ) : (
        <Fact
          title="Shorter command output"
          action={
            <ControlButton
              label="Look again"
              disabled={checking}
              onClick={() => void recheck()}
            >
              <RefreshCwIcon
                className={checking ? "animate-spin" : undefined}
              />
            </ControlButton>
          }
        >
          {rtk.problem === undefined ? (
            <>
              rtk trims test runs, logs and listings before the agent reads
              them. It is not on Core's PATH. Install it, for example with{" "}
              <code className="font-mono">mise use -g rtk</code>, then look
              again.
            </>
          ) : (
            `rtk is there but does not run: ${rtk.problem}`
          )}
        </Fact>
      )}
    </SettingsGroup>
  );
}

function WebSection() {
  return (
    <SettingsSection
      title="Web"
      line="web_fetch and web_search, for when the Web group is on."
    >
      <SettingsGroup>
        <Fact
          title="Search"
          action={
            <span className="text-xs text-muted-foreground">DuckDuckGo</span>
          }
        >
          web_search asks DuckDuckGo; web_fetch reads one page as text.
        </Fact>
        <ComingSoonRow
          label="Allowed and blocked sites"
          hint="Sites the web tools may or may not open. Later also for a headless browser tool."
          preview={
            <Button variant="outline" size="sm">
              Edit list
            </Button>
          }
        />
      </SettingsGroup>
    </SettingsSection>
  );
}

/** Code mode: on in new conversations, and the limits of each script. */
function CodeModeSection({
  catalog,
  onSwitch,
}: {
  catalog: ToolCatalog | undefined;
  onSwitch: (on: boolean) => Promise<void>;
}) {
  const tool = catalog?.groups
    .find((group) => group.id === CODEMODE)
    ?.tools.find((item) => item.name === CODEMODE);
  return (
    <SettingsSection
      title="Code mode"
      line="Agents write a short script that calls several tools at once, instead of one call per step."
    >
      <SettingsGroup>
        {tool === undefined || catalog === undefined ? null : (
          <SettingsRow
            label="On in new conversations"
            hint="A conversation's menu can change this for it alone."
          >
            <Switch
              aria-label="Code mode in new conversations"
              checked={catalog.defaults[CODEMODE] ?? tool.enabledByDefault}
              onCheckedChange={(checked) => void onSwitch(checked)}
            />
          </SettingsRow>
        )}
        <DeclaredRows keys={["codemode.memoryLimit", "codemode.timeout"]} />
      </SettingsGroup>
    </SettingsSection>
  );
}

function ImageSection() {
  return (
    <SettingsSection
      title="Image generation"
      badge={<ComingSoonBadge />}
      line="A generate_image tool on pi's provider interface: a ChatGPT images model on the Codex sign-in, or OpenRouter and Radius."
    >
      <SettingsGroup>
        <ComingSoonRow
          label="Make images with"
          hint="Pictures go into the conversation's outputs folder. On the Codex sign-in it uses your Codex limits."
          preview={
            <SettingSelect
              label="Make images with"
              value="codex"
              items={[
                { value: "codex", label: "ChatGPT images, Codex sign-in" },
              ]}
              onChange={() => undefined}
            />
          }
        />
      </SettingsGroup>
    </SettingsSection>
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
