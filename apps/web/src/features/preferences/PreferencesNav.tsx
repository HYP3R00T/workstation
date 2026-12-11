// Preferences' categories, shown in the secondary sidebar, in two groups as in Console: Client, kept in this
// browser only, and Machine, kept by the Core of the machine chosen at the top of a machine page. Each group folds
// away and remembers it. The button at the bottom leaves Preferences, beside the gear that opened it.

import type { CoordinatorProfile, Project } from "@workstation/protocol";
import {
  PREFERENCE_TABS,
  type PreferenceTab,
} from "@workstation/protocol/settings";
import {
  ArrowLeftIcon,
  BotIcon,
  BracesIcon,
  ChevronRightIcon,
  FolderIcon,
  GaugeIcon,
  HammerIcon,
  KeyboardIcon,
  MessageSquareTextIcon,
  MonitorSmartphoneIcon,
  PaletteIcon,
  PlugZapIcon,
  RadioTowerIcon,
  ScrollTextIcon,
  SearchIcon,
  SparklesIcon,
  WandSparklesIcon,
  WrenchIcon,
} from "lucide-react";
import { type ReactNode, useMemo, useState } from "react";
import { ControlButton } from "@/components/ControlButton.tsx";
import { SidebarHeader } from "@/components/SidebarHeader.tsx";
import { Button } from "@/components/ui/button.tsx";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible.tsx";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from "@/components/ui/input-group.tsx";
import { ProjectIcon } from "@/features/conversations/ProjectIcon.tsx";
import { Avatar } from "@/features/coordinator/Avatar.tsx";
import { useProjectSettingsTarget } from "@/features/projects/open.ts";
import {
  revealSetting,
  type SearchEntry,
  search,
  searchEntries,
} from "./search.ts";

export const TAB_ICONS: Record<PreferenceTab, typeof PaletteIcon> = {
  appearance: PaletteIcon,
  keyboard: KeyboardIcon,
  chat: MessageSquareTextIcon,
  coordinator: SparklesIcon,
  providers: BotIcon,
  account: MonitorSmartphoneIcon,
  advanced: WrenchIcon,
  tools: HammerIcon,
  skills: WandSparklesIcon,
  instructions: ScrollTextIcon,
  context: GaugeIcon,
  hooks: PlugZapIcon,
  codemode: BracesIcon,
  connection: RadioTowerIcon,
};

/** The pages folded under Advanced, its own General page first. */
const ADVANCED_PAGES: readonly PreferenceTab[] = PREFERENCE_TABS.filter(
  (item) =>
    item.id === "advanced" || ("parent" in item && item.parent === "advanced"),
).map((item) => item.id);

/** The area an Advanced page is listed under (docs/discovery/scopes-and-settings.md, section 5). */
function areaOf(id: PreferenceTab | undefined): string | undefined {
  const page = PREFERENCE_TABS.find((item) => item.id === id);
  return page !== undefined && "area" in page ? page.area : undefined;
}

