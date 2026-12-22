// The toolbox's Files view: the files this conversation changed, then those it only read, from its tool calls in the
// loaded transcript. A file the viewer can show opens on click, in place of the list.
import type { Item } from "@workstation/protocol";
import { Hint } from "@workstation/ui";
import { FileTypeIcon } from "@/features/files/FileTypeIcon.tsx";
import { SetupSection } from "@/features/setup/SetupSection.tsx";
import { kindOf } from "@/lib/file-kinds.ts";
import { showFile } from "@/state/viewed-file.ts";
import { filesOf } from "./sources.ts";
import { Quiet } from "./toolbox-parts.tsx";

type Row = { path: string; note: string | undefined };

const times = (count: number) => (count > 1 ? `×${count}` : undefined);

export function FilesTab({
  conversationId,
  items,
}: {
  conversationId: number;
  items: readonly Item[];
}) {
  const { changed, read } = filesOf(items);
  if (changed.length + read.length === 0)
    return <Quiet>No files yet. Files it writes or reads show here.</Quiet>;
  return (
    <div className="flex flex-col gap-6">
      <Files
        id="panel-changed"
        title="Changed"
        conversationId={conversationId}
        rows={changed.map((file) => ({
          path: file.path,
          note: file.failed
            ? "failed"
            : [file.tool, times(file.count)].filter(Boolean).join(" "),
        }))}
      />
      <Files
        id="panel-read"
        title="Read"
        conversationId={conversationId}
        rows={read.map((file) => ({
          path: file.path,
          note: times(file.count),
        }))}
      />
    </div>
  );
}

function Files({
  id,
  title,
  conversationId,
  rows,
}: {
  id: string;
  title: string;
  conversationId: number;
  rows: Row[];
}) {
  if (rows.length === 0) return null;
  return (
    <SetupSection id={id} title={title} summary={String(rows.length)}>
      <ul className="flex flex-col text-sm">
        {rows.map(({ path, note }) => {
          const viewable = kindOf(path) !== undefined;
          return (
            <li key={path}>
              <button
                type="button"
                disabled={!viewable}
                onClick={() => showFile(conversationId, path)}
                aria-label={viewable ? `Open ${path}` : path}
                className="flex w-full items-center gap-2 rounded-md px-1 py-1 text-left enabled:hover:bg-muted"
              >
                <FileTypeIcon
                  path={path}
                  className="size-3.5 shrink-0 text-muted-foreground"
                />
                <Hint
                  label={path}
                  whenCut
                  render={
                    <span className="min-w-0 flex-1 truncate font-mono text-xs" />
                  }
                >
                  {path}
                </Hint>
                {note === undefined ? null : (
                  <span className="shrink-0 text-xs text-muted-foreground">
                    {note}
                  </span>
                )}
              </button>
            </li>
          );
        })}
      </ul>
    </SetupSection>
  );
}
