// Finding a command by what people type: fuzzy (typos and skipped letters), word-aware (starts of words rank higher),
// and a little semantic (synonym groups and each command's own keywords), so "themes" reaches "Select theme" and
// "Switch between light and dark". Pure functions; the palette supplies the commands and draws the result.

/** Words that mean nearly the same thing. A query word in a group also finds the group's other words, at lower rank. */
export const SYNONYMS: readonly (readonly string[])[] = [
  [
    "theme",
    "appearance",
    "colour",
    "color",
    "palette",
    "skin",
    "look",
    "dark",
    "light",
    "night",
  ],
  ["shortcut", "key", "keybinding", "hotkey", "binding", "keyboard"],
  ["setting", "preference", "option", "config", "configuration", "setup"],
  ["sidebar", "panel", "pane", "drawer"],
  [
    "login",
    "logout",
    "signin",
    "signout",
    "sign",
    "account",
    "session",
    "browser",
  ],
  ["model", "llm", "provider", "ai"],
  ["chat", "message", "conversation", "prompt", "input"],
  ["hide", "close", "collapse", "dismiss"],
  ["show", "open", "reveal", "display"],
  ["toggle", "switch", "flip"],
  ["font", "typeface", "text"],
  ["project", "workspace", "folder", "repo"],
];

/** The command fields the search reads. */
export type Searchable = {
  id: string;
  title: string;
  category: string;
  /** Extra words it is also known by. */
  keywords?: string;
};

export type Match = {
  /** Higher is better; 0 when the query is empty. */
  score: number;
  /** Positions in the title of the characters that matched, for highlighting. */
  indexes: number[];
};

/** Lowercase words of some text, splitting on anything that is not a letter or digit. */
export function words(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
}

/** A rough singular form, so "themes" and "theme", "keys" and "key" meet. */
export function stem(word: string): string {
  if (word.length > 4 && word.endsWith("ies")) return `${word.slice(0, -3)}y`;
  if (word.length > 3 && word.endsWith("es") && /(?:s|x|ch|sh)es$/.test(word))
    return word.slice(0, -2);
  if (word.length > 3 && word.endsWith("s") && !word.endsWith("ss"))
    return word.slice(0, -1);
  return word;
}

const GROUP_OF = new Map<string, number[]>();
SYNONYMS.forEach((group, index) => {
  for (const word of group)
    GROUP_OF.set(stem(word), [...(GROUP_OF.get(stem(word)) ?? []), index]);
});

/** The other words a word is known by. */
export function relatedWords(word: string): string[] {
  const groups = GROUP_OF.get(stem(word)) ?? [];
  return [...new Set(groups.flatMap((index) => SYNONYMS[index] ?? []))].filter(
    (other) => stem(other) !== stem(word),
  );
}

/** How well one query word matches some text, and which characters of it. */
export function matchWord(
  token: string,
  text: string,
): { score: number; indexes: number[] } | undefined {
  const lower = text.toLowerCase();
  const starts: number[] = [];
  for (let i = 0; i < lower.length; i++) {
    const char = lower[i] ?? "";
    const before = lower[i - 1] ?? "";
    if (/[\p{L}\p{N}]/u.test(char) && !/[\p{L}\p{N}]/u.test(before))
      starts.push(i);
  }
  const range = (from: number, length: number) =>
    Array.from({ length }, (_, offset) => from + offset);
  // 1. The start of a word, trying the singular too ("themes" finds "theme").
  for (const candidate of new Set([token, stem(token)])) {
    for (const start of starts) {
      if (lower.startsWith(candidate, start)) {
        const whole = /[^\p{L}\p{N}]|^$/u.test(
          lower[start + candidate.length] ?? "",
        );
        return {
          score:
            100 +
            (whole ? 20 : 0) +
            (start === 0 ? 10 : 0) -
            starts.indexOf(start),
          indexes: range(start, candidate.length),
        };
      }
    }
  }
  // 2. Inside a word.
  const at = lower.indexOf(token);
  if (at >= 0 && token.length >= 2)
    return { score: 55, indexes: range(at, token.length) };
  // 3. The letters in order within one word that starts with the first one ("kybd" finds "keyboard").
  if (token.length < 2) return undefined;
  let best: { score: number; indexes: number[] } | undefined;
  for (const start of starts) {
    if (lower[start] !== token[0]) continue;
    let end = start;
    while (/[\p{L}\p{N}]/u.test(lower[end] ?? "")) end++;
    const indexes = [start];
    let from = start + 1;
    for (const char of token.slice(1)) {
      const found = lower.indexOf(char, from);
      if (found < 0 || found >= end) break;
      indexes.push(found);
      from = found + 1;
    }
    if (indexes.length !== token.length) continue;
    let runs = 0;
    for (let i = 1; i < indexes.length; i++)
      if (indexes[i] === (indexes[i - 1] ?? 0) + 1) runs++;
    const score = 25 + runs * 4 - (end - start - token.length);
    if (best === undefined || score > best.score) best = { score, indexes };
  }
  return best;
}

/** Best score of a word across a list of texts (no highlight). */
function bestIn(token: string, texts: readonly string[], least = 0): number {
  let best = 0;
  for (const text of texts) {
    const found = matchWord(token, text);
    if (found !== undefined && found.score >= least)
      best = Math.max(best, found.score);
  }
  return best;
}

/** Scores a command for a query; undefined when some word of the query matches nothing about it. */
export function matchCommand(
  query: string,
  command: Searchable,
): Match | undefined {
  const tokens = words(query);
  if (tokens.length === 0) return { score: 0, indexes: [] };
  const keywordWords = words(command.keywords ?? "");
  const idWords = words(command.id);
  const categoryWords = words(command.category);
  const titleWords = words(command.title);
  let total = 0;
  const marked = new Set<number>();
  for (const token of tokens) {
    const inTitle = matchWord(token, command.title);
    let best = inTitle?.score ?? 0;
    if (inTitle !== undefined)
      for (const index of inTitle.indexes) marked.add(index);
    best = Math.max(
      best,
      bestIn(token, keywordWords) * 0.8,
      bestIn(token, categoryWords) * 0.6,
      bestIn(token, idWords) * 0.5,
    );
    // Words it is also known by: found in the title or keywords, ranked below a direct hit.
    if (best < 60) {
      for (const related of relatedWords(token)) {
        best = Math.max(
          best,
          bestIn(related, titleWords, 100) * 0.5,
          bestIn(related, keywordWords, 100) * 0.45,
        );
      }
    }
    if (best <= 0) return undefined;
    total += best;
  }
  return { score: total, indexes: [...marked].sort((a, b) => a - b) };
}

/** The commands that match, best first. A tie keeps the order given. */
export function searchCommands<T extends Searchable>(
  query: string,
  commands: readonly T[],
): { command: T; match: Match }[] {
  const results: { command: T; match: Match; order: number }[] = [];
  commands.forEach((command, order) => {
    const match = matchCommand(query, command);
    if (match !== undefined) results.push({ command, match, order });
  });
  return results
    .sort((a, b) => b.match.score - a.match.score || a.order - b.order)
    .map(({ command, match }) => ({ command, match }));
}

/** Title split into runs for highlighting: `[text, matched]`. */
export function highlightRuns(
  title: string,
  indexes: readonly number[],
): [string, boolean][] {
  const marked = new Set(indexes);
  const runs: [string, boolean][] = [];
  for (let i = 0; i < title.length; i++) {
    const on = marked.has(i);
    const last = runs[runs.length - 1];
    if (last !== undefined && last[1] === on) last[0] += title[i];
    else runs.push([title[i] ?? "", on]);
  }
  return runs;
}
