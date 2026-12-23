/**
 * The words of a query as an FTS5 expression: each word quoted, so punctuation never breaks the syntax. While a person
 * is still `typing`, the last word also matches the words it begins.
 */
export function ftsQuery(
  query: string,
  any = false,
  typing = false,
): string | undefined {
  const words = query
    .toLowerCase()
    .split(/[^\p{L}\p{N}_]+/u)
    .filter((word) => word.length > 0)
    .slice(0, 12);
  if (words.length === 0) return undefined;
  return words
    .map((word, at) =>
      typing && at === words.length - 1
        ? `("${word}" OR "${word}"*)`
        : `"${word}"`,
    )
    .join(any ? " OR " : typing ? " AND " : " ");
}
