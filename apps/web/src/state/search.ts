// Finding what was said, and going to it: the palette and the thread list ask Core's index while the owner types, and
// a chosen line opens its conversation there (features/chat/use-jump.ts).
import type { FoundLine } from "@workstation/protocol";
import { useEffect, useState } from "react";
import { read } from "@/lib/api.ts";
import { createStore } from "@/lib/store.ts";

const PAUSE = 180;

/** The best lines for what is typed, everywhere or in one project (`none` for outside every project). */
export function useFound(typed: string, project?: string): FoundLine[] {
  const [found, setFound] = useState<FoundLine[]>([]);
  const query = typed.trim();
  useEffect(() => {
    if (query.length < 2) return setFound([]);
    let live = true;
    const timer = setTimeout(async () => {
      const params = new URLSearchParams({
        q: query,
        ...(project === undefined ? {} : { project }),
      });
      const answer = await read<{ found: FoundLine[] }>(
        `/api/search?${params}`,
      );
      if (live) setFound(answer?.found ?? []);
    }, PAUSE);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [query, project]);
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

type Jump = { conversationId: number; entry: number; words: string[] };

/** The message to go to once its conversation is open. */
export const jump = createStore<Jump | undefined>(undefined);

export const jumpTo = (line: FoundLine) =>
  jump.set({
    conversationId: line.conversationId,
    entry: line.entryId,
    words: snippetRuns(line.snippet).flatMap(([text, hit]) =>
      hit ? [text] : [],
    ),
  });
