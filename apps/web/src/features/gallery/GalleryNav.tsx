// The component list in the secondary sidebar: choosing one shows it in the main area. The registry gives the order,
// building blocks first and then complete components, each alphabetical.

import {
  Button,
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from "@workstation/ui";
import { SearchIcon, XIcon } from "lucide-react";
import { useState } from "react";
import { GALLERY, TIERS } from "./registry.tsx";
import { selectComponent, useSelectedComponent } from "./selection.ts";

export function GalleryNav({ onChoose }: { onChoose?: () => void }) {
  const selected = useSelectedComponent() ?? GALLERY[0]?.id;
  const [filter, setFilter] = useState("");
  const needle = filter.trim().toLowerCase();
  const visible = GALLERY.filter(
    (entry) => needle === "" || entry.title.toLowerCase().includes(needle),
  );

  return (
    <div className="flex h-full flex-col">
      <div className="flex flex-col gap-2 px-3 pt-3 pb-2">
        <h2 className="flex items-baseline gap-2 text-sm font-medium">
          Components
          <span className="text-xs font-normal text-muted-foreground tabular-nums">
            {GALLERY.length}
          </span>
        </h2>
        <InputGroup className="h-7 w-full">
          <InputGroupAddon>
            <SearchIcon />
          </InputGroupAddon>
          <InputGroupInput
            aria-label="Filter components"
            placeholder="Filter"
            value={filter}
            onChange={(event) => setFilter(event.target.value)}
          />
          {filter === "" ? null : (
            <InputGroupAddon align="inline-end">
              <InputGroupButton
                size="icon-xs"
                aria-label="Clear filter"
                onClick={() => setFilter("")}
              >
                <XIcon />
              </InputGroupButton>
            </InputGroupAddon>
          )}
        </InputGroup>
      </div>
      <nav
        aria-label="Components"
        className="flex min-h-0 flex-1 flex-col gap-3 overflow-x-hidden overflow-y-auto px-1.5 pb-3"
      >
        {TIERS.map(({ tier, title }) => {
          const entries = visible.filter((entry) => entry.tier === tier);
          if (entries.length === 0) return null;
          return (
            <section key={tier} aria-label={title} className="flex flex-col">
              <h3 className="px-2 pt-1 pb-1 text-xs font-medium text-muted-foreground">
                {title}
              </h3>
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
