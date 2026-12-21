// The bar at the top of a side panel: an optional way back, the panel's name, and its own actions with the close last.
// Every panel beside a conversation has one, so they line up with the page bar beside them.
import { cn } from "cn";
import { ChevronLeftIcon } from "lucide-react";
import type { ReactNode } from "react";
import { IconButton } from "./IconButton.tsx";

export function PanelHeader({
  title,
  onBack,
  backLabel = "Back",
  actions,
  className,
}: {
  title?: ReactNode;
  /** Shows a back arrow before the title, for a view opened from the panel's list. */
  onBack?: () => void;
  backLabel?: string;
  actions?: ReactNode;
  className?: string;
}) {
  return (
    <header
      className={cn(
        "flex h-11 shrink-0 items-center gap-1",
        onBack === undefined ? "pr-2 pl-3" : "px-2",
        className,
      )}
    >
      {onBack === undefined ? null : (
        <IconButton label={backLabel} onClick={onBack}>
          <ChevronLeftIcon />
        </IconButton>
      )}
      <h2 className="min-w-0 flex-1 truncate text-sm font-medium">{title}</h2>
      {actions === undefined ? null : (
        <div className="flex shrink-0 items-center gap-1">{actions}</div>
      )}
    </header>
  );
}
