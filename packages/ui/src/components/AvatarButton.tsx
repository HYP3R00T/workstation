// Dedicated avatar button for the Coordinator or user profile: fills its hit target without cramped inner padding.
import { cn } from "cn";
import type { ReactNode } from "react";
import { Kbd } from "../ui/kbd.tsx";
import { Tooltip, TooltipContent, TooltipTrigger } from "../ui/tooltip.tsx";

/**
 * Full-bleed avatar button for navigation rails and headers.
 * In compact/icon mode it renders the avatar at `size-7` with an active ring instead of shrinking inside `p-2`.
 */
export function AvatarButton({
  label,
  shortcut,
  avatar,
  active = false,
  compact = false,
  side = "right",
  onClick,
  className,
}: {
  label: string;
  shortcut?: string;
  avatar: ReactNode;
  active?: boolean;
  compact?: boolean;
  side?: "top" | "bottom" | "left" | "right";
  onClick?: () => void;
  className?: string;
}) {
  const button = (
    <button
      type="button"
      aria-label={label}
      aria-pressed={active}
      data-active={active || undefined}
      onClick={onClick}
      className={cn(
        "flex items-center rounded-lg outline-none transition-colors duration-(--motion-duration) focus-visible:ring-2 focus-visible:ring-sidebar-ring",
        compact
          ? "size-8 justify-center overflow-hidden p-0 opacity-90 hover:opacity-100 data-[active=true]:opacity-100"
          : cn(
              "h-9 w-full gap-2.5 px-1.5 text-sm",
              active
                ? "bg-sidebar-accent font-medium text-sidebar-accent-foreground"
                : "text-sidebar-foreground/85 hover:bg-sidebar-accent/60 hover:text-sidebar-foreground",
            ),
        className,
      )}
    >
      <span
        className={cn(
          "flex shrink-0 items-center justify-center overflow-hidden",
          compact ? "size-full" : "size-6 rounded-md",
        )}
      >
        {avatar}
      </span>
      {compact ? null : (
        <span className="min-w-0 flex-1 truncate text-left">{label}</span>
      )}
    </button>
  );

  if (!compact) return button;

  return (
    <Tooltip>
      <TooltipTrigger render={button} />
      <TooltipContent side={side} className="flex items-center gap-2">
        <span>{label}</span>
        {shortcut === undefined ? null : <Kbd>{shortcut}</Kbd>}
      </TooltipContent>
    </Tooltip>
  );
}
