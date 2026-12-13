// `$skill`, `@path` and a leading `#agent` in a message: found in the text, and drawn as marked words in the message box
// and in sent messages. A `$` counts only when it names a skill that exists (so "$5" stays plain); an `@` is a path,
// relative to the project's folder, written `@src/main.ts` or, when it has spaces, `@"my folder/a file.md"`; a `#` counts
// only at the start of the message and only when it names an agent that exists.
import type { SkillGroup } from "@workstation/protocol";
import { cn } from "@workstation/ui";
import { createContext, type ReactNode, useContext, useMemo } from "react";
import { findMentions } from "./mention-find.ts";

export { findMentions, type Mention } from "./mention-find.ts";

export type SkillRef = {
  name: string;
  description: string;
  /** The group it belongs to, shown beside it in the `$` list. */
  group?: SkillGroup;
};

const NONE: ReadonlySet<string> = new Set();

/** How a mention is marked: a tinted background and a colour of its own (violet for a skill, blue for a path); no
 * change of weight or width, so the message box can draw it exactly under the text being typed. */
export const MENTION_CLASS = {
  skill:
    "rounded-[0.3em] bg-violet-500/15 text-violet-700 box-decoration-clone dark:bg-violet-400/20 dark:text-violet-300",
  path: "rounded-[0.3em] bg-sky-500/15 text-sky-700 box-decoration-clone dark:bg-sky-400/20 dark:text-sky-300",
  agent:
    "rounded-[0.3em] bg-amber-500/15 text-amber-700 box-decoration-clone dark:bg-amber-400/20 dark:text-amber-300",
} as const;

/** `text` with its mentions marked. */
export function MarkedText({
  text,
  skills,
  agents = NONE,
  className,
}: {
  text: string;
  skills: ReadonlySet<string>;
  agents?: ReadonlySet<string>;
  className?: string;
}) {
  const parts = useMemo(() => {
    const nodes: ReactNode[] = [];
    let at = 0;
    for (const mention of findMentions(text, skills, agents)) {
      if (mention.start < at) continue;
      if (mention.start > at) nodes.push(text.slice(at, mention.start));
      nodes.push(
        <mark
          key={mention.start}
          data-mention={mention.kind}
          title={
            mention.kind === "skill"
              ? "A skill, put into this message"
              : mention.kind === "agent"
                ? "An agent: this conversation becomes it"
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
  }, [text, skills, agents]);
  return <span className={className}>{parts}</span>;
}

const SkillNames = createContext<ReadonlySet<string>>(NONE);
const AgentNames = createContext<ReadonlySet<string>>(NONE);

/** Tells the messages below which words are skills and which are agents. */
export function SkillNamesProvider({
  skills,
  agents = [],
  children,
}: {
  skills: readonly SkillRef[];
  agents?: readonly { name: string }[];
  children: ReactNode;
}) {
  const names = useMemo(
    () => new Set(skills.map((skill) => skill.name)),
    [skills],
  );
  const agentNames = useMemo(
    () => new Set(agents.map((agent) => agent.name)),
    [agents],
  );
  return (
    <SkillNames.Provider value={names}>
      <AgentNames.Provider value={agentNames}>{children}</AgentNames.Provider>
    </SkillNames.Provider>
  );
}

export function useSkillNames(): ReadonlySet<string> {
  return useContext(SkillNames);
}

export function useAgentNames(): ReadonlySet<string> {
  return useContext(AgentNames);
}
