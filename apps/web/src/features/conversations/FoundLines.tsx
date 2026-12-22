// What was said that matches the thread list's search, under the threads whose title does.
import { Snippet } from "@/components/Snippet.tsx";
import { jumpTo, useFound } from "@/state/search.ts";

export function FoundLines({
  search,
  project,
  onOpen,
}: {
  search: string;
  /** Only this project's, or `none` for those outside every project. */
  project?: string | undefined;
  onOpen: (id: number) => void;
}) {
  const found = useFound(search, project);
  if (found.length === 0) return null;
  return (
    <section aria-label="Messages" className="mt-3">
      <h3 className="px-4 pb-1 text-[11px] font-medium text-muted-foreground">
        Messages
      </h3>
      <ul>
        {found.map((line) => (
          <li key={`${line.conversationId}:${line.entryId}`}>
            <button
              type="button"
              onClick={() => {
                jumpTo(line);
                onOpen(line.conversationId);
              }}
              className="mx-1.5 my-0.5 flex w-[calc(100%-0.75rem)] flex-col rounded-lg px-3 py-1.5 text-left outline-none hover:bg-sidebar-accent focus-visible:ring-2 focus-visible:ring-sidebar-ring"
            >
              <span className="w-full truncate text-sm">{line.title}</span>
              <span className="w-full truncate text-xs text-muted-foreground">
                <Snippet text={line.snippet} />
              </span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
