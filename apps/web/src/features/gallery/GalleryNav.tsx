// The component list in the secondary sidebar, one flat list: choosing one shows it in the main
// area. The order comes from the registry, so adding an entry there adds it here.

import { Button } from "@workstation/ui";
import { GALLERY } from "./registry.tsx";
import { selectComponent, useSelectedComponent } from "./selection.ts";

export function GalleryNav({ onChoose }: { onChoose?: () => void }) {
  const selected = useSelectedComponent() ?? GALLERY[0]?.id;
  return (
    <div className="flex h-full flex-col">
      <div className="h-10 shrink-0" />
      <nav
        aria-label="Components"
        className="flex min-h-0 flex-1 flex-col overflow-x-hidden overflow-y-auto px-1.5 pb-3"
      >
        <ul className="flex flex-col gap-0.5">
          {GALLERY.map((entry) => (
            <li key={entry.id}>
              <Button
                variant="ghost"
                aria-current={selected === entry.id ? "page" : undefined}
                onClick={() => {
                  selectComponent(entry.id);
                  onChoose?.();
                }}
                className="w-full justify-start gap-2 px-2 font-normal hover:bg-sidebar-accent aria-[current=page]:bg-sidebar-accent aria-[current=page]:font-medium aria-[current=page]:text-sidebar-accent-foreground"
              >
                <span className="truncate">{entry.title}</span>
              </Button>
            </li>
          ))}
        </ul>
      </nav>
    </div>
  );
}
