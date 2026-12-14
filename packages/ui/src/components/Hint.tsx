// Styled tooltip wrapper replacing native HTML `title=` attributes for consistent timing, contrast, and shortcut display.
import type { ReactNode } from "react";
import { Kbd } from "../ui/kbd.tsx";
import { Tooltip, TooltipContent, TooltipTrigger } from "../ui/tooltip.tsx";

/**
 * Wraps any inline text, badge, or element with a styled Tooltip instead of a native `title=` attribute.
 */
export function Hint({
  label,
  shortcut,
  side = "top",
  children,
}: {
  label: string;
  shortcut?: string;
  side?: "top" | "bottom" | "left" | "right";
  children: ReactNode;
}) {
  return (
    <Tooltip>
      <TooltipTrigger render={<span className="inline-flex min-w-0" />}>
        {children}
      </TooltipTrigger>
      <TooltipContent side={side} className="flex items-center gap-2">
        <span>{label}</span>
        {shortcut === undefined ? null : <Kbd>{shortcut}</Kbd>}
      </TooltipContent>
    </Tooltip>
  );
}
