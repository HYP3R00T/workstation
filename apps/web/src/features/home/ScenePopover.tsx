import {
  Button,
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@workstation/ui";
import { ImageIcon } from "lucide-react";
import { useShell } from "@/state/shell.ts";
import { ScenePicker } from "./ScenePicker.tsx";

/** The scene behind Home, picked while arranging it. The greeting is in Appearance. */
export function ScenePopover() {
  const shell = useShell();
  return (
    <Popover>
      <PopoverTrigger render={<Button variant="ghost" size="sm" />}>
        <ImageIcon />
        Scene
      </PopoverTrigger>
      <PopoverContent
        align="end"
        sideOffset={8}
        aria-label="Scene"
        className="w-[22rem] gap-3 rounded-xl p-3"
      >
        <ScenePicker
          compact
          min={0}
          onUpload={() => shell.openPreferences("appearance")}
        />
        <button
          type="button"
          onClick={() => shell.openPreferences("appearance")}
          className="self-start text-xs text-muted-foreground outline-none hover:text-foreground focus-visible:underline"
        >
          Greeting and your own picture in Appearance
        </button>
      </PopoverContent>
    </Popover>
  );
}
