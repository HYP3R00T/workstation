// Skills for conversations: which are on (switches at the defaults, a project and a conversation, like tools), the
// skills list the model gets in its prompt under a size budget, and `/skill:name`, which puts a skill into the owner's message. The design note is
// docs/designs/agents.md

import { basename } from "node:path";
import type {
  FolderFile,
  SkillSource,
  SkillState,
} from "@workstation/protocol";
import { prompts } from "../../base/prompts/registry.ts";
import type { FoundSkill } from "../../base/shared/found-skill.ts";
import { pluginSwitch } from "../../base/shared/plugins.ts";
import { shortList } from "../../base/shared/short-list.ts";
import { switchAt } from "../../base/shared/switches.ts";
import {
  defineExtension,
  type Extension,
  section,
} from "../../models/engine/durable.ts";
import { readOpen } from "../../safety/fence/guard.ts";
import { folderFilesSection } from "./folder-files.ts";
import { listingLine, listingRoot, skillFiles } from "./scan.ts";

/** The tool that reads a skill's file; the skills list is offered only with it. */
export const READ_TOOL = "read";

/** Skill switches by name, one level of them. */
type SkillSwitches = Readonly<Record<string, boolean>>;
type SkillLevels = {
  defaults?: SkillSwitches | undefined;
  project?: SkillSwitches | undefined;
  conversation?: SkillSwitches | undefined;
};

/** A found skill with its switch for one conversation. */
type ResolvedSkill = SkillState & { dir: string };

/**
 * Each skill's switch: a found, usable skill the model may call is on unless a level switches it off. A plugin's goes
 * with its plugin, whose switch is among those of the tools (`plugins`).
 */
export function resolveSkills(
  skills: readonly FoundSkill[],
  levels: SkillLevels,
  plugins: SkillLevels = {},
): ResolvedSkill[] {
  return skills.map((skill) => {
    if (skill.plugin !== undefined && skill.status === "ok")
      return {
        ...skill,
        ...pluginSwitch<SkillSource>(skill.plugin, plugins, "skill"),
      };
    // A skill that cannot be used has no switch.
    const { enabled, source } = switchAt<SkillSource>(
      skill.name,
      skill.status === "ok" ? levels : {},
      skill.status === "ok" && skill.modelInvocable,
      "skill",
    );
    return { ...skill, enabled, source };
  });
}

/**
 * The skills list for the prompt: under each skills folder, one line per skill with its name and what it is for (see
 * `listingLine`), nearest first. When there are many, the further ones are only named, and then only counted
 * (base/shared/short-list.ts); those counted are returned in `dropped`.
 */
export function skillsList(
  skills: readonly ResolvedSkill[],
  window?: number,
): { text: string | undefined; dropped: string[] } {
  const listed = skills.filter(
    (skill) => skill.enabled && skill.modelInvocable && skill.status === "ok",
  );
  if (listed.length === 0) return { text: undefined, dropped: [] };
  const { lines, rest, left } = shortList(
    listed,
    listingLine,
    listed.length === 1 ? "skill" : "skills",
    // A small model has less to spare.
    window === undefined ? undefined : Math.min(4_000, Math.floor(window / 12)),
  );
  // Each folder is named once, above its skills, in the order its first skill comes.
  const roots = new Map<string, string[]>();
  for (const skill of lines) {
    const root = listingRoot(skill);
    roots.set(root, [...(roots.get(root) ?? []), listingLine(skill)]);
  }
  const text = [
    prompts.text("skills.preface"),
    ...[...roots].flatMap(([root, all]) => ["", `In ${root}:`, ...all]),
    ...(rest === undefined ? [] : ["", rest]),
  ].join("\n");
  return { text, dropped: left };
}

/** What one conversation's skills section needs, looked up by conversation. */
export type ConversationSkills = {
  skills: ResolvedSkill[];
  folderFiles: FolderFile[];
  /** Those the program that answers lists and runs itself, so the prompt does not name them. */
  itself: ReadonlySet<string>;
  /** The model's context window, for the list's budget. */
  window: number | undefined;
};

type SkillLookup = (
  conversationId: number,
) => Promise<ConversationSkills | undefined>;

