// Preferences' categories, shown in the secondary sidebar, by where a thing lives: the app you look at; this computer,
// with what its agents can use and each project's own page inside it, in a frame that stands for the machine; and About,
// the product. The design note is docs/develop/preferences.md.

import type { CoordinatorProfile, Project } from "@workstation/protocol";
import {
  PREFERENCE_TABS,
  type PreferenceTab,
} from "@workstation/protocol/settings";
import {
  Button,
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
  Hint,
  IconButton,
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
  StatusDot,
} from "@workstation/ui";
import {
  BotIcon,
  ChevronRightIcon,
  FolderIcon,
  HammerIcon,
  InfoIcon,
  KeyboardIcon,
  KeyRoundIcon,
  LaptopIcon,
  LayoutGridIcon,
  MessagesSquareIcon,
  PaletteIcon,
  PlugIcon,
  PuzzleIcon,
  SearchIcon,
  ServerIcon,
  SmartphoneIcon,
  SparklesIcon,
  UsersIcon,
  WebhookIcon,
  WrenchIcon,
  XIcon,
} from "lucide-react";
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { Avatar } from "@/components/faces/Avatar.tsx";
import { SkillIcon } from "@/components/icons.ts";
import { ProjectIcon } from "@/components/ProjectIcon.tsx";
import { STATUS } from "@/components/status.ts";
import { ahead } from "@/lib/read-ahead.ts";
import type { Status } from "@/state/core/connection.ts";
import { useClaudeHere } from "@/state/settings/programs.ts";
import { revealSetting } from "@/state/settings/reveal.ts";
import { useProjectSettingsTarget } from "@/state/window/project-settings.ts";
import { GROUP_TITLES } from "./group-titles.ts";
import { readPreferences, readProjectSettings } from "./pages-ahead.ts";
import { type SearchEntry, search, searchEntries } from "./search.ts";

const TAB_ICONS: Record<PreferenceTab, typeof PaletteIcon> = {
  appearance: PaletteIcon,
  behaviour: LaptopIcon,
  keyboard: KeyboardIcon,
  system: WrenchIcon,
  connect: SmartphoneIcon,
  providers: BotIcon,
  conversations: MessagesSquareIcon,
  plugins: PuzzleIcon,
  skills: SkillIcon,
  agentdefs: UsersIcon,
  mcp: PlugIcon,
  hooks: WebhookIcon,
  tools: HammerIcon,
  secrets: KeyRoundIcon,
  coordinator: SparklesIcon,
  studios: LayoutGridIcon,
  about: InfoIcon,
};

/** The groups that fold. */
type Folding = "app" | "abilities" | "projects";

/** One page's button. */
const ITEM =
  "flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left outline-none hover:bg-sidebar-accent/60 focus-visible:ring-2 focus-visible:ring-sidebar-ring aria-[current=page]:bg-sidebar-accent";

const titleOf = (tab: PreferenceTab) =>
  PREFERENCE_TABS.find(({ id }) => id === tab)?.title ?? tab;

const isBeforeAbilities = (tab: PreferenceTab) =>
  PREFERENCE_TABS.findIndex(({ id }) => id === tab) <
  PREFERENCE_TABS.findIndex(({ group }) => group === "abilities");

const OPEN_KEY = "workstation.preferences.groups";

function storedGroups(): Record<string, boolean> {
  try {
    return JSON.parse(localStorage.getItem(OPEN_KEY) ?? "{}") as Record<
      string,
      boolean
    >;
  } catch {
    return {};
  }
}

