// The panel's Sources section: the files the conversation read. Shown only when it read any.
import type { Item } from "@workstation/protocol";
import { Hint } from "@workstation/ui";
import { FileTypeIcon } from "@/features/files/viewer.tsx";
import { SetupSection } from "@/features/setup/SetupSection.tsx";
import { kindOf } from "@/lib/file-kinds.ts";
import { showFile } from "@/state/viewed-file.ts";
import { sourcesOf } from "./sources.ts";

export function SourcesTab({
  conversationId,
  items,
}: {
  conversationId: number;
  items: readonly Item[];
}) {
  const sources = sourcesOf(items);
  if (sources.length === 0) return null;
  return (
    <SetupSection
      id="panel-sources"
      title="Sources"
      summary={String(sources.length)}
    >
      <ul className="flex flex-col text-sm">
        {sources.map((source) => {
          const viewable = kindOf(source.path) !== undefined;
          return (
            <li key={source.path}>
              <button
                type="button"
                disabled={!viewable}
                onClick={() => showFile(conversationId, source.path)}
                aria-label={viewable ? `Open ${source.path}` : source.path}
                className="flex w-full items-center gap-2 rounded-md px-1 py-1 text-left enabled:hover:bg-muted"
              >
                <FileTypeIcon
                  path={source.path}
                  className="size-3.5 shrink-0 text-muted-foreground"
                />
                <Hint
                  label={source.path}
                  whenCut
                  render={
                    <span className="min-w-0 flex-1 truncate font-mono text-xs" />
                  }
                >
                  {source.path}
                </Hint>
                {source.count > 1 ? (
                  <span className="shrink-0 text-xs text-muted-foreground">
                    ×{source.count}
                  </span>
                ) : null}
              </button>
            </li>
          );
        })}
      </ul>
    </SetupSection>
  );
}
