// Among a project's files: the files this conversation changed, then those it only read, from its tool calls in the
// loaded transcript and what Core saw change. A file the viewer can show opens on click, in place of the list.
import { Hint } from "@workstation/ui";
import { PanelSection } from "@/features/conversation/context/PanelSection.tsx";
import { FileTypeIcon } from "@/features/conversation/files/FileTypeIcon.tsx";
import { kindOf } from "@/lib/file-kinds.ts";
import { showFile } from "@/state/window/viewed-file.ts";
import type { filesOf } from "./files-read.ts";
import { Quiet } from "./Quiet.tsx";

type Row = { path: string; note: string | undefined };

const times = (count: number) => (count > 1 ? `×${count}` : undefined);

export function FilesTab({
  conversationId,
  files,
}: {
  conversationId: number;
  files: ReturnType<typeof filesOf>;
}) {
  const { changed, read } = files;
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
    <PanelSection id={id} title={title} summary={String(rows.length)}>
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
    </PanelSection>
  );
}
