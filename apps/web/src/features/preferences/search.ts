// Finding any setting by name: every Preferences page, every declared setting, the parts of pages that are not plain
// settings (skill folders, tool rules, themes…) and each project's settings page, each with words it is also known by.
// Used by the search box in Preferences and by the command palette; choosing one opens its page and highlights it.
import type { Project } from "@workstation/protocol";
import {
  PREFERENCE_TABS,
  type PreferenceTab,
  SETTINGS,
  type SettingDefinition,
} from "@workstation/protocol/settings";

export type SearchEntry = {
  id: string;
  title: string;
  /** The page it is on, or the project whose page it is. */
  tab?: PreferenceTab;
  project?: string;
  /** Shown beside the title: the page's name. */
  where: string;
  /** Other words it is found by. */
  words: string;
  /** The setting to highlight on its page. */
  setting?: string;
};

/** Words people use for things the titles do not say. */
const PAGE_WORDS: Partial<Record<PreferenceTab, string>> = {
  appearance: "theme colour color accent dark light font look",
  keyboard: "keys shortcuts hotkeys bindings",
  notifications: "notify alerts desktop badge tab title count",
  coordinator: "assistant profile avatar memory",
  providers: "models provider api key sign in login openai anthropic",
  account: "sessions browsers sign out devices security",
  advanced: "logging log level turns limit general",
  tools: "tool switch rules deferred callers description",
  agentdefs:
    "agents subagents sub-agents personas persona voice tone avatar workers reviewers explorer egm .claude .agents definitions hash be ask",
  skills: "skill folders paths roots SKILL.md",
  instructions: "prompt system named texts agents.md claude.md",
  context: "compaction summary summarize thresholds window tokens",
  codemode: "code mode script sandbox memory timeout",
  studios: "studio plugin extension screens folder video",
  usage: "cost spend spent tokens money price bill models projects",
  secrets: "secret token key password env environment variable credential api",
  connection:
    "retry retries timeout stream queue steering follow-up recovery restart",
};

/** Parts of pages that are not declared settings. */
const EXTRAS: readonly Omit<SearchEntry, "where">[] = [
  {
    id: "x.skill-folders",
    title: "Skill folders",
    tab: "skills",
    words: "add custom path hide roots",
  },
  {
    id: "x.skill-viewer",
    title: "Skill files",
    tab: "skills",
    words: "read references scripts open folder",
  },
  {
    id: "x.tool-rules",
    title: "Tool rules",
    tab: "tools",
    words: "deferred callers replay",
  },
  {
    id: "x.tool-descriptions",
    title: "Tool descriptions",
    tab: "tools",
    words: "rewrite model text",
  },
  {
    id: "x.custom-themes",
    title: "Your themes",
    tab: "appearance",
    words: "import export copy custom theme",
  },
  {
    id: "x.named-texts",
    title: "Named texts",
    tab: "instructions",
    words: "prompts replace workstation",
  },
  {
    id: "x.everyone",
    title: "Instructions for every conversation",
    tab: "instructions",
    words: "global system prompt",
  },
  {
    id: "x.summary",
    title: "Summary instructions",
    tab: "context",
    words: "compact prompt",
  },
  {
    id: "x.models",
    title: "Models",
    tab: "providers",
    words: "enable model list sign in",
  },
];

const titleOf = (tab: PreferenceTab) =>
  tab === "advanced"
    ? "General"
    : (PREFERENCE_TABS.find((item) => item.id === tab)?.title ?? tab);

export function searchEntries(projects: readonly Project[]): SearchEntry[] {
  const pages: SearchEntry[] = PREFERENCE_TABS.map((page) => ({
    id: `page.${page.id}`,
    title: page.id === "advanced" ? "General" : page.title,
    tab: page.id,
    where: page.place === "client" ? "This browser" : "Machine",
    words: PAGE_WORDS[page.id] ?? "",
  }));
  const settings: SearchEntry[] = (
    SETTINGS as readonly SettingDefinition[]
  ).map((setting) => ({
    id: `setting.${setting.key}`,
    title: setting.title,
    tab: setting.tab,
    where: titleOf(setting.tab),
    words: `${setting.description} ${setting.key.replace(/[.]/g, " ")} ${PAGE_WORDS[setting.tab] ?? ""}`,
    ...(setting.custom === true ? {} : { setting: setting.key }),
  }));
  const extras = EXTRAS.map((entry) => ({
    ...entry,
    where: titleOf(entry.tab as PreferenceTab),
  }));
  const projectPages: SearchEntry[] = projects.map((project) => ({
    id: `project.${project.id}`,
    title: `${project.name} settings`,
    project: project.id,
    where: "Project",
    words: "project model thinking hooks instructions tools skills",
  }));
  return [...pages, ...settings, ...extras, ...projectPages];
}

/** The entries whose title or words hold every word of the query, titles first. */
export function search(
  entries: readonly SearchEntry[],
  query: string,
): SearchEntry[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const scored = entries.flatMap((entry) => {
    const title = entry.title.toLowerCase();
    const all = `${title} ${entry.where} ${entry.words}`.toLowerCase();
    if (!words.every((word) => all.includes(word))) return [];
    const score = words.filter((word) => title.includes(word)).length;
    return [{ entry, score }];
  });
  return scored.sort((a, b) => b.score - a.score).map(({ entry }) => entry);
}

const FLASH = ["ring-2", "ring-ring", "rounded-md", "bg-muted/50"];

/** Scrolls a setting's row into view on its page and highlights it for a moment. */
export function revealSetting(key: string) {
  let tries = 0;
  const find = () => {
    const row = document.querySelector<HTMLElement>(
      `[data-setting="${CSS.escape(key)}"]`,
    );
    if (row === null) {
      if (++tries < 20) setTimeout(find, 50);
      return;
    }
    row.scrollIntoView({ block: "center", behavior: "smooth" });
    row.classList.add(...FLASH);
    setTimeout(() => row.classList.remove(...FLASH), 1600);
  };
  find();
}
