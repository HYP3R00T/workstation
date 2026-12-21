// Finding `$skill`, `@path` and a leading `#agent` in a message's text. Pure, so it can be tested without React. A `$`
// counts only when it names a skill that exists (so "$5" stays plain); an `@` is a path, relative to the project's
// folder, written `@src/main.ts` or, when it has spaces, `@"my folder/a file.md"`; a `#` counts only at the start of the
// message and only when it names an agent that exists.

export type Mention = {
  kind: "skill" | "path" | "agent";
  start: number;
  end: number;
};

const NONE: ReadonlySet<string> = new Set();
const SKILL = /(?<![\w$])\$([A-Za-z0-9][A-Za-z0-9._-]*)/g;
const PATH = /(?<![\w@])@(?:"[^"\n]+"|[^\s"@]+)/g;
const AGENT = /^(\s*)#([A-Za-z0-9][A-Za-z0-9._-]*)/;

/** The mentions in `text`, in order. A trailing dot or comma is not part of a skill's name. */
export function findMentions(
  text: string,
  skills: ReadonlySet<string>,
  agents: ReadonlySet<string> = NONE,
): Mention[] {
  const found: Mention[] = [];
  const leading = AGENT.exec(text);
  if (leading !== null) {
    const name = (leading[2] ?? "").replace(/[.-]+$/, "");
    if (agents.has(name))
      found.push({
        kind: "agent",
        start: (leading[1] ?? "").length,
        end: (leading[1] ?? "").length + 1 + name.length,
      });
  }
  for (const match of text.matchAll(SKILL)) {
    const name = (match[1] ?? "").replace(/[.-]+$/, "");
    if (!skills.has(name)) continue;
    found.push({
      kind: "skill",
      start: match.index,
      end: match.index + 1 + name.length,
    });
  }
  for (const match of text.matchAll(PATH)) {
    found.push({
      kind: "path",
      start: match.index,
      end: match.index + match[0].length,
    });
  }
  return found.sort((a, b) => a.start - b.start);
}

/** Whether the mention `@path` (or `@"a path"`) names a folder, which the list writes with a closing slash. */
export function isFolderMention(text: string): boolean {
  return /\/"?$/.test(text);
}
