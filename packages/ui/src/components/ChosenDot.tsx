// The one sign for what is chosen in a list where one thing is: a green dot at the end of its row, whose words are a
// little heavier (`CHOSEN_ROW`). Where several can be on at once, each row has a checkbox instead.
import { cn } from "cn";

/** For the row the dot is on. */
export const CHOSEN_ROW = "font-medium text-foreground";

export function ChosenDot({
  label,
  className,
}: {
  /** What a screen reader says, for a row that does not itself say that it is the chosen one. */
  label?: string;
  className?: string;
}) {
  return (
    <span
      {...(label === undefined
        ? { "aria-hidden": true }
        : { role: "img", "aria-label": label })}
      className={cn(
        "m-1 block size-2 shrink-0 rounded-full bg-success",
        className,
      )}
    />
  );
}
