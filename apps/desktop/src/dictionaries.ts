// Which of Chromium's dictionaries spelling is checked with.

/** The dictionaries for the languages of the computer, in the owner's order; English when there is none for them. */
export function dictionariesFor(
  wanted: readonly string[],
  there: readonly string[],
): string[] {
  const found = wanted.flatMap((tag) => {
    const [language] = tag.split("-");
    const match =
      there.find((one) => one.toLowerCase() === tag.toLowerCase()) ??
      there.find((one) => one === language) ??
      there.find((one) => one.startsWith(`${language}-`));
    return match === undefined ? [] : [match];
  });
  return found.length === 0 ? ["en-US"] : [...new Set(found)].slice(0, 3);
}
