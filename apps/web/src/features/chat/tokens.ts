// Tokens: the words in a message that are drawn as a chip with an icon (a skill, an agent, a path, a link). The message
// stays one plain string; this module only says where the tokens are in it and how each one is shown. Pure, so it can be
// tested without React or a page.
//
// A token kind is `{ id, find(text, context) }`. Adding a kind means writing one detector and adding it to `KINDS`; adding
// a website that gets its own icon and label means adding one entry to `LINK_SITES`. Icons are named by a key here and
// drawn in token-icons.tsx, which keeps this file free of React.
import { findMentions } from "./mention-find.ts";

export type TokenMatch = {
  /** The kind that found it: "skill", "agent", "file", "folder" or "link". */
  kind: string;
  start: number;
  end: number;
  /** The key of its icon (see token-icons.tsx). */
  icon: string;
  /** What is shown for it. */
  label: string;
  /** A hover hint. */
  title: string;
  /** True when it is one unit that is deleted, selected and moved over as a whole (a link, which shows a label that is
   * not its text). False when its text is edited in place, with `prefix` and `suffix` characters of it not shown. */
  atomic: boolean;
  /** Characters at the start of the text that are not shown (the `$`, `@`, `#` and an opening quote). */
  prefix: number;
  /** Characters at the end of the text that are not shown (a closing quote). */
  suffix: number;
  /** Where a link goes. */
  href?: string;
};

export type TokenContext = {
  skills: ReadonlySet<string>;
  agents: ReadonlySet<string>;
  /** The end of a word that is being typed right now; a link ending there is not made a token yet, or it would change
   * under the caret on every key. */
  hold?: number;
};

export type TokenKind = {
  id: string;
  find(text: string, context: TokenContext): TokenMatch[];
};

/** Skills, agents, files and folders: what `findMentions` finds. */
const mentions: TokenKind = {
  id: "mention",
  find(text, context) {
    return findMentions(text, context.skills, context.agents).map(
      (mention): TokenMatch => {
        const word = text.slice(mention.start, mention.end);
        if (mention.kind === "path") {
          const quoted = word.startsWith('@"');
          const folder = /\/"?$/.test(word);
          return {
            kind: folder ? "folder" : "file",
            start: mention.start,
            end: mention.end,
            icon: folder ? "folder" : "file",
            label: word.slice(quoted ? 2 : 1).replace(/"$/, ""),
            title: folder
              ? "A folder, relative to the project's folder"
              : "A file, relative to the project's folder",
            atomic: false,
            prefix: quoted ? 2 : 1,
            suffix: quoted && word.length > 2 && word.endsWith('"') ? 1 : 0,
          };
        }
        return {
          kind: mention.kind,
          start: mention.start,
          end: mention.end,
          icon: mention.kind,
          label: word.slice(1),
          title:
            mention.kind === "skill"
              ? "A skill, put into this message"
              : "An agent: this conversation becomes it",
          atomic: false,
          prefix: 1,
          suffix: 0,
        };
      },
    );
  },
};

/** A website that gets its own icon and a readable label for its links. */
export type LinkSite = {
  id: string;
  /** The label and hover hint for a link of this site, or nothing when the link is not one this entry knows. */
  describe(url: URL): { label: string; title: string } | undefined;
  icon: string;
};

function segments(url: URL): string[] {
  return url.pathname.split("/").filter((part) => part !== "");
}

const github: LinkSite = {
  id: "github",
  icon: "github",
  describe(url) {
    if (url.hostname !== "github.com" && url.hostname !== "www.github.com")
      return undefined;
    const [owner, repo, section, ...rest] = segments(url);
    if (owner === undefined) return { label: "GitHub", title: "GitHub" };
    if (repo === undefined) return { label: owner, title: `GitHub: ${owner}` };
    const name = `${owner}/${repo}`;
    const number = rest[0] ?? "";
    if ((section === "issues" || section === "pull") && /^\d+$/.test(number))
      return {
        label: `${repo} #${number}`,
        title: `GitHub ${section === "pull" ? "pull request" : "issue"} ${number} in ${name}`,
      };
    if ((section === "blob" || section === "tree") && rest.length > 1)
      return {
        label: `${repo}/${rest.slice(1).join("/")}`,
        title: `GitHub: ${rest.slice(1).join("/")} in ${name}`,
      };
    if (section === "commit" && /^[0-9a-f]{7,40}$/i.test(number))
      return {
        label: `${repo}@${number.slice(0, 7)}`,
        title: `GitHub commit ${number.slice(0, 7)} in ${name}`,
      };
    if (section === undefined) return { label: name, title: `GitHub: ${name}` };
    return {
      label: `${repo}/${[section, ...rest].join("/")}`,
      title: `GitHub: ${name}`,
    };
  },
};

const anyLink: LinkSite = {
  id: "link",
  icon: "link",
  describe(url) {
    const host = url.hostname.replace(/^www\./, "");
    const path = `${host}${url.pathname === "/" ? "" : url.pathname}`;
    return {
      label: path.length > 40 ? `${path.slice(0, 39)}…` : path,
      title: url.href,
    };
  },
};

/** The sites with their own icon, first match wins; `anyLink` comes last and takes every other address. */
export const LINK_SITES: LinkSite[] = [github, anyLink];

const URL_PATTERN = /(?<![\w/])https?:\/\/[^\s<>"'`]+/g;

/** Web addresses in the text, shown as their site's icon and a short label. */
const links: TokenKind = {
  id: "link",
  find(text, context) {
    const found: TokenMatch[] = [];
    for (const match of text.matchAll(URL_PATTERN)) {
      // Trailing punctuation belongs to the sentence, not the address.
      const address = match[0].replace(/[.,;:!?)\]}]+$/, "");
      const end = match.index + address.length;
      if (context.hold === end) continue;
      let url: URL;
      try {
        url = new URL(address);
      } catch {
        continue;
      }
      if (!url.hostname.includes(".")) continue;
      for (const site of LINK_SITES) {
        const shown = site.describe(url);
        if (shown === undefined) continue;
        found.push({
          kind: "link",
          start: match.index,
          end,
          icon: site.icon,
          label: shown.label,
          title: shown.title,
          atomic: true,
          prefix: 0,
          suffix: 0,
          href: url.href,
        });
        break;
      }
    }
    return found;
  },
};

/** The kinds, in order of precedence: a token that overlaps an earlier kind's is dropped. */
export const KINDS: TokenKind[] = [links, mentions];

/** Every token in `text`, in order and without overlaps. */
export function findTokens(
  text: string,
  context: TokenContext,
  kinds: readonly TokenKind[] = KINDS,
): TokenMatch[] {
  const taken: TokenMatch[] = [];
  for (const kind of kinds)
    for (const token of kind.find(text, context))
      if (
        !taken.some(
          (other) => token.start < other.end && other.start < token.end,
        )
      )
        taken.push(token);
  return taken.sort((a, b) => a.start - b.start);
}
