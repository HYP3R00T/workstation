// Preferences › Tools: the programs an agent's bash can find and rtk's shorter output; every tool Core offers, by group, each with a switch for whether it is on for the whole machine.
// That is the default every project and conversation inherits until it sets its own. Groups fold; a tool row is its name
// and its switch, and opens to the description the model gets, the JSON schema of its arguments, and its code
// (read-only). Below the groups:
// the web tools, code mode's settings, the image and decision models, and the limits Durable fixes.

import type {
  BackgroundModel,
  ExtraModelKind,
  ExtraModels,
  SecretInfo,
  ToolCatalog,
  ToolGroup,
  ToolInfo,
} from "@workstation/protocol";
import { mayRun, onByDefault } from "@workstation/protocol";
import { settingDefinition } from "@workstation/protocol/settings";
import {
  Badge,
  ErrorLine,
  FilterBox,
  Hint,
  IconButton,
  Section,
  SettingSelect,
  SettingsGroup,
  SettingsRow,
  StatusDot,
  Switch,
} from "@workstation/ui";
import { RefreshCwIcon, TerminalSquareIcon } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { DeclaredRows, Fact } from "@/components/settings/DeclaredRows.tsx";
import { toolItems } from "@/features/switches/groups.tsx";
import {
  type SwitchItem,
  SwitchList,
} from "@/features/switches/SwitchList.tsx";
import { ToolDetails } from "@/features/switches/ToolDetails.tsx";
import { read, request } from "@/lib/api.ts";
import { useFetched } from "@/lib/use-fetched.ts";
import { usePreferences } from "@/state/preferences.tsx";

type RtkStatus = { found: boolean; version?: string; problem?: string };

export function ToolsPage() {
  const [catalog, setCatalog] = useState<ToolCatalog>();
  const [error, setError] = useState<string>();

  const reload = useCallback(async () => {
    const answer = await request<ToolCatalog>("GET", "/api/tools");
    if (answer.ok) setCatalog(answer.value);
    else setError(answer.problem);
  }, []);
  useEffect(() => void reload(), [reload]);

  const put = useCallback(async (path: string, body: unknown) => {
    setError(undefined);
    const answer = await request<ToolCatalog>("PUT", path, body);
    if (!answer.ok) return setError(answer.problem);
    // The answer leaves out schemas and origins: keep those from the first read.
    const next = answer.value;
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
    // A project's own tools are on the project's page.
    (group) => group.scope === undefined && group.only !== true,
  );
  const isOn = (tool: ToolInfo, group: ToolGroup) =>
    catalog?.defaults[tool.name] ?? onByDefault(tool, group);
  const matches = (item: SwitchItem) =>
    needle === "" ||
    item.name.toLowerCase().includes(needle) ||
    item.label.toLowerCase().includes(needle);
  const items = toolItems(allGroups, (tool, group) => ({
    on: mayRun(tool) && isOn(tool, group),
    fixed: !mayRun(tool),
    switchLabel: `${tool.label} on the machine`,
    row: {
      titleClassName: "w-44 shrink-0",
      meta: tool.name,
      label: `${tool.label} details`,
      muted: !mayRun(tool) || !isOn(tool, group),
      ...(mayRun(tool)
        ? {}
        : { status: <Badge variant="secondary">Waits for you</Badge> }),
      children: <ToolDetails tool={tool} onChanged={() => void reload()} />,
    },
  }));
  const all = items.flatMap((group) => group.items);
  const groups = items
    .map((group) => ({ ...group, shown: group.items.filter(matches) }))
    .filter((group) => group.shown.length > 0);

  return (
    <div className="flex flex-col py-2">
      <div className="flex h-9 items-center justify-end gap-1 pb-1">
        <FilterBox label="Filter tools" value={filter} onChange={setFilter} />
      </div>
      <ErrorLine className="px-2">{error}</ErrorLine>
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
          count={`${all.filter((item) => item.on).length}/${all.length}`}
          countLabel="tools switched on for the machine"
          className="px-2 pt-6"
        >
          <SwitchList
            id="tools"
            noun="tools"
            where=" on the machine"
            groups={groups}
            onChange={(tools) => void put("/api/tools", { tools })}
          />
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
    await read("/api/tools/rtk?refresh=1");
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

/** The secrets that hold a search provider's key, in the order Core asks them. */
const SEARCH_KEYS = { BRAVE_API_KEY: "Brave Search", TAVILY_API_KEY: "Tavily" };

function WebSection() {
  const [saved, setSaved] = useState<string[]>();
  useEffect(() => {
    void read<{ secrets: SecretInfo[] }>("/api/secrets").then((answer) =>
      setSaved(answer?.secrets.map((secret) => secret.name) ?? []),
    );
  }, []);
  const first = Object.entries(SEARCH_KEYS).find(([name]) =>
    saved?.includes(name),
  );
  return (
    <Section
      title="Web"
      info="Free sources sometimes turn programs away. A key of Brave Search (BRAVE_API_KEY) or Tavily (TAVILY_API_KEY), saved as a secret, is asked first."
    >
      <SettingsGroup>
        <Fact
          title="Search"
          action={
            <a
              href="#/preferences/secrets"
              className="text-xs text-muted-foreground underline underline-offset-2 hover:text-foreground"
            >
              {first === undefined ? "Add a key" : "Secrets"}
            </a>
          }
        >
          {first?.[1] ?? "DuckDuckGo, then Marginalia and Wikipedia"}
        </Fact>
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
  const { value: background } = useFetched<BackgroundModel>(
    kind === "decision" ? "/api/background-model" : undefined,
  );
  const setting = settingDefinition(settingKey);
  if (found === undefined || setting === undefined) return null;
  const picked = String(preferences.value(settingKey) ?? "");
  // With no account that has such a model there is nothing to choose: say what is needed instead.
  if (found.models.length === 0 && picked === "")
    return (
      <Fact title={setting.title}>
        {background?.using === undefined
          ? `${found.missing}.`
          : `The background model (${background.using.slice(background.using.indexOf("/") + 1)}), as no account has a decision model.`}
      </Fact>
    );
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

type FoundCommand = { name: string; for: string; path?: string };

/**
 * The programs on this machine an agent's shell can find, read from Core when the page opens and again each time
 * the window comes back into view, so a program installed in a terminal meanwhile shows without a reload.
 */
function CommandLine() {
  const { value, reload } = useFetched<{ commands: FoundCommand[] }>(
    "/api/machine/commands",
  );
  useEffect(() => {
    const read = () => {
      if (document.visibilityState === "visible") reload();
    };
    window.addEventListener("focus", read);
    document.addEventListener("visibilitychange", read);
    return () => {
      window.removeEventListener("focus", read);
      document.removeEventListener("visibilitychange", read);
    };
  }, [reload]);
  const commands = value?.commands;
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
