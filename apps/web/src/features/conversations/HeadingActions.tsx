// The small buttons of a group's heading: its order, and a new one of what it lists.
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Hint,
} from "@workstation/ui";
import { ListFilterIcon, PlusIcon } from "lucide-react";
import { type ProjectSort, SORTS } from "./ProjectTree.tsx";

const BUTTON =
  "grid size-6 place-items-center rounded-md text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-sidebar-ring";

export function HeadingActions<Sort extends ProjectSort>({
  things,
  sort,
  sorts,
  onSort,
  onCollapse,
  newLabel,
  onNew,
}: {
  /** What the group lists, such as "projects". */
  things: string;
  sort: Sort;
  /** The orders it can have. */
  sorts: readonly Sort[];
  onSort: (sort: Sort) => void;
  /** Closes everything in the group, where its rows open and close. */
  onCollapse?: () => void;
  newLabel: string;
  onNew: () => void;
}) {
  const label = onCollapse === undefined ? "Sort" : "Sort and collapse";
  return (
    <>
      <DropdownMenu>
        <Hint
          label={label}
          render={
            <DropdownMenuTrigger
              aria-label={`${label} ${things}`}
              className={BUTTON}
            />
          }
        >
          <ListFilterIcon className="size-3.5" />
        </Hint>
        <DropdownMenuContent align="start" className="min-w-44">
          <DropdownMenuGroup>
            <DropdownMenuLabel>Sort {things}</DropdownMenuLabel>
          </DropdownMenuGroup>
          <DropdownMenuRadioGroup value={sort}>
            {sorts.map((key) => {
              const { label: name, icon: Icon } = SORTS[key];
              return (
                <DropdownMenuRadioItem
                  key={key}
                  value={key}
                  closeOnClick
                  onClick={() => onSort(key)}
                >
                  <Icon />
                  {name}
                </DropdownMenuRadioItem>
              );
            })}
          </DropdownMenuRadioGroup>
          {onCollapse === undefined ? null : (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={onCollapse}>
                Collapse all {things}
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      <Hint
        label={newLabel}
        render={
          <button
            type="button"
            aria-label={newLabel}
            onClick={onNew}
            className={BUTTON}
          />
        }
      >
        <PlusIcon className="size-3.5" />
      </Hint>
    </>
  );
}