function Group({
  id,
  startOpen = false,
  holds,
  children,
}: {
  id: Folding;
  startOpen?: boolean;
  /** Names the open page when it is in this group, which opens for it. */
  holds: string | undefined;
  children: ReactNode;
}) {
  const title = GROUP_TITLES[id];
  const [open, setOpen] = useState(
    () => holds !== undefined || (storedGroups()[id] ?? startOpen),
  );
  useEffect(() => {
    if (holds !== undefined) setOpen(true);
  }, [holds]);
  return (
    <Collapsible
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        localStorage.setItem(
          OPEN_KEY,
          JSON.stringify({ ...storedGroups(), [id]: next }),
        );
      }}
      render={<section aria-label={`${title} preferences`} />}
    >
      <h3>
        <CollapsibleTrigger className="flex h-8 w-full items-center gap-2.5 rounded-lg px-2 text-left text-sm font-semibold outline-none hover:bg-sidebar-accent/60 focus-visible:ring-2 focus-visible:ring-sidebar-ring">
          <ChevronRightIcon
            aria-hidden="true"
            className={`size-4 shrink-0 p-px text-muted-foreground transition-transform ${open ? "rotate-90" : ""}`}
          />
          {title}
        </CollapsibleTrigger>
      </h3>
      <CollapsibleContent>
        <ul className="flex flex-col gap-0.5 pt-0.5 pl-4">{children}</ul>
      </CollapsibleContent>
    </Collapsible>
  );
}

