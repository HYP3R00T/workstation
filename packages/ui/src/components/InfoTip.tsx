// The app's one "what is this?" button: a small info icon beside a heading or label that opens a card with a line or
// two of explanation when the pointer rests on it or it gets focus. Use it where a page would otherwise need a
// paragraph under the heading; keep what it says short. A hover label for a control is Hint's job, not this.
import { InfoIcon } from "lucide-react";
import type { ReactNode } from "react";
import {
  HoverCard,
  HoverCardContent,
  HoverCardTrigger,
} from "../ui/hover-card.tsx";

export function InfoTip({
  label,
  title,
  children,
  side = "bottom",
}: {
  /** What the button is called for screen readers, such as "About this list". */
  label: string;
  /** A heading inside the card. */
  title?: ReactNode;
  /** The explanation: a sentence or two. */
  children: ReactNode;
  side?: "top" | "bottom" | "left" | "right";
}) {
  return (
    <HoverCard>
      <HoverCardTrigger
        delay={150}
        render={
          <button
            type="button"
            aria-label={label}
            className="inline-flex size-5 shrink-0 items-center justify-center rounded-full text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring [&_svg]:size-3.5"
          />
        }
      >
        <InfoIcon />
      </HoverCardTrigger>
      <HoverCardContent side={side} className="grid gap-1">
        {title === undefined ? null : (
          <div className="font-medium">{title}</div>
        )}
        <div className="text-muted-foreground">{children}</div>
      </HoverCardContent>
    </HoverCard>
  );
}
