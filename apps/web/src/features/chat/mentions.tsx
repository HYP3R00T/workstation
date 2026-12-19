// `$skill`, `@path`, a leading `#agent` and links in a message: found in the text (tokens.ts), and drawn as chips with an
// icon in sent messages (here) and in the message box (TokenInput.tsx). A `$` counts only when it names a skill that exists (so "$5" stays plain); an `@` is a path,
// relative to the project's folder, written `@src/main.ts` or, when it has spaces, `@"my folder/a file.md"`; a `#` counts
// only at the start of the message and only when it names an agent that exists.
import type { SkillGroup } from "@workstation/protocol";
import { Hint } from "@workstation/ui";
import { createContext, type ReactNode, useContext, useMemo } from "react";
import { TOKEN_CLASS, TOKEN_ICON_CLASS, tokenIcon } from "./token-icons.tsx";
import { findTokens } from "./tokens.ts";

export { findMentions, type Mention } from "./mention-find.ts";

export type SkillRef = {
  name: string;
  description: string;
  /** The group it belongs to, shown beside it in the `$` list. */
  group?: SkillGroup;
};

const NONE: ReadonlySet<string> = new Set();

/** Text that takes no room and is not seen but is copied: the signs and addresses a token hides. */
const COPIED =
  "inline-block w-0 overflow-hidden align-baseline whitespace-nowrap";

/** `text` with its tokens (skills, agents, paths, links) drawn as chips. */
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
    for (const token of findTokens(text, { skills, agents })) {
      if (token.start > at) nodes.push(text.slice(at, token.start));
      const Icon = tokenIcon(token.icon);
      const word = text.slice(token.start, token.end);
      const chip = (
        <>
          <span className={TOKEN_ICON_CLASS}>
            <Icon aria-hidden="true" />
          </span>
          {token.atomic ? (
            <>
              <span aria-hidden="true" className={COPIED}>
                {word}
              </span>
              <span className="select-none">{token.label}</span>
            </>
          ) : (
            <>
              <span aria-hidden="true" className={COPIED}>
                {word.slice(0, token.prefix)}
              </span>
              {token.label}
              <span aria-hidden="true" className={COPIED}>
                {word.slice(word.length - token.suffix)}
              </span>
            </>
          )}
        </>
      );
      nodes.push(
        token.href === undefined ? (
          <Hint
            key={token.start}
            label={token.title}
            render={<span data-mention={token.kind} className={TOKEN_CLASS} />}
          >
            {chip}
          </Hint>
        ) : (
          <Hint
            key={token.start}
            label={token.title}
            render={
              <a
                href={token.href}
                target="_blank"
                rel="noreferrer noopener"
                data-mention={token.kind}
                className={`${TOKEN_CLASS} no-underline`}
              />
            }
          >
            {chip}
          </Hint>
        ),
      );
      at = token.end;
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
