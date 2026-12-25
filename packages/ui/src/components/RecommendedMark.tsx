// The one sign that a choice is the recommended one: a small icon beside it, never the word. The word, or what exactly is
// recommended, shows on hover and is what a screen reader says.
import { BadgeCheckIcon } from "lucide-react";
import { Hint } from "./Hint.tsx";

export function RecommendedMark({
  label = "Recommended",
}: {
  /** What it says, such as "Recommended: 80–90%". */
  label?: string;
}) {
  return (
    <Hint
      label={label}
      render={
        <span
          role="img"
          aria-label={label}
          className="inline-flex shrink-0 text-success [&_svg]:size-4"
        />
      }
    >
      <BadgeCheckIcon aria-hidden="true" />
    </Hint>
  );
}