export function PreferencesNav({
  tab: shown,
  onTab,
  onClose,
  status,
  coordinator,
  projects = [],
  onProject,
}: {
  tab: PreferenceTab;
  onTab: (tab: PreferenceTab) => void;
  onClose: () => void;
  /** The connection to the computer these are about. */
  status: Status;
  /** The coordinator's look, for its own category. */
  coordinator: CoordinatorProfile | undefined;
  /** Each project has its own settings page under Projects. */
  projects?: readonly Project[];
  onProject?: (id: string) => void;
}) {
  const [query, setQuery] = useState("");
  const openProject = useProjectSettingsTarget();
  const claudeHere = useClaudeHere();
  // While a project's page is open, no Preferences page is.
  const tab = openProject === undefined ? shown : undefined;
  const entries = useMemo(
    () => searchEntries(projects, claudeHere),
    [projects, claudeHere],
  );
  const found = useMemo(() => search(entries, query), [entries, query]);
  const choose = (entry: SearchEntry) => {
    setQuery("");
    if (entry.project !== undefined) return onProject?.(entry.project);
    if (entry.tab !== undefined) onTab(entry.tab);
    if (entry.setting !== undefined) revealSetting(entry.setting);
  };
  // A page opened from elsewhere may sit below the fold of this list.
  const nav = useRef<HTMLElement>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: a change of page is the reason
  useEffect(() => {
    nav.current
      ?.querySelector("[aria-current=page]")
      ?.scrollIntoView({ block: "nearest" });
  }, [shown, openProject]);
  const button = (id: PreferenceTab) => {
    const Icon = TAB_ICONS[id];
    return (
      <button
        type="button"
        aria-current={tab === id ? "page" : undefined}
        onClick={() => onTab(id)}
        {...ahead(() => readPreferences(id))}
        className={ITEM}
      >
        {id === "coordinator" && coordinator !== undefined ? (
          <Avatar
            avatar={coordinator.avatar}
            color={coordinator.color}
            className="size-4 shrink-0"
          />
        ) : (
          <Icon className="size-4 shrink-0 text-muted-foreground" />
        )}
        <span className="min-w-0 truncate text-sm">
          {(id === "coordinator" ? coordinator?.name : undefined) ??
            titleOf(id)}
        </span>
      </button>
    );
  };
  const pages = (group: string) =>
    PREFERENCE_TABS.filter((item) => item.group === group);
  const items = (group: string) =>
    pages(group).map(({ id }) => <li key={id}>{button(id)}</li>);
  const holds = (group: string) =>
    pages(group).find(({ id }) => id === tab)?.id;
  // The abilities stand among this computer's pages where their first one is in the list of all.
  const computer = (first: boolean) =>
    pages("computer")
      .filter(({ id }) => isBeforeAbilities(id) === first)
      .map(({ id }) => <li key={id}>{button(id)}</li>);
  return (
    <div className="flex h-full flex-col">
      {/* One row level with the page header: the way out, then the search. */}
      <div className="flex shrink-0 flex-col gap-2 px-2 pt-2 pb-2">
        <div className="flex h-8 items-center gap-1 px-1.5">
          <h2 className="flex-1 text-sm font-semibold">Preferences</h2>
          <IconButton label="Close Preferences" side="bottom" onClick={onClose}>
            <XIcon />
          </IconButton>
        </div>
        <InputGroup className="h-8 min-w-0">
          <InputGroupAddon>
            <SearchIcon />
          </InputGroupAddon>
          <InputGroupInput
            type="search"
            aria-label="Find a setting"
            placeholder="Search preferences"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              const first = found[0];
              if (event.key === "Enter" && first !== undefined) choose(first);
              if (event.key === "Escape") setQuery("");
            }}
          />
        </InputGroup>
      </div>
      {query.trim() !== "" ? (
        <ul
          aria-label="Settings found"
          className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto px-1.5 pb-3"
        >
          {found.length === 0 ? (
            <li className="px-2 py-1 text-xs text-muted-foreground">
              Nothing matches.
            </li>
          ) : null}
          {found.slice(0, 40).map((entry) => {
            const Icon =
              entry.tab === undefined ? FolderIcon : TAB_ICONS[entry.tab];
            return (
              <li key={entry.id}>
                <Button
                  variant="ghost"
                  onClick={() => choose(entry)}
                  className="h-auto w-full justify-start gap-2 px-2 py-1.5 text-left font-normal hover:bg-sidebar-accent"
                >
                  <Icon className="text-muted-foreground" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate">{entry.title}</span>
                    <span className="block truncate text-xs text-muted-foreground">
                      {entry.where}
                    </span>
                  </span>
                </Button>
              </li>
            );
          })}
        </ul>
      ) : (
        <nav
          ref={nav}
          aria-label="Preference categories"
          className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-1.5 pb-3"
        >
          <Group id="app" startOpen holds={holds("app")}>
            {items("app")}
          </Group>
          <section
            aria-label={`${GROUP_TITLES.computer} preferences`}
            className="flex flex-col gap-0.5 rounded-xl bg-sidebar-accent/35 p-1.5"
          >
            <h3 className="flex h-8 items-center gap-2.5 px-2 text-sm font-semibold">
              <ServerIcon className="size-4 shrink-0" aria-hidden="true" />
              <span className="min-w-0 flex-1 truncate">
                {GROUP_TITLES.computer}
              </span>
              <Hint label={STATUS[status].label} render={<span />}>
                <StatusDot
                  tone={STATUS[status].tone}
                  pulse={STATUS[status].pulse === true}
                />
                <span className="sr-only">{STATUS[status].label}</span>
              </Hint>
            </h3>
            <ul className="flex flex-col gap-0.5">{computer(true)}</ul>
            <Group id="abilities" holds={holds("abilities")}>
              {items("abilities")}
            </Group>
            <ul className="flex flex-col gap-0.5">{computer(false)}</ul>
            {projects.length === 0 ? null : (
              <Group id="projects" holds={openProject}>
                {projects.map((project) => (
                  <li key={project.id}>
                    <button
                      type="button"
                      aria-current={
                        openProject === project.id ? "page" : undefined
                      }
                      onClick={() => onProject?.(project.id)}
                      {...ahead(() => readProjectSettings(project.id))}
                      className={ITEM}
                    >
                      <ProjectIcon
                        icon={project.icon}
                        color={project.color}
                        project={project.id}
                        className="size-4"
                      />
                      <span className="min-w-0 truncate text-sm">
                        {project.name}
                      </span>
                    </button>
                  </li>
                ))}
              </Group>
            )}
          </section>
          {button("about")}
        </nav>
      )}
    </div>
  );
}
