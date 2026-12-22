// Preferences › Tools: the programs an agent's bash can find and rtk's shorter output; every tool Core offers, by group, each with a switch for whether it is on for the whole machine.
// That is the default every project and conversation inherits until it sets its own. Groups fold; a tool row is its name
// and its switch, and opens to the description the model gets, the JSON schema of its arguments, and its code
// (read-only). Below the groups:
// the web tools, code mode's settings, the image and decision models, and the limits Durable fixes.
import type {
  ExtraModelKind,
  ExtraModels,
  ToolCatalog,
  ToolGroup,
  ToolInfo,
  ToolSourceFile,
} from "@workstation/protocol";
import { settingDefinition } from "@workstation/protocol/settings";
import {
  Button,
  CodeBlock,
  CodeBlockActions,
  CodeBlockContent,
  CodeBlockCopyButton,
  ComingSoonRow,
  FilterBox,
  Hint,
  IconButton,
  ListRow,
  Section,
  SettingSelect,
  SettingsGroup,
  SettingsRow,
  StatusDot,
  Switch,
  SwitchGroup,
} from "@workstation/ui";
import {
  CodeIcon,
  FolderXIcon,
  RefreshCwIcon,
  TerminalSquareIcon,
  XIcon,
} from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { toolGroupIcon } from "@/features/setup/tool-icons.ts";
import { useFetched } from "@/lib/use-fetched.ts";
import { DeclaredRows, Fact } from "./rows.tsx";
import { usePreferences } from "./use-preferences.tsx";

