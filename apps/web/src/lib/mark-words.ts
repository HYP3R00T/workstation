// Marks the words a search found in what is shown, until the next time.
const MARK = "found";

/** Where the words are in an element's text, first to last. */
function rangesOf(element: Element, words: readonly string[]): Range[] {
  const wanted = new Set(words.map((word) => word.toLowerCase()));
  const found: Range[] = [];
  const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node !== null; node = walker.nextNode())
    for (const match of (node.textContent ?? "").matchAll(/[\p{L}\p{N}_]+/gu))
      if (wanted.has(match[0].toLowerCase())) {
        const range = new Range();
        range.setStart(node, match.index);
        range.setEnd(node, match.index + match[0].length);
        found.push(range);
      }
  return found;
}

/**
 * Marks the words in `element` and scrolls `view` to the first place that has most of them close together, or to the
 * element where there are none.
 */
export function goToWords(
  view: Element,
  element: Element,
  words: readonly string[],
): void {
  const ranges = rangesOf(element, words);
  const tops = ranges.map((range) => range.getBoundingClientRect().top);
  const near = tops.map(
    (top) => tops.filter((other) => other >= top && other < top + 120).length,
  );
  const best = ranges[near.indexOf(Math.max(...near))];
  // The browser's own event for "about to be found": a folded text opens on it.
  best?.startContainer.parentElement?.dispatchEvent(
    new Event("beforematch", { bubbles: true }),
  );
  const at = (best ?? element).getBoundingClientRect();
  view.scrollTop +=
    at.top - view.getBoundingClientRect().top - view.clientHeight / 3;
  if ("highlights" in CSS) CSS.highlights.set(MARK, new Highlight(...ranges));
}
