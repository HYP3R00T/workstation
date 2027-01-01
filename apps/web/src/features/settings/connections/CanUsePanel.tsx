// "Can use": everything a conversation has to work with, in one place beside it. Connections, folders, Claude Code's
// plugins, skills, agents and tools, ten of a kind at a time, with a box that finds one by name. What is switched here
// counts for this conversation; a connection or plugin counts for its project. docs/develop/ui-conventions.md
import type {
  ConversationSetup,
  SkillState,
  Workspace,
} from "@workstation/protocol";
import {
  ErrorLine,
  FilterBox,
  IconButton,
  ListRow,
  PanelHeader,
  Spinner,
} from "@workstation/ui";
import {
  FolderIcon,
  FolderPenIcon,
  PlusIcon,
  SlidersHorizontalIcon,
  XIcon,
} from "lucide-react";
import { type ComponentProps, type ReactNode, useMemo, useState } from "react";
import {
  agentItems,
  shownGroup,
  skillItems,
  toolItems,
} from "@/features/agent/switches/groups.tsx";
import {
  countOn,
  type SwitchItem,
  type SwitchItems,
  SwitchList,
  SwitchRows,
} from "@/features/agent/switches/SwitchList.tsx";
import {
  type SwitchChange,
  type SwitchKind,
  setSwitches,
} from "@/features/agent/switches/switches.ts";
import { compact } from "@/features/conversation/context/ContextBreakdown.tsx";
import { PanelSection } from "@/features/conversation/context/PanelSection.tsx";
import { useFetched } from "@/lib/use-fetched.ts";
import { openProjectSettings } from "@/state/window/project-settings.ts";
import { useShell } from "@/state/window/shell.ts";
import { placeOf, workspaceApi } from "@/state/workspace/workspace.ts";
import { ConnectDialog } from "./ConnectDialog.tsx";
import { ConnectionRows, PluginRows } from "./ConnectionRows.tsx";
import { isConnected, isOnHere, useConnections } from "./connections.ts";
import { ShowMore } from "./ShowMore.tsx";

type Group = ConversationSetup["groups"][number];

/** Whether something has the words looked for in its name or in what it is under. */
const matches = (looked: string, ...texts: (string | undefined)[]) =>
  texts.some((text) => text?.toLowerCase().includes(looked) === true);

