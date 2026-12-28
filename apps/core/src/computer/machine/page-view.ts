// What an agent is told of a page: its things as lines with refs, what looks broken, and what the page logged and did not
// get. For the `browser` and `studio_screen` tools.
import type { Page } from "./chromium.ts";

const MOST_CHARS = 12_000;
const MOST_TOLD = 10;

export type View = { lines: string[]; faults: string[] };

/** The page now, or the part of it that a ref or a CSS selector names; undefined when there is no such part. */
export const viewOf = (
  page: Page,
  { part, boxes = false }: { part?: string | undefined; boxes?: boolean } = {},
): Promise<View | undefined> =>
  page.apart<View | undefined>(`(() => {
    const from = workstationPage.part(${JSON.stringify(part)});
    return from === undefined ? undefined : workstationPage.view(from, { boxes: ${boxes} });
  })()`);

export function linesText(lines: readonly string[]): string {
  const text = lines.join("\n");
  return text.length <= MOST_CHARS
    ? text || "(nothing to see)"
    : `${text.slice(0, MOST_CHARS)}\n… ${text.length - MOST_CHARS} more characters: name a part of the page to see the rest.`;
}

/** What is new and what is gone, in few words; undefined when so much changed that the whole page says it better. */
export function changesText(
  before: readonly string[],
  now: readonly string[],
): string | undefined {
  const count = (lines: readonly string[]) => {
    const counted = new Map<string, number>();
    for (const line of lines) counted.set(line, (counted.get(line) ?? 0) + 1);
    return counted;
  };
  const only = (lines: readonly string[], other: Map<string, number>) =>
    lines.filter((line) => {
      const left = other.get(line) ?? 0;
      other.set(line, left - 1);
      return left <= 0;
    });
  const added = only(now, count(before));
  const gone = only(before, count(now));
  if (added.length === 0 && gone.length === 0)
    return "Nothing on the page changed.";
  if (added.length + gone.length > now.length / 2) return undefined;
  return [
    "Changed on the page:",
    ...gone.map((line) => `- ${line.trim()}`),
    ...added.map((line) => `+ ${line.trim()}`),
  ].join("\n");
}

const told = (lines: readonly string[]) => [
  ...lines.slice(0, MOST_TOLD),
  ...(lines.length > MOST_TOLD ? [`… ${lines.length - MOST_TOLD} more`] : []),
];

/** What went wrong on the page since it was last asked. */
export function troubleText(page: Page, faults: readonly string[]): string[] {
  const said = [
    ...new Set(
      page.console
        .filter(({ level }) => level !== "info")
        .map(({ level, text }) => `${level}: ${text.slice(0, 600)}`),
    ),
  ];
  const failed = [
    ...new Set(
      page.failed.map(({ method, url, why }) => `${method} ${url}: ${why}`),
    ),
  ];
  page.console = [];
  page.failed = [];
  return [
    ...(said.length === 0 ? [] : ["On its console:", ...told(said)]),
    ...(failed.length === 0 ? [] : ["Requests that failed:", ...told(failed)]),
    ...(faults.length === 0 ? [] : ["Looks broken:", ...told(faults)]),
  ];
}
