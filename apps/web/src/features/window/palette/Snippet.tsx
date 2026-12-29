// The line a search found, on one line, with its matches bold.
import { snippetRuns } from "@/state/conversations/search.ts";

export function Snippet({ text }: { text: string }) {
  return snippetRuns(text).map(([run, hit], at) => (
    <span
      // biome-ignore lint/suspicious/noArrayIndexKey: runs are positional
      key={at}
      className={hit ? "font-semibold text-foreground" : undefined}
    >
      {run}
    </span>
  ));
}