export function CanUsePanel({
  conversationId: id,
  workspace,
}: {
  conversationId: number;
  workspace: Workspace | undefined;
}) {
  const shell = useShell();
  const [error, setError] = useState<string>();
  const [connecting, setConnecting] = useState(false);
  const [filter, setFilter] = useState("");
  const looked = filter.trim().toLowerCase();
  const stored = workspace?.conversations.find((item) => item.id === id);
  const busy = stored?.busy ?? false;
  const { project } = placeOf(workspace, id);
  // Read again when the workspace changes (a project's tools or folders) and when an answer ends.
  const again = useMemo(() => ({ workspace, busy }), [workspace, busy]);
  const setup = useFetched<ConversationSetup>(
    `/api/conversations/${id}/setup`,
    0,
    again,
  );
  // The program that answers in it, where it brings connections of its own.
  const brings = setup.value?.brings;
  const here = useConnections(project?.id, brings !== undefined);

  const change = (kind: SwitchKind) => async (values: SwitchChange) => {
    setError(await setSwitches({ at: "conversation", id }, kind, values));
    setup.reload();
  };

  const isCoordinator =
    id === workspace?.coordinator || stored?.coordinatorOf !== undefined;
  const groups = (setup.value?.groups ?? []).filter(
    (group) => (isCoordinator || group.id !== "admin") && shownGroup(group),
  );
  const toolGroups = (of: readonly Group[]) =>
    toolItems(of, (tool) => ({
      on: tool.enabled && tool.unavailable === undefined,
      row: {
        muted: tool.unavailable !== undefined,
        hint:
          tool.unavailable === undefined
            ? tool.description
            : `${tool.description}\n\n${tool.unavailable}`,
      },
    })).map((group, index) => {
      const own = of[index]?.tools ?? [];
      const cannot = (at: number) => own[at]?.unavailable !== undefined;
      return {
        ...group,
        // What cannot run here has no switch that does anything.
        items: group.items.map((item, at) => ({ ...item, fixed: cannot(at) })),
        ...(own.length > 0 && own.every((_, at) => cannot(at))
          ? { muted: true, hint: own[0]?.unavailable }
          : {}),
      };
    });
  const servers = groups.filter((group) => group.server !== undefined);
  const skills = (setup.value?.skills ?? []).filter(
    (skill) => skill.status === "ok",
  );
  const agents = agentItems(setup.value?.agents ?? [], (agent) => ({
    on: agent.enabled,
    row: { hint: [agent.description, agent.path].join("\n\n") },
  })).filter((item) => looked === "" || matches(looked, item.label));

  const found = here.value?.connections.filter(
    (item) =>
      isConnected(item) &&
      (looked === "" || matches(looked, item.label, item.from)),
  );
  const connections = found?.length === 0 && here.looking ? undefined : found;
  const ready = connections?.filter(
    (item) => item.state === "ready" && isOnHere(item),
  ).length;
  const waiting = connections?.filter(
    (item) => item.state === "sign-in" && isOnHere(item),
  ).length;
  const plugins =
    here.value?.plugins.filter(
      (item) => looked === "" || matches(looked, item.label, item.from),
    ) ?? [];
  const mayChange = setup.value?.mayChange ?? [];
  const folders = [
    ...new Set(
      project?.folders ??
        (setup.value?.folder === undefined ? [] : [setup.value.folder]),
    ),
  ];

  const skillGroups = skillItems(skills, (skill) => ({
    on: skill.enabled && skill.modelInvocable,
    row: {
      muted: skill.dropped === true || !skill.modelInvocable,
      hint: [skill.description, skillCost(skill), skill.path].join("\n\n"),
    },
  }));
  const serverGroups = toolGroups(servers);
  const otherTools = toolGroups(
    groups.filter((group) => group.server === undefined),
  );
  const nothing =
    looked !== "" &&
    (brings === undefined || connections?.length === 0) &&
    plugins.length + agents.length === 0 &&
    [serverGroups, skillGroups, otherTools].every(
      (kind) => findIn(kind, looked).length === 0,
    );

  return (
    <div className="flex h-full min-h-0 flex-col">
      <PanelHeader
        title="Can use"
        actions={
          <>
            <IconButton
              label="Connect something"
              onClick={() => setConnecting(true)}
            >
              <PlusIcon />
            </IconButton>
            <IconButton
              label={
                project === undefined
                  ? "MCPs in Preferences"
                  : `${project.name}'s settings`
              }
              onClick={() =>
                project === undefined
                  ? shell.openPreferences("mcp")
                  : openProjectSettings(project.id, "abilities")
              }
            >
              <SlidersHorizontalIcon />
            </IconButton>
          </>
        }
      />
      <div className="px-3 pb-2">
        <FilterBox
          label="Find what it can use"
          value={filter}
          onChange={setFilter}
          className="w-full"
        />
      </div>
      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-3 pb-6">
        <ErrorLine className="px-1">
          {error ??
            here.problem ??
            (here.failed ? `Core could not ask ${brings}.` : undefined)}
        </ErrorLine>
        {nothing ? (
          <p className="px-1 text-sm text-muted-foreground">Nothing found.</p>
        ) : null}
        {/* Workstation's are the same on either program; where it has its own an empty list says nothing. */}
        {brings !== undefined && serverGroups.length === 0 ? null : (
          <Switched
            id="uses.connections"
            title="Connections"
            groups={serverGroups}
            looked={looked}
            defaultOpen
            onChange={change("tools")}
          />
        )}
        {brings !== undefined &&
        (looked === "" || connections?.length !== 0) ? (
          <Part
            looked={looked}
            id="uses.claude"
            title={`${brings}'s own`}
            summary={
              connections === undefined
                ? here.failed
                  ? "—"
                  : "…"
                : connections.length === 0
                  ? "None"
                  : waiting === 0
                    ? `${ready} ready`
                    : `${ready} ready · ${waiting} to sign in`
            }
          >
            {connections === undefined ? (
              here.failed ? null : (
                <Spinner className="ml-2" />
              )
            ) : (
              <ConnectionRows
                items={connections}
                here={here}
                project={project}
              />
            )}
          </Part>
        ) : null}
        {folders.length + mayChange.length === 0 || looked !== "" ? null : (
          <Part
            looked={looked}
            id="uses.folders"
            title="Folders"
            summary={folders.length + mayChange.length}
            defaultOpen={false}
          >
            {folders.map((path) => (
              <ListRow
                key={path}
                icon={<FolderIcon />}
                title={path.split("/").filter(Boolean).pop() ?? path}
                hint={path}
              />
            ))}
            {mayChange.map(({ path, until }) => (
              <ListRow
                key={path}
                icon={<FolderPenIcon />}
                title={path.split("/").pop()}
                hint={`You let it change ${path}\nUntil ${time.format(until)}`}
                actions={
                  <IconButton
                    danger
                    label={`Take back ${path.split("/").pop()}`}
                    onClick={() => {
                      void workspaceApi.takeBack(id, path).then((problem) => {
                        setError(problem);
                        setup.reload();
                      });
                    }}
                  >
                    <XIcon />
                  </IconButton>
                }
              />
            ))}
          </Part>
        )}
        {plugins.length === 0 ? null : (
          <Part
            looked={looked}
            id="uses.plugins"
            title="Plugins"
            summary={`${plugins.filter(isOnHere).length}/${plugins.length}`}
            defaultOpen={false}
          >
            <PluginRows items={plugins} here={here} project={project} />
          </Part>
        )}
        <Switched
          id="uses.skills"
          title="Skills"
          groups={skillGroups}
          looked={looked}
          onChange={change("skills")}
        />
        {agents.length === 0 ? null : (
          <Part
            looked={looked}
            id="uses.agents"
            title="Agents"
            summary={summaryOf(agents)}
            defaultOpen={false}
          >
            <ShowMore items={agents}>
              {(shown) => (
                <SwitchRows items={shown} onChange={change("agents")} />
              )}
            </ShowMore>
          </Part>
        )}
        <Switched
          id="uses.tools"
          title="Tools"
          groups={otherTools}
          looked={looked}
          onChange={change("tools")}
        />
      </div>
      {connecting ? (
        <ConnectDialog
          project={project}
          here={here}
          onClose={() => {
            setConnecting(false);
            here.reload();
          }}
          onChanged={() => {
            here.reload();
            setup.reload();
          }}
        />
      ) : null}
    </div>
  );
}

