// Home's few settings, behind one icon: its widgets, what its buttons do, and the picture behind it.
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
  IconButton,
} from "@workstation/ui";
import {
  LayoutDashboardIcon,
  MousePointerClickIcon,
  SlidersHorizontalIcon,
} from "lucide-react";
import { PointButton } from "@/features/apps/studios/PointButton.tsx";
import { setPointing, usePointing } from "@/features/apps/studios/selection.ts";
import { usePreferences } from "@/state/settings/preferences.tsx";
import { ON_DEMAND } from "./HomeCard.tsx";
import { setScene, useHome } from "./home.ts";

export function HomeMenu({ onArrange }: { onArrange: () => void }) {
  const { scene, last } = useHome();
  const preferences = usePreferences();
  const pointing = usePointing();
  return (
    <div className="flex items-center gap-1">
      {pointing ? <PointButton /> : null}
      <DropdownMenu>
        <DropdownMenuTrigger
          render={<IconButton label="Home settings" className={ON_DEMAND} />}
        >
          <SlidersHorizontalIcon />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="min-w-60">
          <DropdownMenuItem onClick={onArrange}>
            <LayoutDashboardIcon />
            Arrange widgets
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => setPointing(true)}>
            <MousePointerClickIcon />
            Point at a part to ask about it
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuGroup>
            <DropdownMenuLabel>When I press a button</DropdownMenuLabel>
            <DropdownMenuRadioGroup
              value={String(preferences.value("application.askButtons"))}
              onValueChange={(value) =>
                void preferences.set("application.askButtons", value)
              }
            >
              <DropdownMenuRadioItem value="write">
                Write it in the chat box
              </DropdownMenuRadioItem>
              <DropdownMenuRadioItem value="send">
                Send it at once
              </DropdownMenuRadioItem>
            </DropdownMenuRadioGroup>
          </DropdownMenuGroup>
          <DropdownMenuSeparator />
          <DropdownMenuGroup>
            <DropdownMenuLabel>Background picture</DropdownMenuLabel>
            <DropdownMenuRadioGroup
              value={scene === "none" ? "none" : "all"}
              onValueChange={(value) =>
                setScene(value === "none" ? "none" : last)
              }
            >
              <DropdownMenuRadioItem value="all">
                Behind all of Home
              </DropdownMenuRadioItem>
              <DropdownMenuRadioItem value="none">None</DropdownMenuRadioItem>
            </DropdownMenuRadioGroup>
          </DropdownMenuGroup>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
