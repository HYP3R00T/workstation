// The plug at the top of a chat: shows and hides everything it can use (features/uses/UsesPanel.tsx).
import { IconButton } from "@workstation/ui";
import { PlugIcon } from "lucide-react";
import type { ComponentProps } from "react";

export function UsesButton({
  open,
  onToggle,
  side,
}: {
  open: boolean;
  onToggle: (open: boolean) => void;
  side?: NonNullable<ComponentProps<typeof IconButton>["side"]>;
}) {
  return (
    <IconButton
      label="What it can use"
      aria-pressed={open}
      className={open ? "bg-foreground/15 text-foreground" : undefined}
      onClick={() => onToggle(!open)}
      {...(side === undefined ? {} : { side })}
    >
      <PlugIcon />
    </IconButton>
  );
}
