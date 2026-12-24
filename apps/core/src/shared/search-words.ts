// What is typed or asked, as FTS5 expressions: first every word that carries meaning, then any of them.

/** Words that say nothing about what is looked for, as in "that talk about caching". */
const EMPTY = new Set(
  "a about all also an and any are as at be been but by can chat conversation could decide decided did discuss discussed do does for from had has have he her him his how i if in into is it its last like me message mine my no not of on once one or our said say she should so some talk talked that the their them then there they thing this those time to told us was we were what when where which who why will with would you your".split(
    " ",
  ),
);

/** The words around a match, on a line, each matched word between « and ». */
export const SNIPPET = (table: string): string =>
  `snippet(${table}, 0, '«', '»', '…', 24)`;

/**
 * Best first. Each word is quoted, so punctuation never breaks the syntax. While a person is still `typing`, the last
 * word also matches the words it begins.
 */
export function queries(query: string, typing = false): string[] {
  const all = (query.toLowerCase().match(/[\p{L}\p{N}_]+/gu) ?? []).slice(
    0,
    24,
  );
  const telling = all.filter((word) => !EMPTY.has(word));
  const words = telling.length === 0 ? all : telling;
  if (words.length === 0) return [];
  const last = all.at(-1);
  const quoted = words
    .slice(0, 12)
    .map((word) =>
      typing && word === last ? `("${word}" OR "${word}"*)` : `"${word}"`,
    );
  return quoted.length === 1
    ? quoted
    : [quoted.join(" AND "), quoted.join(" OR ")];
}
