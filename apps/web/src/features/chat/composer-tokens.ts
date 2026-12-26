// What the text of a message is being typed into: a slash command, an `#agent`, a `$skill` or an `@path`.

/** The slash command a draft names, such as "/model", when the draft is only that. */
export function slashName(draft: string): string | undefined {
  const text = draft.trim();
  return /^\/[\w:.-]*$/.test(text) ? text : undefined;
}

/** What the caret is in the middle of typing, when it is a leading `#agent`, a `$skill` or an `@path`. */
export type Trigger = {
  kind: "agent" | "skill" | "path";
  start: number;
  query: string;
};

/** A draft that is only `#name` or `#`: it switches the agent and sends nothing. */
export function lonelyAgent(draft: string): string | undefined {
  return /^#([A-Za-z0-9._-]*)$/.exec(draft.trim())?.[1];
}

export function triggerAt(draft: string, caret: number): Trigger | undefined {
  const before = draft.slice(0, caret);
  const agent = /^(\s*)#([\w.-]*)$/.exec(before);
  if (agent !== null)
    return {
      kind: "agent",
      start: (agent[1] ?? "").length,
      query: agent[2] ?? "",
    };
  const skill = /(?<![\w$])\$([\w.:-]*)$/.exec(before);
  if (skill !== null)
    return { kind: "skill", start: skill.index, query: skill[1] ?? "" };
  const quoted = /(?<![\w@])@"([^"\n]*)$/.exec(before);
  if (quoted !== null)
    return { kind: "path", start: quoted.index, query: quoted[1] ?? "" };
  const path = /(?<![\w@])@([^\s"@]*)$/.exec(before);
  if (path !== null)
    return { kind: "path", start: path.index, query: path[1] ?? "" };
  return undefined;
}

/** A path as it is written in a message: quoted when it has spaces. */
export function writePath(path: string): string {
  return /\s/.test(path) ? `@"${path}"` : `@${path}`;
}
