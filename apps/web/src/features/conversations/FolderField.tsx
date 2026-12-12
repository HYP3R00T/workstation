// A project's folders as one bordered area: a row for each folder (icon, path, remove), then the Add folder button
// beside a drop area that takes a dropped path as text. A browser gives no real path for a dropped folder, so that
// case says to use Add folder instead of faking one. Shared by the new-project dialog and the project's settings page.
import { FolderIcon, FolderPlusIcon, XIcon } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button.tsx";
import { Label } from "@/components/ui/label.tsx";
import { cn } from "@/lib/utils.ts";
import { pathsFromDrop } from "./drop-paths.ts";

export function FolderField({
  folders,
  onChange,
  onPick,
  minimum = 0,
}: {
  folders: readonly string[];
  onChange: (folders: string[]) => void;
  /** Opens the folder chooser. */
  onPick: () => void;
  /** Folders that must stay: removing is off at or below this many. */
  minimum?: number;
}) {
  const [dragging, setDragging] = useState(false);
  const [hint, setHint] = useState<string>();
  return (
    <div className="grid gap-1.5">
      <Label>Folders</Label>
      {/* biome-ignore lint/a11y/useSemanticElements: a fieldset cannot be a drop target styled like this */}
      <div
        role="group"
        aria-label="Folders"
        onDragOver={(event) => {
          event.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(event) => {
          event.preventDefault();
          setDragging(false);
          const paths = pathsFromDrop(event.dataTransfer);
          if (paths.length === 0) {
            setHint(
              "A dropped folder has no path in a browser: use Add folder, or drop its path as text.",
            );
            return;
          }
          setHint(undefined);
          const added = paths.filter((path) => !folders.includes(path));
          if (added.length > 0) onChange([...folders, ...added]);
        }}
        className={cn(
          "grid gap-2 rounded-xl border p-2",
          dragging && "border-ring bg-muted/50",
        )}
      >
        {folders.length === 0 ? null : (
          <ul className="grid gap-1">
            {folders.map((folder, index) => (
              <li
                key={folder}
                className="flex items-center gap-2 rounded-lg bg-muted/50 py-1 pr-1 pl-2.5"
              >
                <FolderIcon className="size-4 shrink-0 text-muted-foreground" />
                <span
                  className="min-w-0 flex-1 truncate font-mono text-xs"
                  title={folder}
                >
                  {folder}
                </span>
                {index === 0 && folders.length > 1 ? (
                  <span className="text-xs text-muted-foreground">Main</span>
                ) : null}
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  aria-label={`Remove ${folder}`}
                  disabled={folders.length <= minimum}
                  onClick={() =>
                    onChange(folders.filter((item) => item !== folder))
                  }
                >
                  <XIcon />
                </Button>
              </li>
            ))}
          </ul>
        )}
        <div className="flex items-center gap-2 rounded-lg border border-dashed p-2">
          <Button type="button" variant="outline" size="sm" onClick={onPick}>
            <FolderPlusIcon />
            Add folder
          </Button>
          <span className="text-xs text-muted-foreground">
            or drop a folder's path here
          </span>
        </div>
        {hint === undefined ? null : (
          <p className="text-xs text-muted-foreground">{hint}</p>
        )}
      </div>
    </div>
  );
}
