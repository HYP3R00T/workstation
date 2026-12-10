// The selected machine's studios, in the secondary sidebar. Studios do not exist yet: this is where each studio
// installed on the machine will be listed, to open it in the main area. Until then it says so.
import { LayoutGridIcon } from "lucide-react";
import { SidebarHeader } from "@/components/SidebarHeader.tsx";

export function StudiosPanel({ machineName }: { machineName: string }) {
  return (
    <div className="flex h-full flex-col">
      <SidebarHeader title="Studios" />
      <div className="flex flex-1 flex-col items-center justify-center gap-2 px-6 pb-12 text-center">
        <span className="grid size-10 place-items-center rounded-lg border bg-background text-muted-foreground">
          <LayoutGridIcon className="size-5" />
        </span>
        <p className="text-sm font-medium">No studios yet</p>
        <p className="text-xs leading-relaxed text-muted-foreground">
          Studios installed on {machineName} will be listed here, to open them.
        </p>
      </div>
    </div>
  );
}
