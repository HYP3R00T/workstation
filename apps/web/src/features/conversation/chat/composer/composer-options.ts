// The rows of the list above the message box for what is being typed.

import {
  type ProjectPaths,
  type SavedPrompt,
  SKILL_GROUPS,
} from "@workstation/protocol";
import type { Command } from "@/commands/registry.ts";
import { groupTitle } from "@/features/agent/switches/skill-groups.ts";
import type { AgentRef } from "@/state/conversations/agents.ts";
import type { SkillRef } from "@/state/conversations/skills.ts";
import { type Trigger, writePath } from "./composer-tokens.ts";
import type { Option } from "./SuggestionList.tsx";

/** What the list is called. */
export function listLabel({
  valued,
  typed,
  trigger,
}: Pick<Setting, "valued" | "typed" | "trigger">): string {
  if (valued !== undefined) return valued.command.title;
  if (typed !== undefined) return "Commands and prompts";
  if (trigger?.kind === "agent") return "Agents";
  return trigger?.kind === "skill" ? "Skills" : "Files and folders";
}

type Named = { name: string };

const nameHas = (query: string) => (item: Named) =>
  item.name.toLowerCase().includes(query.toLowerCase());

/** Names that begin with what is typed come before those that only contain it. */
const startsFirst = (query: string, a: Named, b: Named) => {
  const starts = (item: Named) =>
    Number(item.name.toLowerCase().startsWith(query.toLowerCase()));
  return starts(b) - starts(a);
};

type Setting = {
  /** A command whose values are listed, and what is typed after its name. */
  valued: { command: Command; query: string } | undefined;
  /** The slash name being typed, and the commands that match it. */
  typed: string | undefined;
  suggestions: readonly { name: string; command: Command }[];
  /** The owner's saved prompts. */
  prompts: readonly SavedPrompt[];
  /** The `#`, `$` or `@` word being typed. */
  trigger: Trigger | undefined;
  agents: readonly AgentRef[];
  activeAgent: string | undefined;
  skills: readonly SkillRef[];
  paths: ProjectPaths | undefined;
  setDraft: (text: string) => void;
  /** Puts text in the box in place of what is there. */
  put: (text: string) => void;
  runSlash: (name: string) => unknown;
  switchAgent: (name: string | null) => Promise<void>;
  replaceToken: (start: number, text: string) => void;
};

export function suggestionRows({
  valued,
  typed,
  suggestions,
  prompts,
  trigger,
  agents,
  activeAgent,
  skills,
  paths,
  setDraft,
  put,
  runSlash,
  switchAgent,
  replaceToken,
}: Setting): Option[] {
  return valued !== undefined
    ? (valued.command.choices?.() ?? [])
        .filter((item) => item.label.toLowerCase().includes(valued.query))
        .map((item) => ({
          key: item.id,
          label: item.label,
          hint: "",
          icon: "command" as const,
          checked: item.current,
          choose: () => {
            setDraft("");
            item.pick();
          },
        }))
    : typed !== undefined
      ? [
          ...suggestions.map(({ name, command }) => ({
            key: name,
            label: name,
            hint: command.title,
            icon: "command" as const,
            complete: command.choices === undefined ? name : `${name} `,
            // A command with values opens them here; one without runs.
            choose: () =>
              command.choices === undefined
                ? runSlash(name)
                : setDraft(`${name} `),
          })),
          ...prompts
            .filter((prompt) =>
              `/${prompt.name}`.startsWith(typed.toLowerCase()),
            )
            .map((prompt) => ({
              key: `prompt ${prompt.name}`,
              label: `/${prompt.name}`,
              hint: prompt.text.split("\n", 1)[0] ?? "",
              tag: "Prompt",
              icon: "command" as const,
              choose: () => put(prompt.text),
            })),
          // One order for both; of the same name, the command comes first.
        ].sort((a, b) => a.label.localeCompare(b.label))
      : trigger?.kind === "agent"
        ? [
            ...(activeAgent !== undefined && trigger.query === ""
              ? [
                  {
                    key: "#",
                    label: "#",
                    hint: `Be yourself again, without ${activeAgent}`,
                    tag: "",
                    icon: "agent" as const,
                    choose: () => void switchAgent(null),
                  },
                ]
              : []),
            ...agents
              .filter(nameHas(trigger.query))
              .sort(
                (a, b) =>
                  startsFirst(trigger.query, a, b) ||
                  a.name.localeCompare(b.name),
              )
              .map((agent) => ({
                key: agent.name,
                label: agent.name,
                hint: agent.description,
                tag: agent.mode === "ask" ? "Subagent" : "",
                icon: "agent" as const,
                face: agent,
                choose: () => replaceToken(trigger.start, `#${agent.name} `),
              })),
          ]
        : trigger?.kind === "skill"
          ? skills
              .filter(nameHas(trigger.query))
              .sort(
                (a, b) =>
                  startsFirst(trigger.query, a, b) ||
                  SKILL_GROUPS.findIndex((group) => group.id === a.group) -
                    SKILL_GROUPS.findIndex((group) => group.id === b.group) ||
                  a.name.localeCompare(b.name),
              )
              .map((skill) => ({
                key: skill.name,
                label: skill.name,
                hint: skill.description,
                tag: skill.group === undefined ? "" : groupTitle(skill.group),
                icon: "skill" as const,
                choose: () => replaceToken(trigger.start, `$${skill.name} `),
              }))
          : trigger?.kind === "path" && paths !== undefined
            ? paths.entries.map((entry) => ({
                key: entry.path,
                label: entry.path,
                hint: "",
                icon: entry.dir ? ("folder" as const) : ("file" as const),
                // A folder keeps the list open to go further in; a file ends the mention.
                choose: () =>
                  replaceToken(
                    trigger.start,
                    entry.dir
                      ? `${writePath(entry.path).replace(/"$/, "")}`
                      : `${writePath(entry.path)} `,
                  ),
              }))
            : [];
}
