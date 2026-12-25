// The studio on screen, in the status bar: a menu of its screens, and the way back to all studios. A studio draws its
// own navigation; this one works in every studio.
import {
  cn,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@workstation/ui";
import { LayoutGridIcon } from "lucide-react";
import {
  closeStudio,
  openStudio,
  type StudioView,
  useStudios,
} from "@/features/studios/runtime.ts";
import { SEGMENT } from "./Readout.tsx";

export function StudioSegment({ view }: { view: StudioView }) {
  const studio = useStudios().loaded[view.studio];
  const name = studio?.info.name ?? view.studio;
  const screens = studio?.added.screens ?? [];
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label={`${name}: its screens`}
        className={cn(SEGMENT)}
      >
        <LayoutGridIcon className="size-3" />
        {name}
      </DropdownMenuTrigger>
      <DropdownMenuContent side="top" align="start" className="w-52">
        <DropdownMenuRadioGroup
          aria-label="Screen"
          value={view.screen === "" ? screens[0]?.id : view.screen}
          onValueChange={(screen: string) =>
            openStudio({ studio: view.studio, screen, params: {} })
          }
        >
          {screens.map(({ id, title }) => (
            <DropdownMenuRadioItem key={id} value={id} closeOnClick>
              {title}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem onClick={closeStudio}>
          <LayoutGridIcon />
          All studios
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
