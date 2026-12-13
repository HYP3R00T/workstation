// Skills for conversations: which are on (switches at the defaults, a project and a conversation, like tools), the
// skills list the model gets in its prompt under a size budget, and `/skill:name`, which puts a skill into the owner's message. The design note is
// docs/discovery/advanced-controls-skills-workflows.md, section 4.
import { readFile } from "node:fs/promises";
import type {
  FolderFile,
  SkillSource,
  SkillState,
} from "@workstation/protocol";
import { defineExtension, type Extension, section } from "../engine/durable.ts";
import { prompts } from "../prompts/registry.ts";
import { folderFilesSection } from "./folder-files.ts";
import { type FoundSkill, listingLine, skillFiles } from "./scan.ts";

/** The tool that reads a skill's file; the skills list is offered only with it. */
export const READ_TOOL = "read";

/** Skill switches by name, one level of them. */
export type SkillSwitches = Readonly<Record<string, boolean>>;
export type SkillLevels = {
  defaults?: SkillSwitches | undefined;
  project?: SkillSwitches | undefined;
  conversation?: SkillSwitches | undefined;
};

/** A found skill with its switch for one conversation. */
export type ResolvedSkill = SkillState & { dir: string };

/** Each skill's switch: a found, usable skill the model may call is on unless a level switches it off. */
export function resolveSkills(
  skills: readonly FoundSkill[],
  levels: SkillLevels,
): ResolvedSkill[] {
  return skills.map((skill) => {
    let enabled = skill.status === "ok" && skill.modelInvocable;
    let source: SkillSource = "skill";
    if (skill.status === "ok")
      for (const [level, switches] of [
        ["defaults", levels.defaults],
        ["project", levels.project],
        ["conversation", levels.conversation],
      ] as const) {
        const value = switches?.[skill.name];
        if (value !== undefined) {
          enabled = value;
          source = level;
        }
      }
    return { ...skill, enabled, source };
  });
}

/** The default budget of the skills list when the model's window is unknown: 2% of 200,000 tokens. */
const DEFAULT_WINDOW = 200_000;
/** Descriptions are cut to these lengths, in turn, before skills are dropped. */
const SHORTER = [240, 100] as const;

/**
 * The skills list for the prompt, within about 2% of the context window. Descriptions are shortened first; if that
 * is not enough, the furthest skills (lowest precedence) are dropped and returned in `dropped`.
 */
export function skillsList(
  skills: readonly ResolvedSkill[],
  window: number | undefined,
): { text: string | undefined; dropped: string[] } {
  const listed = skills.filter(
    (skill) => skill.enabled && skill.modelInvocable && skill.status === "ok",
  );
  if (listed.length === 0) return { text: undefined, dropped: [] };
  const budget = Math.floor((window ?? DEFAULT_WINDOW) * 0.02 * 4);
  const cut = (text: string, max: number) =>
    text.length <= max ? text : `${text.slice(0, max - 1).trimEnd()}…`;
  let lines = listed.map((skill) => listingLine(skill));
  const size = () => lines.reduce((sum, line) => sum + line.length + 1, 0);
  for (const max of SHORTER) {
    if (size() <= budget) break;
    lines = listed.map((skill) =>
      listingLine(skill, cut(skill.description, max)),
    );
  }
  const dropped: string[] = [];
  while (size() > budget && lines.length > 1) {
    lines.pop();
    dropped.push(listed[lines.length]?.name ?? "");
  }
  const text = [prompts.text("skills.preface"), "", ...lines].join("\n");
  return { text, dropped: dropped.reverse() };
}

/** What one conversation's skills section needs, looked up by conversation. */
export type ConversationSkills = {
  skills: ResolvedSkill[];
  folderFiles: FolderFile[];
  /** The model's context window, for the list's budget. */
  window: number | undefined;
};

export type SkillLookup = (
  conversationId: number,
) => Promise<ConversationSkills | undefined>;

