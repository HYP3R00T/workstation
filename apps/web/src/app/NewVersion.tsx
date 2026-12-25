// In the status bar after Workstation moved to another version, while this window still shows the one from before: the
// page, which goes by itself once nothing gets lost (state/newer-page.ts), or the desktop app around it, which the
// owner opens again when it suits them.
import {
  Button,
  cn,
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@workstation/ui";
import { RotateCwIcon } from "lucide-react";
import { desktopApp } from "@/lib/desktop-app.ts";
import { newerPage, openNewer } from "@/state/newer-page.ts";
import { newerApp } from "./DesktopNews.tsx";
import { PopupHeader, SEGMENT } from "./Readout.tsx";

export function NewVersion() {
  const page = newerPage.use();
  const app = newerApp.use();
  if (!page && !app) return null;
  // The app opens the page anew too.
  const again = app ? () => void desktopApp?.startAgain() : openNewer;
  return (
    <Popover>
      <PopoverTrigger className={cn(SEGMENT, "text-foreground")}>
        <RotateCwIcon className="size-3" />
        {page ? "Reload to finish the update" : "App update ready"}
      </PopoverTrigger>
      <PopoverContent
        side="top"
        align="end"
        className="flex w-80 flex-col gap-2 text-xs"
      >
        <PopupHeader title="Workstation changed its version" />
        <p className="text-muted-foreground">
          {page
            ? "This window still shows the one from before. It reloads by itself once nothing you typed or attached would be lost."
            : "The page is up to date. The desktop app around it changes when it opens again."}
        </p>
        <p className="text-muted-foreground">
          {app ? "Opening it again" : "Reloading now"} keeps the text in the
          message box. Attached files and what you typed elsewhere are lost.
        </p>
        <div className="flex justify-end">
          <Button size="sm" onClick={again}>
            <RotateCwIcon />
            {app ? "Open again" : "Reload now"}
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}
