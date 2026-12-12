// The panel's Outputs tab: the files this conversation wrote or edited, from its `write` and `edit` calls in the
// loaded transcript. A file the viewer can show opens on click, in place of the list.
import type { Item } from "@workstation/protocol";
import { kindOf } from "@/features/files/kinds.ts";
import {
  closeFile,
  FileTypeIcon,
  FileViewer,
  showFile,
  useViewedFile,
} from "@/features/files/viewer.tsx";
import { outputsOf } from "./outputs.ts";

export function OutputsTab({
  conversationId,
  items,
}: {
  conversationId: number;
  items: readonly Item[];
}) {
  const viewed = useViewedFile();
  const outputs = outputsOf(items);
  if (viewed !== undefined && viewed.conversationId === conversationId)
    return (
      <FileViewer
        conversationId={conversationId}
        path={viewed.path}
        onBack={closeFile}
      />
    );
  return (
    <div className="flex flex-col gap-1 pt-1 text-sm">
      {outputs.length === 0 ? (
        <p className="py-1 text-muted-foreground">None yet.</p>
      ) : (
        <ul className="flex flex-col">
          {outputs.map((output) => {
            const viewable = kindOf(output.path) !== undefined;
            return (
              <li key={output.path}>
                <button
                  type="button"
                  disabled={!viewable}
                  onClick={() => showFile(conversationId, output.path)}
                  aria-label={
                    viewable ? `Open ${output.path}` : `${output.path}`
                  }
                  className="flex w-full items-center gap-2 rounded-md px-1 py-1 text-left enabled:hover:bg-muted"
                >
                  <FileTypeIcon
                    path={output.path}
                    className="size-3.5 shrink-0 text-muted-foreground"
                  />
                  <span
                    className="min-w-0 flex-1 truncate font-mono text-xs"
                    title={output.path}
                  >
                    {output.path}
                  </span>
                  <span className="shrink-0 text-xs text-muted-foreground">
                    {output.failed
                      ? "failed"
                      : output.count > 1
                        ? `${output.tool} ×${output.count}`
                        : output.tool}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