/** A skill's instructions, as `/skill:name` and `$name` give them to the model. */
export async function skillText(skill: FoundSkill): Promise<string> {
  const text = await readOpen(skill.path);
  // What a plugin calls its own folder.
  const body =
    skill.plugin === undefined
      ? text
      : text.replace(/\$\{CLAUDE_PLUGIN_ROOT\}/g, () => skill.root);
  const files =
    basename(skill.path) === "SKILL.md"
      ? (await skillFiles(skill.dir)).filter((file) => file !== "SKILL.md")
      : [];
  return [
    `<skill name="${skill.name}" location="${skill.path}">`,
    `References are relative to ${skill.dir}.`,
    ...(skill.fork === true
      ? [
          "",
          `This skill runs in a subagent: do not follow it yourself. Call the agent tool${skill.agent === undefined ? "" : ` with agent "${skill.agent}"`} and give it the skill's instructions below, with the person's request, as the task, then use its answer.`,
        ]
      : []),
    ...(skill.group === "claude" ||
    skill.group === "plugin" ||
    skill.group === "codex" ||
    skill.group === "gemini"
      ? [
          "",
          `This skill comes from ${skill.plugin === undefined ? `${skill.group}'s own folder` : "a Claude Code plugin"} and may name tools only that agent has. Follow it yourself with the tools you have. If you cannot do it here, say what is missing and let the person decide.`,
        ]
      : []),
    "",
    body.trim(),
    "</skill>",
    ...(files.length === 0
      ? []
      : [
          "",
          `Other files in ${skill.dir}:`,
          ...files.map((file) => `- ${file}`),
        ]),
  ].join("\n");
}

/** A skill's name in a message, with the plugin's before it where one brought it. */
const NAMED = "[A-Za-z0-9](?:[A-Za-z0-9._-]|:(?=[A-Za-z0-9]))*";
const COMMAND = new RegExp(`^/skill:(${NAMED})(?:\\s+([\\s\\S]*))?$`);
const MENTION = new RegExp(`(?<![\\w$])\\$(${NAMED})`, "g");

/** What Claude Code calls a skill it runs itself; undefined for one whose text goes along instead. */
export type CallAs = (skill: FoundSkill) => string | undefined;

/** The skills' texts, or the names Claude Code runs them by, round the owner's text. */
async function withSkills(
  skills: readonly FoundSkill[],
  text: string,
  callAs: CallAs,
): Promise<{ text: string }> {
  const texts = skills.filter((skill) => callAs(skill) === undefined);
  const calls = skills.flatMap((skill) => callAs(skill) ?? []);
  const loaded = await Promise.all(texts.map((skill) => skillText(skill)));
  const parts = [
    loaded.join("\n"),
    text,
    calls.length === 0
      ? ""
      : prompts.text("skills.call", {
          names: `the skill${calls.length === 1 ? "" : "s"} ${calls.join(", ")}`,
        }),
  ];
  return { text: parts.filter((part) => part !== "").join("\n\n") };
}

/** `/skill:name [text]`: the skill, then the owner's text. Undefined when the text is not that. */
export async function expandSkillCommand(
  text: string,
  skills: readonly FoundSkill[],
  callAs: CallAs = () => undefined,
): Promise<{ text: string } | { missing: string } | undefined> {
  const match = COMMAND.exec(text.trim());
  if (match === null) return undefined;
  const name = match[1] ?? "";
  const skill = skills.find(
    (item) => item.name === name && item.status === "ok",
  );
  if (skill === undefined) return { missing: name };
  return withSkills([skill], match[2]?.trim() ?? "", callAs);
}

/**
 * `$name` anywhere in the owner's text names a skill: each one found gets its instructions put before the text, which
 * stays as typed, or is called by the program that has it. A `$` that names no skill (a price, a shell variable) is
 * left alone; with none found, undefined.
 */
export async function expandSkillMentions(
  text: string,
  skills: readonly FoundSkill[],
  callAs: CallAs = () => undefined,
): Promise<{ text: string } | undefined> {
  const names = new Set(
    [...text.matchAll(MENTION)].map((match) =>
      (match[1] ?? "").replace(/[.-]+$/, ""),
    ),
  );
  const used = [...names]
    .map((name) =>
      skills.find((item) => item.name === name && item.status === "ok"),
    )
    .filter((skill): skill is FoundSkill => skill !== undefined);
  return used.length === 0 ? undefined : withSkills(used, text.trim(), callAs);
}

/**
 * The prompt sections for the skills list and the folder's instruction files. The model loads a skill by reading its
 * SKILL.md at the path the list gives, so the list is shown only where `read` is offered; the instruction files always
 * are.
 */
export function skillsExtension(lookup: SkillLookup): Extension {
  return defineExtension({
    name: "workstation-skills",
    sections: [
      section("folder_files", async (input) => {
        const found = await lookup(input.conversationId);
        return found === undefined
          ? undefined
          : folderFilesSection(found.folderFiles);
      }),
      section("skills", async (input) => {
        const canRead = input.agent.tools.some(
          (tool) => tool.name === READ_TOOL,
        );
        if (!canRead) return undefined;
        const found = await lookup(input.conversationId);
        if (found === undefined) return undefined;
        return skillsList(
          found.skills.filter(({ name }) => !found.itself.has(name)),
          found.window,
        ).text;
      }),
    ],
  });
}
