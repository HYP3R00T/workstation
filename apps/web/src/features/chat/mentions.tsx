// `$skill` and `@path` in a message: found in the text, and drawn as marked words in the message box and in sent
// messages. A `$` counts only when it names a skill that exists (so "$5" stays plain); an `@` is a path, relative to the
// project's folder, written `@src/main.ts` or, when it has spaces, `@"my folder/a file.md"`.
import type { SkillGroup } from "@workstation/protocol";
import { createContext, type ReactNode, useContext, useMemo } from "react";
import { cn } from "@/lib/utils.ts";

export type SkillRef = {
  name: string;
  description: string;
  /** The group it belongs to, shown beside it in the `$` list. */
  group?: SkillGroup;
};

export type Mention = {
  kind: "skill" | "path";
  start: number;
  end: number;
};

const SKILL = /(?<![\w$])\$([A-Za-z0-9][A-Za-z0-9._-]*)/g;
const PATH = /(?<![\w@])@(?:"[^"\n]+"|[^\s"@]+)/g;

/** The mentions in `text`, in order. A trailing dot or comma is not part of a skill's name. */
export function findMentions(
  text: string,
  skills: ReadonlySet<string>,
): Mention[] {
  const found: Mention[] = [];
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

/** How a mention is marked: a tinted background and a colour of its own (violet for a skill, blue for a path); no
 * change of weight or width, so the message box can draw it exactly under the text being typed. */
export const MENTION_CLASS = {
  skill:
    "rounded-[0.3em] bg-violet-500/15 text-violet-700 box-decoration-clone dark:bg-violet-400/20 dark:text-violet-300",
  path: "rounded-[0.3em] bg-sky-500/15 text-sky-700 box-decoration-clone dark:bg-sky-400/20 dark:text-sky-300",
} as const;

/** `text` with its mentions marked. */
export function MarkedText({
  text,
  skills,
  className,
}: {
  text: string;
  skills: ReadonlySet<string>;
  className?: string;
}) {
  const parts = useMemo(() => {
    const nodes: ReactNode[] = [];
    let at = 0;
    for (const mention of findMentions(text, skills)) {
      if (mention.start < at) continue;
      if (mention.start > at) nodes.push(text.slice(at, mention.start));
      nodes.push(
        <mark
          key={mention.start}
          data-mention={mention.kind}
          title={
            mention.kind === "skill"
              ? "A skill, put into this message"
              : "A path, relative to the project's folder"
          }
          className={cn(MENTION_CLASS[mention.kind])}
        >
          {text.slice(mention.start, mention.end)}
        </mark>,
      );
      at = mention.end;
    }
    if (at < text.length) nodes.push(text.slice(at));
    return nodes;
  }, [text, skills]);
  return <span className={className}>{parts}</span>;
}

const NONE: ReadonlySet<string> = new Set();
const SkillNames = createContext<ReadonlySet<string>>(NONE);

/** Tells the messages below which words are skills. */
export function SkillNamesProvider({
  skills,
  children,
}: {
  skills: readonly SkillRef[];
  children: ReactNode;
}) {
  const names = useMemo(
    () => new Set(skills.map((skill) => skill.name)),
    [skills],
  );
  return <SkillNames.Provider value={names}>{children}</SkillNames.Provider>;
}

export function useSkillNames(): ReadonlySet<string> {
  return useContext(SkillNames);
}
