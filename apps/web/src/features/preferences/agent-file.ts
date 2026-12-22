// An agent's file as a form and back: its front matter, field by field.

/** What the form edits. Empty strings and `undefined` lists are "not set": left out of the file. */
export type AgentForm = {
  name: string;
  description: string;
  instructions: string;
  tools: string[] | undefined;
  model: string;
  skills: string[] | undefined;
  mode: "" | "be" | "ask";
  tone: string;
  avatar: string;
  color: string;
  maxTurns: string;
  /** Tools it never has, whatever is switched on. */
  disallowedTools: string[] | undefined;
  /** Tools switched on for it without a switch. */
  on: string[] | undefined;
  /** Who its prompt lists: empty (none), `all`, or names separated by commas. */
  agents: string;
  /** The profile its children run as. */
  workers: string;
  /** Lines of the frontmatter the form has no field for, kept as written. */
  extra: [string, string][];
};

const KNOWN = [
  "name",
  "description",
  "tools",
  "model",
  "skills",
  "mode",
  "tone",
  "avatar",
  "color",
  "maxTurns",
  "disallowedTools",
  "on",
  "agents",
  "workers",
];

export const NEW_AGENT: AgentForm = {
  name: "new-agent",
  description: "",
  instructions: "You are ...",
  tools: undefined,
  model: "",
  skills: undefined,
  mode: "",
  tone: "",
  avatar: "",
  color: "",
  maxTurns: "",
  disallowedTools: undefined,
  on: undefined,
  agents: "",
  workers: "",
  extra: [],
};

const list = (value: string): string[] | undefined => {
  const items = value
    .replace(/^\[|\]$/g, "")
    .split(/\s*,\s*/)
    .map((item) => item.trim().replace(/^["']|["']$/g, ""))
    .filter((item) => item !== "");
  return items.length === 0 ? undefined : items;
};

/** The form from a file's text; a string says why it cannot be read. */
export function parseAgent(text: string): AgentForm | string {
  const match = /^﻿?---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/.exec(text);
  if (match === null)
    return "The file must start with a --- frontmatter block.";
  const fields = new Map<string, string>();
  const extra: [string, string][] = [];
  for (const line of (match[1] ?? "").split(/\r?\n/)) {
    const field = /^([A-Za-z][\w-]*):\s*(.*)$/.exec(line);
    if (field === null) {
      if (line.trim() !== "" && extra.length > 0 && /^\s/.test(line)) {
        const last = extra[extra.length - 1];
        if (last !== undefined) last[1] += `\n${line}`;
      } else if (line.trim() !== "")
        return `This line is not a "key: value": ${line.trim()}`;
      continue;
    }
    const key = field[1] ?? "";
    const value = field[2] ?? "";
    if (KNOWN.includes(key)) fields.set(key, value.trim());
    else extra.push([key, value]);
  }
  const mode = fields.get("mode")?.toLowerCase();
  return {
    name: fields.get("name") ?? "",
    description: fields.get("description") ?? "",
    instructions: text
      .slice(match[0].length)
      .replace(/^\r?\n/, "")
      .trimEnd(),
    tools: list(fields.get("tools") ?? ""),
    model: fields.get("model") ?? "",
    skills: list(fields.get("skills") ?? ""),
    mode: mode === "be" || mode === "ask" ? mode : "",
    tone: fields.get("tone") ?? "",
    avatar: fields.get("avatar") ?? "",
    color: fields.get("color") ?? "",
    maxTurns: fields.get("maxTurns") ?? "",
    disallowedTools: list(fields.get("disallowedTools") ?? ""),
    on: list(fields.get("on") ?? ""),
    agents: (list(fields.get("agents") ?? "") ?? []).join(", "),
    workers: fields.get("workers") ?? "",
    extra,
  };
}

/** The file's text from the form: only what is set is written. */
export function agentFile(form: AgentForm): string {
  const line = (key: string, value: string | undefined) =>
    value === undefined || value.trim() === ""
      ? []
      : [`${key}: ${value.replace(/\s*\r?\n\s*/g, " ").trim()}`];
  return [
    "---",
    `name: ${form.name.trim()}`,
    `description: ${form.description.replace(/\s*\r?\n\s*/g, " ").trim()}`,
    ...line("tools", form.tools?.join(", ")),
    ...line("model", form.model),
    ...line("skills", form.skills?.join(", ")),
    ...line("mode", form.mode),
    ...line("tone", form.tone),
    ...line("avatar", form.avatar),
    ...line("color", form.color),
    ...line("maxTurns", form.maxTurns),
    ...line("disallowedTools", form.disallowedTools?.join(", ")),
    ...line("on", form.on?.join(", ")),
    ...line("agents", form.agents),
    ...line("workers", form.workers),
    ...form.extra.map(([key, value]) => `${key}: ${value}`),
    "---",
    "",
    form.instructions.trim(),
    "",
  ].join("\n");
}

export const NAME = /^[a-z0-9][a-z0-9._-]{0,63}$/i;
