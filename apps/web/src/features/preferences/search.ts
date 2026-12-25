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
import { HERE, worded } from "@/lib/here.ts";
import { countsOn, type RunsOn, tabNow } from "@/state/mode.ts";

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
const PAGE_WORDS: Record<PreferenceTab, string> = {
  appearance:
    "theme colour color accent dark light font fonts typeface look spell check send enter start home themes scenes reading",
  keyboard: "keys shortcuts hotkeys bindings every command",
  application:
    "notifications notify alerts desktop badge tab title count screen",
  personalization:
    "personalize personalise style tone voice warm friendly efficient professional candid emoji headers lists about me nickname occupation traits about you",
  coordinator:
    "assistant profile avatar athena instructions sections name face own",
  memory:
    "memory notes remember forget learn learned knows about me review past work corrections undo search meaning",
  providers:
    "models provider api key sign in login openai anthropic default thinking fast answer length verbosity conversation titles naming retries accounts",
  agentdefs:
    "agents subagents sub-agents personas persona voice tone avatar workers reviewers explorer egm .claude .agents definitions hash be ask built-in your own",
  instructions:
    "prompt system named texts agents.md claude.md what every agent is told",
  skills: "skill folders paths roots SKILL.md reusable instructions",
  tools:
    "tool switch description rtk shorter output command line image generation clis",
  mcp: "mcp server model context protocol service connection sign in tools",
  sound:
    "sound speech to text to speech read aloud narration voice transcribe recording call dictate dictation microphone whisper video film clip elevenlabs engine",
  widgets: "widget card home dashboard glance refresh command file",
  hooks:
    "hook guard rule before after tool message automatic check stop ask command decision runs",
  conversations:
    "compaction summary summarize window tokens context limit turns queue steering follow-up archive archived delete answers files folders access permission permissions allow edit read only everything global",
  advanced:
    "general logging log level folder workstation open in terminal editor sessions browsers sign out devices security engine overrides folders apps logs backup back up restore daily copy start at login boot systemd service",
  secrets:
    "secret token key password env environment variable credential api keys agents may use",
  computers:
    "computer machine server remote ssh heavy work build run elsewhere laptop host",
  studios:
    "studio plugin extension screens folder video sleep shut down memory limits folders remove uninstall delete put back restore",
  about:
    "version update licences licenses credits built with updates releases stable dev claude code pi engine backend program mode both runs on switch",
};

/** The same for what a page has only while agents run on that program. */
const MODE_WORDS: Record<RunsOn, Partial<Record<PreferenceTab, string>>> = {
  pi: {
    tools: "web search code mode script sandbox memory timeout",
    conversations: "thresholds workers",
  },
  "claude-code": {
    about:
      "plan account mcp plugins default thinking background model titles naming summaries retries spending limits dollars share",
  },
};

/** Their rows are there on Claude Code only with an account they are for, so there only the page is found. */
const MAY_BE_MISSING: readonly string[] = [
  "tools.imageModel",
  "spending.day",
  "spending.month",
  "spending.share",
];

/** Parts of pages that are not declared settings. */
const EXTRAS: readonly (Omit<SearchEntry, "where"> & {
  tab: PreferenceTab;
  runsOn?: RunsOn;
})[] = [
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
    id: "x.prompts",
    title: "Saved prompts",
    tab: "instructions",
    words: "template snippet reuse message slash",
  },
  {
    id: "x.models",
    title: "Models",
    tab: "providers",
    words: "enable model list sign in",
  },
  {
    id: "x.browsers",
    title: "Signed-in browsers",
    tab: "advanced",
    words: "sessions devices sign out security account",
  },
  {
    id: "x.fonts",
    title: "Fonts",
    tab: "appearance",
    words: "typeface upload interface code mono",
  },
  {
    id: "x.code-mode",
    title: "Code mode",
    tab: "tools",
    words: "script sandbox memory timeout",
    runsOn: "pi",
  },
  {
    id: "x.archived",
    title: "Archived conversations",
    tab: "conversations",
    words: "restore delete archive",
  },
  {
    id: "x.licences",
    title: "Open-source licences",
    tab: "about",
    words: "licenses credits packages",
  },
];

const titleOf = (tab: PreferenceTab) =>
  tab === "advanced"
    ? "General"
    : (PREFERENCE_TABS.find((item) => item.id === tab)?.title ?? tab);

/** All that can be found while agents run on this program: nothing that leads to what is not shown. */
export function searchEntries(
  projects: readonly Project[],
  mode: RunsOn,
): SearchEntry[] {
  const onClaudeCode = mode === "claude-code";
  const wordsOf = (tab: PreferenceTab) =>
    [PAGE_WORDS[tab], MODE_WORDS[mode][tab]].filter(Boolean).join(" ");
  const pages: SearchEntry[] = PREFERENCE_TABS.map((page) => ({
    id: `page.${page.id}`,
    title: page.id === "advanced" ? "General" : page.title,
    tab: page.id,
    where: page.place === "client" ? HERE : "Machine",
    words: wordsOf(page.id),
  }));
  const settings: SearchEntry[] = (SETTINGS as readonly SettingDefinition[])
    .filter(
      (setting) =>
        setting.hidden !== true &&
        countsOn(setting, mode) &&
        !(onClaudeCode && MAY_BE_MISSING.includes(setting.key)),
    )
    .map((setting) => {
      const tab =
        (onClaudeCode ? setting.tabOnClaudeCode : undefined) ?? setting.tab;
      return {
        id: `setting.${setting.key}`,
        title: worded(setting.title),
        tab,
        where: titleOf(tab),
        words: `${setting.description} ${setting.key.replace(/[.]/g, " ")} ${wordsOf(tab)}`,
        setting: setting.key,
      };
    });
  const extras = EXTRAS.filter((entry) => countsOn(entry, mode)).map(
    ({ runsOn: _runsOn, ...entry }) => ({
      ...entry,
      where: titleOf(entry.tab),
    }),
  );
  const projectPages: SearchEntry[] = projects.map((project) => ({
    id: `project.${project.id}`,
    title: `${project.name} settings`,
    project: project.id,
    where: "Project",
    words: "project model thinking hooks instructions tools skills",
  }));
  return [...pages, ...settings, ...extras, ...projectPages].filter(
    ({ tab }) => tab === undefined || tabNow(tab, onClaudeCode) === tab,
  );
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