/** A skill's instructions, as `/skill:name` and `$name` give them to the model. */
export async function skillText(skill: FoundSkill): Promise<string> {
  const body = await readFile(skill.path, "utf8");
  const files = (await skillFiles(skill.dir)).filter(
    (file) => file !== "SKILL.md",
  );
  return [
    `<skill name="${skill.name}" location="${skill.path}">`,
    `References are relative to ${skill.dir}.`,
    ...(skill.fork === true
      ? [
          "",
          `This skill runs in a subagent: do not follow it yourself. Call the subagent tool${skill.agent === undefined ? "" : ` with agent "${skill.agent}"`} and give it the skill's instructions below, with the person's request, as the task, then use its answer.`,
        ]
      : []),
    ...(skill.delegate !== undefined
      ? [
          "",
          `This skill is written for ${skill.delegate}: call the delegate tool with agent "${skill.delegate}" and give it the skill's instructions below, with the person's request, as the task. Tell the person you handed it over.`,
        ]
      : skill.group === "claude" ||
          skill.group === "codex" ||
          skill.group === "gemini"
        ? [
            "",
            `This skill comes from ${skill.group}'s own folder and may name tools only that agent has. Follow it yourself with the tools you have. Do not hand it to another coding agent with the delegate tool unless the person asks you to; if you cannot do it here, say what is missing and let the person decide.`,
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

/** `/skill:name [text]`: the skill's instructions, then the owner's text. Undefined when the text is not that. */
export async function expandSkillCommand(
  text: string,
  skills: readonly FoundSkill[],
): Promise<
  { text: string; enable?: string[] } | { missing: string } | undefined
> {
  const match = /^\/skill:([A-Za-z0-9._-]+)(?:\s+([\s\S]*))?$/.exec(
    text.trim(),
  );
  if (match === null) return undefined;
  const name = match[1] ?? "";
  const skill = skills.find(
    (item) => item.name === name && item.status === "ok",
  );
  if (skill === undefined) return { missing: name };
  const rest = match[2]?.trim() ?? "";
  return {
    text: [await skillText(skill), ...(rest === "" ? [] : ["", rest])].join(
      "\n",
    ),
    ...(skill.enableToolGroups === undefined
      ? {}
      : { enable: skill.enableToolGroups }),
  };
}

/**
 * `$name` anywhere in the owner's text names a skill: each one found gets its instructions put before the text, which
 * stays as typed. A `$` that names no skill (a price, a shell variable) is left alone; with none found, undefined.
 */
export async function expandSkillMentions(
  text: string,
  skills: readonly FoundSkill[],
): Promise<{ text: string; enable?: string[] } | undefined> {
  const names = [
    ...new Set(
      [...text.matchAll(/(?<![\w$])\$([A-Za-z0-9][A-Za-z0-9._-]*)/g)].map(
        (match) => (match[1] ?? "").replace(/[.-]+$/, ""),
      ),
    ),
  ];
  const used = names
    .map((name) =>
      skills.find((item) => item.name === name && item.status === "ok"),
    )
    .filter((skill): skill is FoundSkill => skill !== undefined);
  if (used.length === 0) return undefined;
  const loaded = await Promise.all(used.map((skill) => skillText(skill)));
  const enable = [
    ...new Set(used.flatMap((skill) => skill.enableToolGroups ?? [])),
  ];
  return {
    text: [...loaded, "", text.trim()].join("\n"),
    ...(enable.length === 0 ? {} : { enable }),
  };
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
      section("skills", async (input) => {
        const canRead = input.agent.tools.some(
          (tool) => tool.name === READ_TOOL,
        );
        if (!canRead) return undefined;
        const found = await lookup(input.conversationId);
        if (found === undefined) return undefined;
        return skillsList(found.skills, found.window).text;
      }),
      section("folder_files", async (input) => {
        const found = await lookup(input.conversationId);
        return found === undefined
          ? undefined
          : folderFilesSection(found.folderFiles);
      }),
    ],
  });
}