const time = new Intl.DateTimeFormat(undefined, {
  weekday: "short",
  hour: "2-digit",
  minute: "2-digit",
});

const summaryOf = (items: readonly SwitchItem[]): ReactNode => {
  const { on, of } = countOn(items);
  return `${on}/${of}`;
};

const findIn = (groups: readonly SwitchItems[], looked: string) =>
  groups.flatMap((group) =>
    group.items.filter((item) => matches(looked, item.label, group.title)),
  );

/** A kind that comes in groups: the groups, or, while something is looked for, what matches of all of them. */
function Switched({
  id,
  title,
  groups,
  looked,
  defaultOpen = false,
  onChange,
}: {
  id: string;
  title: string;
  groups: readonly SwitchItems[];
  looked: string;
  defaultOpen?: boolean;
  onChange: (values: SwitchChange) => void;
}) {
  const all = groups.flatMap((group) => group.items);
  if (all.length === 0) return null;
  const found = findIn(groups, looked);
  if (looked !== "" && found.length === 0) return null;
  return (
    <Part
      id={id}
      title={title}
      summary={summaryOf(looked === "" ? all : found)}
      defaultOpen={defaultOpen}
      looked={looked}
    >
      {looked === "" ? (
        <ShowMore items={groups}>
          {(shown) => (
            <SwitchList
              id={id}
              noun={title.toLowerCase()}
              groups={shown}
              onChange={onChange}
            />
          )}
        </ShowMore>
      ) : (
        <ShowMore items={found}>
          {(shown) => <SwitchRows items={shown} onChange={onChange} />}
        </ShowMore>
      )}
    </Part>
  );
}

/** One kind of thing: a section that folds, and stands open while something is looked for. */
function Part({
  looked,
  children,
  ...section
}: ComponentProps<typeof PanelSection> & { looked: string }) {
  if (looked === "")
    return <PanelSection {...section}>{children}</PanelSection>;
  return (
    <section aria-label={section.title} className="flex flex-col gap-0.5">
      <h3 className="flex h-8 items-center px-1 text-sm font-semibold">
        {section.title}
        <span className="ml-auto text-xs font-normal text-muted-foreground tabular-nums">
          {section.summary}
        </span>
      </h3>
      {children}
    </section>
  );
}

/** What a skill costs in the prompt, or why it is not in it. */
function skillCost(skill: SkillState): string {
  if (!skill.modelInvocable) return `Only with $${skill.name}`;
  if (skill.dropped === true) return "Found by searching";
  return `~${compact.format(skill.listingTokens)} tokens listed`;
}