export const PLACE_TITLES = {
  client: { title: "Client", hint: "Kept in this browser only" },
  machine: { title: "Machine", hint: "Kept by the machine's Core" },
  projects: { title: "Projects", hint: "Each project's own settings" },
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
  children,
}: {
  place: keyof typeof PLACE_TITLES;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(() => storedGroups()[place] ?? true);
  const { title } = PLACE_TITLES[place];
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

/** Advanced's pages, folding away like the groups and remembering it; open whenever one of its pages is shown. */
function AdvancedGroup({
  open: showing,
  children,
}: {
  open: boolean;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(() => storedGroups().advanced ?? false);
  return (
    <Collapsible
      open={open || showing}
      onOpenChange={(next) => {
        setOpen(next);
        localStorage.setItem(
          OPEN_KEY,
          JSON.stringify({ ...storedGroups(), advanced: next }),
        );
      }}
    >
      <CollapsibleTrigger className="flex h-8 w-full items-center gap-2 rounded-md px-2 text-left text-sm outline-none hover:bg-sidebar-accent focus-visible:ring-2 focus-visible:ring-sidebar-ring">
        <WrenchIcon className="size-4 text-muted-foreground" />
        <span className="flex-1">Advanced</span>
        <ChevronRightIcon
          aria-hidden="true"
          className={`size-3.5 shrink-0 text-muted-foreground transition-transform ${open || showing ? "rotate-90" : ""}`}
        />
      </CollapsibleTrigger>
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
  // While a project's page is open, no Preferences page is.
  const tab = openProject === undefined ? shown : undefined;
  const entries = useMemo(() => searchEntries(projects), [projects]);
  const found = useMemo(() => search(entries, query), [entries, query]);
  const choose = (entry: SearchEntry) => {
    setQuery("");
    if (entry.project !== undefined) return onProject?.(entry.project);
    if (entry.tab !== undefined) onTab(entry.tab);
    if (entry.setting !== undefined) revealSetting(entry.setting);
  };
  const button = (id: PreferenceTab, title: string) => {
    const Icon = TAB_ICONS[id];
    return (
      <Button
        variant="ghost"
        aria-current={tab === id ? "page" : undefined}
        onClick={() => onTab(id)}
        className="w-full justify-start gap-2 px-2 font-normal hover:bg-sidebar-accent aria-[current=page]:bg-sidebar-accent aria-[current=page]:font-medium aria-[current=page]:text-sidebar-accent-foreground"
      >
        {id === "coordinator" && coordinator !== undefined ? (
          <Avatar
            avatar={coordinator.avatar}
            color={coordinator.color}
            className="size-5"
          />
        ) : (
          <Icon
            className={tab === id ? "text-primary" : "text-muted-foreground"}
          />
        )}
        {title}
      </Button>
    );
  };
  const items = (place: "client" | "machine") =>
    PREFERENCE_TABS.filter(
      (item) => item.place === place && !("parent" in item),
    ).map((item) =>
      item.id === "advanced" ? (
        <li key={item.id}>
          <AdvancedGroup
            open={tab !== undefined && ADVANCED_PAGES.includes(tab)}
          >
            {ADVANCED_PAGES.map((id, index) => {
              const area = areaOf(id);
              const before =
                index > 0 ? areaOf(ADVANCED_PAGES[index - 1]) : undefined;
              return (
                <li key={id}>
                  {area !== undefined && area !== before ? (
                    <p className="px-2 pt-2 pb-0.5 text-[11px] text-muted-foreground">
                      {area}
                    </p>
                  ) : null}
                  {button(
                    id,
                    id === "advanced"
                      ? "General"
                      : (PREFERENCE_TABS.find((page) => page.id === id)
                          ?.title ?? id),
                  )}
                </li>
              );
            })}
          </AdvancedGroup>
        </li>
      ) : (
        <li key={item.id}>
          {button(
            item.id,
            item.id === "coordinator"
              ? (coordinator?.name ?? item.title)
              : item.title,
          )}
        </li>
      ),
    );
  return (
    <div className="flex h-full flex-col">
      <SidebarHeader title="Preferences" />
      <div className="px-1.5 pb-2">
        <InputGroup className="h-8">
          <InputGroupAddon>
            <SearchIcon />
          </InputGroupAddon>
          <InputGroupInput
            type="search"
            aria-label="Find a setting"
            placeholder="Find a setting"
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
          aria-label="Preference categories"
          className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-1.5 pb-3"
        >
          <Group place="client">{items("client")}</Group>
          <Group place="machine">{items("machine")}</Group>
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
      <div className="shrink-0 p-1.5">
        <ControlButton
          label="Close Preferences"
          side="right"
          size="icon-sm"
          onClick={onClose}
        >
          <ArrowLeftIcon />
        </ControlButton>
      </div>
    </div>
  );
}
