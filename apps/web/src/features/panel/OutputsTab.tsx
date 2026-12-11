// The panel's Outputs tab: the files this conversation wrote or edited, from its `write` and `edit` calls in the
// loaded transcript. Core tracks no other outputs yet.
import type { Item } from "@workstation/protocol";
import { outputsOf } from "./outputs.ts";

export function OutputsTab({ items }: { items: readonly Item[] }) {
  const outputs = outputsOf(items);
  return (
    <div className="flex flex-col gap-1 pt-1 text-sm">
      {outputs.length === 0 ? (
        <p className="py-1 text-muted-foreground">None yet.</p>
      ) : (
        <ul className="flex flex-col">
          {outputs.map((output) => (
            <li
              key={output.path}
              className="flex items-center gap-2 rounded-md px-1 py-1 hover:bg-muted"
            >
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
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
