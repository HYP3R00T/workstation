// Where `web_search` looks. A provider whose key the owner saved as a secret comes first. Then DuckDuckGo's plain
// results page, which needs no account but sometimes turns programs away; then Marginalia and Wikipedia, whose public
// interfaces are open to programs. A source that fails or blocks is named in the answer, and the next one is asked.
import { decodeEntities } from "./page-text.ts";

export type SearchResult = { title: string; url: string; snippet: string };

/** The source would not answer this program, as opposed to a fault on the way. */
export class Blocked extends Error {}

type Asked = { query: string; count: number; signal: AbortSignal };

type Source = {
  name: string;
  /** The secret that holds its key; a source with one is asked only when it is saved. */
  key?: string;
  /** What its results leave out, for the agent to know. */
  covers?: string;
  search: (asked: Asked, key: string) => Promise<SearchResult[]>;
};

const AGENT = "Mozilla/5.0 (X11; Linux x86_64) Workstation/0.1";

const clean = (html: string): string =>
  decodeEntities(html.replace(/<[^>]+>/g, ""))
    .replace(/\s+/g, " ")
    .trim();

async function answered(
  url: string | URL,
  { signal, headers, ...init }: RequestInit,
): Promise<Response> {
  const response = await fetch(url, {
    ...init,
    signal: signal ?? null,
    headers: { "user-agent": AGENT, ...headers },
  });
  if ([401, 402].includes(response.status))
    throw new Error("it did not accept the key");
  if ([403, 429, 503].includes(response.status))
    throw new Blocked(`it answered ${response.status}`);
  if (!response.ok) throw new Error(`it answered ${response.status}`);
  return response;
}

/** DuckDuckGo's HTML results: each a title link and a snippet; its own redirect links are unwrapped. */
export function parseResults(html: string): SearchResult[] {
  const results: SearchResult[] = [];
  for (const block of html.split(/class="result__a"/).slice(1)) {
    const link = /href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/.exec(block);
    if (link === null) continue;
    let url = decodeEntities(link[1] ?? "");
    const wrapped = /[?&]uddg=([^&]+)/.exec(url);
    if (wrapped?.[1] !== undefined) url = decodeURIComponent(wrapped[1]);
    if (url.startsWith("//")) url = `https:${url}`;
    if (/duckduckgo\.com\/y\.js/.test(url)) continue; // An advert.
    const snippet =
      /class="result__snippet"[^>]*>([\s\S]*?)<\/a>/.exec(block)?.[1] ?? "";
    results.push({ title: clean(link[2] ?? ""), url, snippet: clean(snippet) });
  }
  if (results.length === 0 && !/no-results|No results/i.test(html))
    throw new Blocked("it asked for proof that a person is searching");
  return results;
}

type Hit = Record<string, string | undefined>;

const hits = (
  found: readonly Hit[] | undefined,
  snippet: string,
): SearchResult[] =>
  (found ?? []).map((hit) => ({
    title: clean(hit.title ?? ""),
    url: hit.url ?? "",
    snippet: clean(hit[snippet] ?? "").slice(0, 500),
  }));

export const SOURCES: readonly Source[] = [
  {
    name: "Brave Search",
    key: "BRAVE_API_KEY",
    search: async ({ query, count, signal }, key) => {
      const response = await answered(
        `https://api.search.brave.com/res/v1/web/search?${new URLSearchParams({ q: query, count: String(count) })}`,
        { signal, headers: { "x-subscription-token": key } },
      );
      const body = (await response.json()) as { web?: { results?: Hit[] } };
      return hits(body.web?.results, "description");
    },
  },
  {
    name: "Tavily",
    key: "TAVILY_API_KEY",
    search: async ({ query, count, signal }, key) => {
      const response = await answered("https://api.tavily.com/search", {
        method: "POST",
        signal,
        headers: {
          authorization: `Bearer ${key}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({ query, max_results: count }),
      });
      return hits(
        ((await response.json()) as { results?: Hit[] }).results,
        "content",
      );
    },
  },
  {
    name: "DuckDuckGo",
    search: async ({ query, signal }) => {
      const response = await answered(
        `https://html.duckduckgo.com/html/?${new URLSearchParams({ q: query })}`,
        { signal, headers: { accept: "text/html", "accept-language": "en" } },
      );
      return parseResults(await response.text());
    },
  },
  {
    name: "Marginalia",
    covers: "a small index of independent and text-heavy sites",
    search: async ({ query, count, signal }) => {
      const response = await answered(
        `https://api.marginalia.nu/public/search/${encodeURIComponent(query)}?count=${count}`,
        { signal },
      );
      return hits(
        ((await response.json()) as { results?: Hit[] }).results,
        "description",
      );
    },
  },
  {
    name: "Wikipedia",
    covers: "only its own articles",
    search: async ({ query, count, signal }) => {
      const response = await answered(
        `https://en.wikipedia.org/w/api.php?${new URLSearchParams({ action: "query", list: "search", format: "json", srsearch: query, srlimit: String(count) })}`,
        { signal },
      );
      const { query: found } = (await response.json()) as {
        query?: { search?: { title: string; snippet: string }[] };
      };
      return (found?.search ?? []).map(({ title, snippet }) => ({
        title,
        url: `https://en.wikipedia.org/wiki/${encodeURIComponent(title.replaceAll(" ", "_"))}`,
        snippet: clean(snippet),
      }));
    },
  },
];

export type Found = {
  results: SearchResult[];
  /** The source that answered, and what it leaves out; undefined when none did. */
  by: Source | undefined;
  /** What went wrong with the sources asked before it. */
  notes: string[];
};

/** Asks each source in turn until one answers. A source that covers everything ends it even with no results. */
export async function searchWeb(
  asked: Asked,
  keys: Readonly<Record<string, string>>,
  sources: readonly Source[] = SOURCES,
): Promise<Found> {
  const notes: string[] = [];
  let empty: Source | undefined;
  for (const source of sources) {
    const key = source.key === undefined ? "" : keys[source.key];
    if (key === undefined) continue;
    try {
      const results = await source.search(
        {
          ...asked,
          signal: AbortSignal.any([asked.signal, AbortSignal.timeout(15_000)]),
        },
        key,
      );
      if (results.length > 0 || source.covers === undefined)
        return { results: results.slice(0, asked.count), by: source, notes };
      empty = source;
      notes.push(`${source.name} found nothing.`);
    } catch (error) {
      asked.signal.throwIfAborted();
      const why = error instanceof Error ? error.message : String(error);
      notes.push(
        error instanceof Blocked
          ? `${source.name} blocked the search: ${why}.`
          : `${source.name} did not work: ${why}.`,
      );
    }
  }
  return { results: [], by: empty, notes };
}
