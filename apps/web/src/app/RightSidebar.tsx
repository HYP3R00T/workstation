// The right sidebar: the setup of the conversation in the main area, beside it. It has no title row: the status bar's
// button and its shortcut show and hide it. Later it also shows a tool call's full output and a studio's own panels.
import type { ReactNode } from "react";
import { ScrollArea } from "@/components/ui/scroll-area.tsx";

export function RightSidebar({ children }: { children: ReactNode }) {
  return (
    <div className="flex h-full min-h-0 flex-col">
      <ScrollArea className="min-h-0 flex-1">{children}</ScrollArea>
    </div>
  );
}
