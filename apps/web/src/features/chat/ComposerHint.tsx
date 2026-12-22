// The line under the message box that says what its marks do.

import { cn } from "@workstation/ui";
import type { ReactNode } from "react";
/** A key in the hint line under the box, drawn as a small keycap. */
export function HintKey({ children }: { children: ReactNode }) {
  return (
    <kbd className="inline-grid h-4 min-w-4 place-items-center rounded border border-border/70 px-1 font-sans text-[10px] leading-none">
      {children}
    </kbd>
  );
}

export type Mark = "/" | "#" | "$" | "@";

/**
 * Its room stays while it is dim, so showing it moves nothing; its buttons keep the box focused. Lined up with the text
 * in the box.
 */
export function ComposerHint({
  lit,
  paths,
  agents,
  onChoose,
}: {
  /** The box is focused and empty. */
  lit: boolean;
  /** There is a folder to mention paths of. */
  paths: boolean;
  agents: boolean;
  onChoose: (mark: Mark) => void;
}) {
  const marks: { mark: Mark; label: string }[] = [
    ...(paths ? [{ mark: "@" as const, label: "files" }] : []),
    { mark: "/", label: "commands" },
    ...(agents ? [{ mark: "#" as const, label: "agents" }] : []),
    { mark: "$", label: "skills" },
  ];
  return (
    <p
      className={cn(
        "mt-2 flex h-4 items-center gap-3 overflow-hidden px-2 text-[11px] whitespace-nowrap text-muted-foreground/80 transition-opacity duration-(--motion-duration)",
        lit ? "opacity-100" : "opacity-70",
      )}
    >
      {marks.map(({ mark, label }) => (
        <button
          key={mark}
          type="button"
          tabIndex={-1}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => onChoose(mark)}
          className="flex items-center gap-1 rounded hover:text-foreground"
        >
          <HintKey>{mark}</HintKey> {label}
        </button>
      ))}
    </p>
  );
}
