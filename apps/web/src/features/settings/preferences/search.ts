// Finding any setting by name: every Preferences page, every declared setting, the parts of pages that are not plain
// settings (skill folders, saved prompts, themes…) and each project's settings page, each with words it is also known by.
// Used by the search box in Preferences and by the command palette; choosing one opens its page and highlights it.
import type { Project } from "@workstation/protocol";
import {
  PREFERENCE_TABS,
  type PreferenceTab,
  SETTINGS,
  type SettingDefinition,
} from "@workstation/protocol/settings";
import { worded } from "@/lib/window-words.ts";
import { countsOn, type RunsOn } from "@/state/settings/mode.ts";
import { GROUP_TITLES } from "./group-titles.ts";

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
    "theme colour color accent dark light font fonts typeface look home themes scenes reading",
  behaviour:
    "application notifications notify alerts toast desktop badge tab title count screen window typing spell check send enter start",
  keyboard: "keys shortcuts hotkeys bindings every command",
  system:
    "general advanced version update updates releases stable dev logging log level folder workstation open in terminal editor folders apps logs backup back up restore daily copy start at login boot systemd service name access permission edit everything undo",
  connect:
    "phone mobile android qr code scan another computer laptop tablet home network wifi wi-fi lan tailscale remote sessions browsers sign out devices security",
  providers:
    "models provider api key sign in login openai anthropic thinking fast titles naming retries accounts claude code pi engine backend program mode both runs on switch background summaries learning image sound video",
  conversations:
    "compaction summary summarize window tokens context limit turns queue steering follow-up archive archived delete answers default model thinking start as global learning learn memory notes review past work corrections search meaning saved prompts",
  plugins:
    "plugin marketplace package bundle extension install claude code skills agents servers hooks",
  skills: "skill folders paths roots SKILL.md reusable instructions",
  agentdefs:
    "agents subagents sub-agents personas persona role specialist team schedule voice tone avatar workers reviewers explorer egm .claude .agents definitions hash be ask built-in your own",
  mcp: "mcp server model context protocol service connection connections connector sign in tools gmail calendar drive github",
  hooks:
    "hook guard rule before after tool message automatic check stop ask command decision runs",
  tools:
    "tool switch description rtk shorter output command line clis other computers",
  secrets:
    "secret token key password env environment variable credential api keys agents may use",
  coordinator:
    "assistant coordinator profile avatar athena instructions sections name face own personality personalization style tone voice memory notes",
  studios:
    "studio plugin extension screens folder video sleep shut down memory limits folders remove uninstall delete put back restore widget widgets card home dashboard glance",
  about:
    "version licence licences licenses credits built with photography product",
};

/** The same for what a page has only while agents run on that program. */
const MODE_WORDS: Record<RunsOn, Partial<Record<PreferenceTab, string>>> = {
  pi: {
    tools: "web search code mode script sandbox memory timeout",
    conversations: "thresholds workers",
  },
  "claude-code": {
    providers: "plan account spending limits dollars share",
  },
};

/** Their rows are there on Claude Code only with an account they are for, so there only the page is found. */
const MAY_BE_MISSING: readonly string[] = [
  "tools.imageModel",
  "tools.decisionModel",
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
    id: "x.name",
    title: "Your name",
    tab: "system",
    words: "nickname call me about you personalization",
  },
  {
    id: "x.meaning",
    title: "Search by meaning",
    tab: "conversations",
    words: "find other words model",
  },
  {
    id: "x.models",
    title: "Models",
    tab: "providers",
    words: "enable model list sign in",
    runsOn: "pi",
  },
  {
    id: "x.browsers",
    title: "Connected devices",
    tab: "connect",
    words: "signed-in browsers sessions sign out security account lost phone",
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
    id: "x.prompts",
    title: "Saved prompts",
    tab: "conversations",
    words: "template snippet reuse message slash",
  },
  {
    id: "x.sound",
    title: "Sound and video",
    tab: "providers",
    words:
      "speech to text to speech read aloud narration voice transcribe recording call dictate dictation microphone whisper film clip elevenlabs engine",
  },
  {
    id: "x.widgets",
    title: "Widgets",
    tab: "studios",
    words: "card home dashboard glance refresh command file",
  },
  {
    id: "x.computers",
    title: "Other computers",
    tab: "tools",
    words:
      "machine server remote ssh heavy work build run elsewhere laptop host",
  },
  {
    id: "x.updates",
    title: "Updates",
    tab: "system",
    words: "version new release check",
  },
  {
    id: "x.licences",
    title: "Open-source licences",
    tab: "about",
    words: "licenses credits packages",
  },
];

const titleOf = (tab: PreferenceTab) =>
  PREFERENCE_TABS.find((item) => item.id === tab)?.title ?? tab;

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
    title: page.title,
    tab: page.id,
    where: GROUP_TITLES[page.group === "about" ? "app" : page.group],
    words: wordsOf(page.id),
  }));
  const settings: SearchEntry[] = (SETTINGS as readonly SettingDefinition[])
    .filter(
      (setting) =>
        setting.hidden !== true &&
        countsOn(setting, mode) &&
        !(onClaudeCode && MAY_BE_MISSING.includes(setting.key)),
    )
    .map((setting) => ({
      id: `setting.${setting.key}`,
      title: worded(setting.title),
      tab: setting.tab,
      where: titleOf(setting.tab),
      words: `${setting.description} ${setting.key.replace(/[.]/g, " ")} ${wordsOf(setting.tab)}`,
      setting: setting.key,
    }));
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
