// The component list in the secondary sidebar, grouped into Composite and Primitives: choosing one shows it in the
// main area. The order comes from the registry, so adding an entry there adds it here.

import { Button, FilterHeader } from "@workstation/ui";
import { useState } from "react";
import { GALLERY, type GalleryGroup } from "./registry.tsx";
import { selectComponent, useSelectedComponent } from "./selection.ts";

const GROUPS: { id: GalleryGroup; label: string }[] = [
  { id: "composite", label: "Composite" },
  { id: "primitive", label: "Primitives" },
];

export function GalleryNav({ onChoose }: { onChoose?: () => void }) {
  const selected = useSelectedComponent() ?? GALLERY[0]?.id;
  const [filter, setFilter] = useState("");
  const needle = filter.trim().toLowerCase();
  const visible = GALLERY.filter(
    (entry) =>
      needle === "" ||
      entry.title.toLowerCase().includes(needle) ||
      entry.about.toLowerCase().includes(needle),
  );

  return (
    <div className="flex h-full flex-col">
      <FilterHeader
        title="Components"
        count={GALLERY.length}
        filterValue={filter}
        onFilterChange={setFilter}
        filterPlaceholder="Filter components"
      />
      <nav
        aria-label="Components"
        className="flex min-h-0 flex-1 flex-col gap-3 overflow-x-hidden overflow-y-auto px-1.5 pb-3"
      >
        {GROUPS.map((group) => {
          const entries = visible.filter((entry) => entry.group === group.id);
          if (entries.length === 0) return null;
          return (
            <section key={group.id} aria-label={group.label}>
              <h2 className="px-2 pb-1 text-[11px] font-medium text-muted-foreground">
                {group.label}
              </h2>
              <ul className="flex flex-col gap-0.5">
                {entries.map((entry) => (
                  <li key={entry.id}>
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-current={selected === entry.id ? "page" : undefined}
                      onClick={() => {
                        selectComponent(entry.id);
                        onChoose?.();
                      }}
                      className="h-7 w-full justify-start gap-2 rounded-md px-2 text-xs font-normal hover:bg-sidebar-accent aria-[current=page]:bg-sidebar-accent aria-[current=page]:font-medium aria-[current=page]:text-sidebar-accent-foreground"
                    >
                      <span className="truncate">{entry.title}</span>
                    </Button>
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
      </nav>
    </div>
  );
}
