// The selected machine's studios, in the secondary sidebar. Studios do not exist yet: this is where each studio
// installed on the machine will be listed, to open it in the main area. Until then it says so.

import { EmptyState } from "@workstation/ui";
import { LayoutGridIcon } from "lucide-react";

export function StudiosPanel({ machineName }: { machineName: string }) {
  return (
    <div className="flex h-full flex-col">
      <div className="h-10 shrink-0" />
      <EmptyState
        icon={<LayoutGridIcon />}
        title="No studios yet"
        description={`Studios installed on ${machineName} will be listed here, to open them.`}
        className="pb-24"
      />
    </div>
  );
}
