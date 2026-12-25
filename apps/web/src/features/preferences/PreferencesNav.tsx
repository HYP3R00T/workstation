// Preferences' categories, shown in the secondary sidebar: About, then four groups by what the person is doing: This browser
// (kept here only), Agents (shaping how the agents work), Abilities (what they have to work with, a page for each kind)
// and Machine (running this machine's Core), then each project's
// own page. Each group folds away and remembers it.

import type { CoordinatorProfile, Project } from "@workstation/protocol";
import {
  PREFERENCE_GROUPS,
  PREFERENCE_TABS,
  type PreferenceTab,
} from "@workstation/protocol/settings";
import {
  Button,
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
  IconButton,
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from "@workstation/ui";
import {
  AudioLinesIcon,
  BotIcon,
  BrainIcon,
  ChevronRightIcon,
  FolderIcon,
  GaugeIcon,
  HammerIcon,
  InfoIcon,
  KeyboardIcon,
  KeyRoundIcon,
  LaptopIcon,
  LayoutGridIcon,
  MessagesSquareIcon,
  PaletteIcon,
  PlugIcon,
  ScrollTextIcon,
  SearchIcon,
  ServerIcon,
  SparklesIcon,
  UserRoundPenIcon,
  UsersIcon,
  WebhookIcon,
  WrenchIcon,
  XIcon,
} from "lucide-react";
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { Avatar } from "@/components/Avatar.tsx";
import { SkillIcon } from "@/components/icons.ts";
import { ProjectIcon } from "@/components/ProjectIcon.tsx";
import { ahead } from "@/lib/ahead.ts";
import { HERE, worded } from "@/lib/here.ts";
import { tabNow, useOnClaudeCode } from "@/state/mode.ts";
import { useProjectSettingsTarget } from "@/state/project-settings.ts";
import { readPreferences, readProjectSettings } from "./ahead.ts";
import {
  revealSetting,
  type SearchEntry,
  search,
  searchEntries,
} from "./search.ts";

const TAB_ICONS: Record<PreferenceTab, typeof PaletteIcon> = {
  appearance: PaletteIcon,
  application: LaptopIcon,
  keyboard: KeyboardIcon,
  personalization: UserRoundPenIcon,
  coordinator: SparklesIcon,
  memory: BrainIcon,
  providers: BotIcon,
  agentdefs: UsersIcon,
  instructions: ScrollTextIcon,
  skills: SkillIcon,
  tools: HammerIcon,
  hooks: WebhookIcon,
  mcp: PlugIcon,
  sound: AudioLinesIcon,
  widgets: GaugeIcon,
  conversations: MessagesSquareIcon,
  advanced: WrenchIcon,
  secrets: KeyRoundIcon,
  computers: ServerIcon,
  studios: LayoutGridIcon,
  about: InfoIcon,
};

/** Each category's name in the nav. */
export const NAV_TITLES: Record<PreferenceTab, string> = {
  appearance: "Appearance",
  application: "Application",
  keyboard: "Shortcuts",
  personalization: "Personalization",
  coordinator: "Athena",
  memory: "Memory",
  providers: "Models & providers",
  agentdefs: "Agents",
  instructions: "Instructions",
  skills: "Skills",
  tools: "Tools",
  hooks: "Hooks",
  mcp: "MCP servers",
  sound: "Sound & video",
  widgets: "Widgets",
  conversations: "Conversations",
  advanced: "General",
  secrets: "Secrets",
  computers: "Other computers",
  studios: "Studios",
  about: "About",
};

const PLACE_TITLES = {
  client: HERE,
  machine: "Machine",
  projects: "Projects",
} as const;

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
  place,
  title = place in PLACE_TITLES
    ? PLACE_TITLES[place as keyof typeof PLACE_TITLES]
    : place,
  children,
}: {
  place: string;
  title?: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(() => storedGroups()[place] ?? true);
  return (
    <Collapsible
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        localStorage.setItem(
          OPEN_KEY,
          JSON.stringify({ ...storedGroups(), [place]: next }),
        );
      }}
      render={<section aria-label={`${title} preferences`} />}
    >
      <h3>
        <CollapsibleTrigger className="flex h-8 w-full items-center gap-1.5 rounded-md px-2 text-left text-sm font-semibold outline-none hover:bg-sidebar-accent focus-visible:ring-2 focus-visible:ring-sidebar-ring">
          <ChevronRightIcon
            aria-hidden="true"
            className={`size-3.5 shrink-0 text-muted-foreground transition-transform ${open ? "rotate-90" : ""}`}
          />
          {title}
        </CollapsibleTrigger>
      </h3>
      <CollapsibleContent>
        <ul className="flex flex-col gap-0.5 pl-3">{children}</ul>
      </CollapsibleContent>
    </Collapsible>
  );
}

export function PreferencesNav({
  tab: shown,
  onTab,
  onClose,
  coordinator,
  projects = [],
  onProject,
}: {
  tab: PreferenceTab;
  onTab: (tab: PreferenceTab) => void;
  onClose: () => void;
  /** The coordinator's look, for its own category. */
  coordinator: CoordinatorProfile | undefined;
  /** Each project has its own settings page under Projects. */
  projects?: readonly Project[];
  onProject?: (id: string) => void;
}) {
  const [query, setQuery] = useState("");
  const openProject = useProjectSettingsTarget();
  const onClaudeCode = useOnClaudeCode();
  // While a project's page is open, no Preferences page is.
  const tab =
    openProject === undefined ? tabNow(shown, onClaudeCode) : undefined;
  const entries = useMemo(
    () =>
      searchEntries(projects).filter(
        ({ tab }) => tab === undefined || tabNow(tab, onClaudeCode) === tab,
      ),
    [projects, onClaudeCode],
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
        className="flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left outline-none hover:bg-sidebar-accent/60 focus-visible:ring-2 focus-visible:ring-sidebar-ring aria-[current=page]:bg-sidebar-accent"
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
            NAV_TITLES[id]}
        </span>
      </button>
    );
  };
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
          {button("about")}
          {PREFERENCE_GROUPS.map((group) => (
            <Group key={group.id} place={group.id} title={worded(group.title)}>
              {PREFERENCE_TABS.filter(
                (item) =>
                  item.group === group.id &&
                  tabNow(item.id, onClaudeCode) === item.id,
              ).map((item) => (
                <li key={item.id}>{button(item.id)}</li>
              ))}
            </Group>
          ))}
          {projects.length === 0 ? null : (
            <Group place="projects">
              {projects.map((project) => (
                <li key={project.id}>
                  <Button
                    variant="ghost"
                    aria-current={
                      openProject === project.id ? "page" : undefined
                    }
                    onClick={() => onProject?.(project.id)}
                    {...ahead(() => readProjectSettings(project.id))}
                    className="w-full justify-start gap-2 px-2 font-normal hover:bg-sidebar-accent aria-[current=page]:bg-sidebar-accent aria-[current=page]:font-medium aria-[current=page]:text-sidebar-accent-foreground"
                  >
                    <ProjectIcon
                      icon={project.icon}
                      color={project.color}
                      className="size-4"
                    />
                    <span className="truncate">{project.name}</span>
                  </Button>
                </li>
              ))}
            </Group>
          )}
        </nav>
      )}
    </div>
  );
}