type RtkStatus = { found: boolean; version?: string; problem?: string };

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

  const [filter, setFilter] = useState("");
  const needle = filter.trim().toLowerCase();
  const allGroups = (catalog?.groups ?? []).filter(
    (group) => group.scope === undefined,
  );
  const allTools = allGroups.flatMap((group) => group.tools);
  const isOn = (tool: ToolInfo) =>
    (catalog?.defaults[tool.name] ?? tool.enabledByDefault) === true;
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
      <div className="flex h-9 items-center justify-end gap-1 pb-1">
        <FilterBox label="Filter tools" value={filter} onChange={setFilter} />
      </div>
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
      {catalog === undefined ? null : (
        <Section
          foldId="tools-list"
          title="Tools"
          info="Each is on or off for the whole machine until a project or conversation sets its own. Open a tool to see what it does."
          count={`${allTools.filter(isOn).length}/${allTools.length}`}
          countLabel="tools switched on for the machine"
          className="px-2 pt-6"
        >
          {groups.map(({ group, tools }) => {
            const Icon = toolGroupIcon(group.id);
            return (
              <SwitchGroup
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
                    on={isOn(tool)}
                    onSwitch={(on) =>
                      put("/api/tools", { tools: { [tool.name]: on } })
                    }
                  />
                ))}
              </SwitchGroup>
            );
          })}
        </Section>
      )}
      {needle === "" ? (
        <div className="flex flex-col gap-10 px-2 pt-8">
          <WebSection />
          <CodeModeSection
            catalog={catalog}
            onSwitch={(on) => put("/api/tools", { tools: { [CODEMODE]: on } })}
          />
          <ExtraModelsSection />
          <Section
            title="Fixed by Durable"
            info="How every tool's results are kept in bounds; these cannot be changed."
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
          </Section>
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
            <IconButton
              label="Look again"
              disabled={checking}
              busy={checking}
              onClick={() => void recheck()}
            >
              <RefreshCwIcon />
            </IconButton>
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
    <Section
      title="Web"
      info="web_fetch and web_search, for when the Web group is on."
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
          info="Sites the web tools may or may not open. Later also for a headless browser tool."
          preview={
            <Button variant="outline" size="sm">
              Edit list
            </Button>
          }
        />
      </SettingsGroup>
    </Section>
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
    <Section
      title="Code mode"
      info="Agents write a short script that calls several tools at once, instead of one call per step."
    >
      <SettingsGroup>
        {tool === undefined || catalog === undefined ? null : (
          <SettingsRow
            label="On in new conversations"
            info="A conversation's menu can change this for it alone."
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
    </Section>
  );
}

/** Which model draws pictures and which makes decisions: neither chats, so they are not in the model picker. */
function ExtraModelsSection() {
  return (
    <Section
      title="Image and decision models"
      info="What generate_image and decide use. They come with some accounts, such as OpenRouter and Radius, and are paid per use."
    >
      <SettingsGroup>
        <ExtraModelRow kind="image" settingKey="tools.imageModel" />
        <ExtraModelRow kind="decision" settingKey="tools.decisionModel" />
      </SettingsGroup>
    </Section>
  );
}

const AUTOMATIC = "__automatic__";

function ExtraModelRow({
  kind,
  settingKey,
}: {
  kind: ExtraModelKind;
  settingKey: "tools.imageModel" | "tools.decisionModel";
}) {
  const preferences = usePreferences();
  const { value: found } = useFetched<ExtraModels>(`/api/extra-models/${kind}`);
  const setting = settingDefinition(settingKey);
  if (found === undefined || setting === undefined) return null;
  const picked = String(preferences.value(settingKey) ?? "");
  // With no account that has such a model there is nothing to choose: say what is needed instead.
  if (found.models.length === 0 && picked === "")
    return <Fact title={setting.title}>{found.missing}.</Fact>;
  const items = [
    {
      value: AUTOMATIC,
      label:
        picked === "" && found.using !== undefined
          ? `Automatic (${found.using.slice(found.using.indexOf("/") + 1)})`
          : "Automatic",
    },
    ...found.models.map((model) => ({
      value: `${model.provider}/${model.id}`,
      label: `${model.name} · ${model.provider}`,
    })),
  ];
  if (picked !== "" && !items.some((item) => item.value === picked))
    items.push({ value: picked, label: `${picked} (not available)` });
  return (
    <SettingsRow
      data-setting={settingKey}
      label={setting.title}
      info={setting.description}
    >
      <SettingSelect
        label={setting.title}
        value={picked === "" ? AUTOMATIC : picked}
        items={items}
        onChange={(next) =>
          void preferences.set(settingKey, next === AUTOMATIC ? null : next)
        }
      />
    </SettingsRow>
  );
}

function ToolRow({
  group,
  tool,
  on,
  onSwitch,
}: {
  group: ToolGroup;
  tool: ToolInfo;
  on: boolean;
  onSwitch: (on: boolean) => Promise<void>;
}) {
  const blocks = {
    description: (
      <Detail key="description" title="What it does">
        <p className="text-xs leading-relaxed">{tool.description}</p>
      </Detail>
    ),
    schema: (
      <Detail key="schema" title="Arguments (JSON schema)">
        <CodeBlock size="sm" aria-label={`${tool.name} schema`}>
          <CodeBlockActions>
            <CodeBlockCopyButton
              value={JSON.stringify(tool.parameters ?? {}, null, 2)}
              aria-label={`Copy ${tool.name} schema`}
            />
          </CodeBlockActions>
          <CodeBlockContent wrap className="max-h-80 text-xs">
            {JSON.stringify(tool.parameters ?? {}, null, 2)}
          </CodeBlockContent>
        </CodeBlock>
      </Detail>
    ),
    code: <Source key="code" group={group} tool={tool} />,
  };
  return (
    <ListRow
      indent={1}
      title={tool.label}
      titleClassName="w-44 shrink-0"
      meta={tool.name}
      label={`${tool.label} details`}
      muted={!on}
      status={
        group.needsFolder ? (
          <Hint
            label="Needs a project folder"
            render={<span className="text-muted-foreground" />}
          >
            <FolderXIcon className="size-3.5" />
          </Hint>
        ) : undefined
      }
      switchProps={{
        checked: on,
        onChange: (checked) => void onSwitch(checked),
        label: `${tool.label} on the machine`,
      }}
    >
      {[blocks.description, blocks.schema, blocks.code]}
    </ListRow>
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

/** Where the code is; its text is read when asked for, read-only. */
function Source({ group, tool }: { group: ToolGroup; tool: ToolInfo }) {
  const [file, setFile] = useState<ToolSourceFile>();
  const [error, setError] = useState<string>();
  const origin = tool.origin;
  const hasFile = origin?.file !== undefined;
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
        <Hint
          label={origin?.file}
          render={<span className="min-w-0 flex-1 truncate" />}
        >
          {origin?.source ?? group.kind}
          {origin?.file === undefined ? "" : ` · ${origin.file}`}
        </Hint>
        {hasFile ? (
          <IconButton
            label={file === undefined ? "Show the code" : "Hide the code"}
            onClick={() => void show()}
          >
            {file === undefined ? <CodeIcon /> : <XIcon />}
          </IconButton>
        ) : null}
      </div>
      {error === undefined ? null : (
        <p className="text-xs text-destructive">{error}</p>
      )}
      {file === undefined ? null : (
        <CodeBlock size="sm" aria-label={`${tool.name} code`}>
          <CodeBlockActions>
            <CodeBlockCopyButton
              value={file.text}
              aria-label={`Copy ${tool.name} code`}
            />
          </CodeBlockActions>
          <CodeBlockContent wrap className="max-h-80 text-xs">
            {file.text}
          </CodeBlockContent>
        </CodeBlock>
      )}
    </Detail>
  );
}

type FoundCommand = { name: string; for: string; path?: string };

/**
 * The programs on this machine an agent's shell can find, read from Core when the page opens and again each time
 * the window comes back into view, so a program installed in a terminal meanwhile shows without a reload.
 */
function CommandLine() {
  const [commands, setCommands] = useState<FoundCommand[]>();
  useEffect(() => {
    const read = () => {
      if (document.visibilityState !== "visible") return;
      void fetch("/api/machine/commands")
        .then((response) => (response.ok ? response.json() : undefined))
        .then((body: { commands: FoundCommand[] } | undefined) => {
          if (body !== undefined) setCommands(body.commands);
        })
        .catch(() => undefined);
    };
    read();
    window.addEventListener("focus", read);
    document.addEventListener("visibilitychange", read);
    return () => {
      window.removeEventListener("focus", read);
      document.removeEventListener("visibilitychange", read);
    };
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
          <Hint
            key={command.name}
            label={command.path ?? "Not found on the PATH"}
            render={
              <li className="flex min-w-0 items-center gap-2 py-1 text-sm" />
            }
          >
            <StatusDot
              tone={command.path === undefined ? "quiet" : "success"}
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
          </Hint>
        ))}
      </ul>
    </section>
  );
}
