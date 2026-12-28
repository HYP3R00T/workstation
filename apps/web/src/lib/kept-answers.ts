// What Core last answered to the page's reads, kept for a moment: a page that is opened again, or whose button the
// pointer rested on, shows at once and reads its answer anew behind that. useFetched (use-fetched.ts) goes by it, and
// `ahead` (read-ahead.ts) fills it before a click.

type Kept = { text: string; value: unknown; at: number; askedAt: number };

/** How long an answer may stand in for a fresh one. */
const KEEP_MS = 60_000;
/** How long one read ahead is new enough not to be read ahead again. */
const FRESH_MS = 5_000;
const MOST = 80;
/** A larger answer, such as a long diff, is not worth the memory. */
const LARGEST = 1_000_000;

const answers = new Map<string, Kept>();
const underWay = new Map<string, Promise<Kept | undefined>>();
/** Goes up when something changed: what was asked for before that may be old by the time it comes. */
let changes = 0;

function keep(url: string, answer: Kept): void {
  answers.delete(url);
  if (answer.text.length > LARGEST) return;
  answers.set(url, answer);
  for (const oldest of answers.keys()) {
    if (answers.size <= MOST) break;
    answers.delete(oldest);
  }
}

export function keptAnswer(url: string | undefined): Kept | undefined {
  const answer = url === undefined ? undefined : answers.get(url);
  return answer !== undefined && Date.now() - answer.at < KEEP_MS
    ? answer
    : undefined;
}

/** Reads `url` now; undefined when Core gave no answer. */
export async function readAnswer(url: string): Promise<Kept | undefined> {
  const asked = changes;
  const askedAt = Date.now();
  const response = await fetch(url).catch(() => undefined);
  const text = response?.ok
    ? await response.text().catch(() => undefined)
    : undefined;
  if (text === undefined) return undefined;
  const before = answers.get(url);
  const answer = {
    text,
    // The same object for the same answer, so that nothing is drawn again for it.
    value: before?.text === text ? before.value : (JSON.parse(text) as unknown),
    at: Date.now(),
    askedAt,
  };
  if (asked === changes) keep(url, answer);
  return answer;
}

/** The read of `url` that is under way, or a new one: for several that want the same at once. */
export function shareAnswer(url: string): Promise<Kept | undefined> {
  const other = underWay.get(url);
  if (other !== undefined) return other;
  const reading = readAnswer(url).finally(() => {
    if (underWay.get(url) === reading) underWay.delete(url);
  });
  underWay.set(url, reading);
  return reading;
}

/** Reads these before they are asked for, unless that was just done. */
export function readAhead(urls: readonly string[]): void {
  for (const url of urls) {
    const answer = answers.get(url);
    if (answer === undefined || Date.now() - answer.at > FRESH_MS)
      void shareAnswer(url);
  }
}

/** Something changed, or the owner signed out: no answer from before is shown again. */
export function forgetAnswers(): void {
  changes += 1;
  answers.clear();
  underWay.clear();
}
