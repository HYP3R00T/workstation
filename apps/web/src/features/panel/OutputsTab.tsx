// The panel's Outputs tab: the files this conversation wrote or edited, from its `write` and `edit` calls in the
// loaded transcript. A file the viewer can show opens on click, in place of the list.
import type { Item } from "@workstation/protocol";
import { Hint } from "@workstation/ui";
import { FileTypeIcon } from "@/features/files/viewer.tsx";
import { SetupSection } from "@/features/setup/SetupSection.tsx";
import { kindOf } from "@/lib/file-kinds.ts";
import { outputsOf } from "@/state/outputs.ts";
import { showFile } from "@/state/viewed-file.ts";

export function OutputsTab({
  conversationId,
  items,
}: {
  conversationId: number;
  items: readonly Item[];
}) {
  const outputs = outputsOf(items);
  // Nothing written yet: no section.
  if (outputs.length === 0) return null;
  return (
    <SetupSection
      id="panel-outputs"
      title="Outputs"
      summary={outputs.length === 0 ? "None yet" : String(outputs.length)}
    >
      <div className="flex flex-col gap-1 text-sm">
        {outputs.length === 0 ? null : (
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
                    <Hint
                      label={output.path}
                      whenCut
                      render={
                        <span className="min-w-0 flex-1 truncate font-mono text-xs" />
                      }
                    >
                      {output.path}
                    </Hint>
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
    </SetupSection>
  );
}
