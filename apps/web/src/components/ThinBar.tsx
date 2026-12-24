// A thin bar filled to a share from 0 to 1, in one quiet colour; the warning colour says it needs a look.
import { cn } from "@workstation/ui";

export function ThinBar({
  share,
  warn = false,
}: {
  share: number;
  warn?: boolean;
}) {
  return (
    <div className="h-1 overflow-hidden rounded-full bg-foreground/10">
      <div
        className={cn(
          "h-full rounded-full",
          warn ? "bg-warning" : "bg-foreground/60",
        )}
        style={{ width: `${Math.min(1, Math.max(0, share)) * 100}%` }}
      />
    </div>
  );
}
