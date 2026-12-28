// Finding what was said, and going to it: the palette asks Core's index while the owner types, and a chosen line
// opens its conversation there (features/conversation/chat/transcript/use-jump.ts).
import type { FoundLine, FoundPage } from "@workstation/protocol";
import { useEffect, useState } from "react";
import { read } from "@/lib/api.ts";
import { createStore } from "@/lib/store.ts";

const PAUSE = 180;

/** The best lines for what is typed, in every conversation. */
export const useFound = (typed: string): FoundLine[] =>
  useSearch<FoundLine>("/api/search", typed);

/** The best notes and documents for what is typed. */
export const useFoundPages = (typed: string): FoundPage[] =>
  useSearch<FoundPage>("/api/search/pages", typed);

/** The note or document shown in its dialog. */
export const openPage = createStore<FoundPage | undefined>(undefined);

function useSearch<T>(path: string, typed: string): T[] {
  const [found, setFound] = useState<T[]>([]);
  const query = typed.trim();
  useEffect(() => {
    if (query.length < 2) return setFound([]);
    let live = true;
    const timer = setTimeout(async () => {
      const params = new URLSearchParams({ q: query });
      const answer = await read<{ found: T[] }>(`${path}?${params}`);
      if (live) setFound(answer?.found ?? []);
    }, PAUSE);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [path, query]);
  return found;
}

/** A snippet in runs, the matched ones marked, starting close enough to the first match to show it on one line. */
export function snippetRuns(snippet: string): [text: string, hit: boolean][] {
  const first = snippet.indexOf("«");
  const cut = first > 28 ? snippet.indexOf(" ", first - 24) + 1 || first : 0;
  const shown = cut === 0 || cut > first ? snippet : `…${snippet.slice(cut)}`;
  return shown
    .split(/(«[^»]*»)/)
    .filter((part) => part !== "")
    .map((part) =>
      part.startsWith("«") ? [part.slice(1, -1), true] : [part, false],
    );
}

/** The matched words of a snippet. */
export const wordsOf = (snippet: string): string[] =>
  snippetRuns(snippet).flatMap(([text, hit]) => (hit ? [text] : []));

type Jump = { conversationId: number; entry: number; words: string[] };

/** The message to go to once its conversation is open. */
export const jump = createStore<Jump | undefined>(undefined);

export const jumpTo = (line: FoundLine) =>
  jump.set({
    conversationId: line.conversationId,
    entry: line.entryId,
    words: wordsOf(line.snippet),
  });
