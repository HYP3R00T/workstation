// The right sidebar: the inspector, for details beside the main area. Nothing feeds it yet; later it shows a
// conversation's details, a tool call's full output, and a studio's own panels. Settings and accounts live in
// Preferences, not here.
import { PanelRightIcon, XIcon } from "lucide-react";
import { useShortcut } from "@/commands/CommandProvider.tsx";
import { ControlButton } from "@/components/ControlButton.tsx";
import { SidebarHeader } from "@/components/SidebarHeader.tsx";
import { useShell } from "./shell.tsx";

export function RightSidebar() {
  const shell = useShell();
  const shortcut = useShortcut("view.toggleRightPanel");
  return (
    <div className="flex h-full flex-col">
      <SidebarHeader title="Inspector">
        <ControlButton
          label="Hide the inspector"
          shortcut={shortcut}
          side="bottom"
          onClick={() => shell.close("right")}
        >
          <XIcon />
        </ControlButton>
      </SidebarHeader>
      <div className="flex flex-1 flex-col items-center justify-center gap-2 px-6 pb-12 text-center">
        <span className="grid size-10 place-items-center rounded-lg border bg-background text-muted-foreground">
          <PanelRightIcon className="size-5" />
        </span>
        <p className="text-sm font-medium">Nothing to inspect yet</p>
        <p className="text-xs leading-relaxed text-muted-foreground">
          Details of a conversation, a tool call's full output, and a studio's
          own panels will show here.
        </p>
      </div>
    </div>
  );
}
