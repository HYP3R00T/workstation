// A long list's first ten, and a button for the rest.
import { Button } from "@workstation/ui";
import { type ReactNode, useState } from "react";

const FIRST = 10;

export function ShowMore<T>({
  items,
  whole = false,
  children,
}: {
  items: readonly T[];
  /** Nothing is held back. */
  whole?: boolean;
  children: (shown: readonly T[]) => ReactNode;
}) {
  const [all, setAll] = useState(false);
  const left = items.length - FIRST;
  return (
    <>
      {children(all || whole ? items : items.slice(0, FIRST))}
      {all || whole || left <= 0 ? null : (
        <Button
          variant="ghost"
          size="sm"
          className="ml-6 self-start text-muted-foreground"
          onClick={() => setAll(true)}
        >
          Show {left} more
        </Button>
      )}
    </>
  );
}
