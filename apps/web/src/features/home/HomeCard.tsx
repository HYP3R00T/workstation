// A card on Home's right half: its title, and what belongs to it.
import type { ReactNode } from "react";

/** The ground of every card on Home, widgets too: the picture shows through a little. */
export const CARD = "rounded-xl bg-card/95 ring-1 ring-border/60";

export function HomeCard({
  title,
  aside,
  children,
}: {
  /** Words, or the tabs that stand for them. */
  title: ReactNode;
  aside?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className={`${CARD} p-2.5`}>
      <div className="mb-1 flex min-h-8 items-center gap-2 pl-2.5">
        <div className="min-w-0 flex-1">
          {typeof title === "string" ? (
            <h2 className="text-base font-semibold">{title}</h2>
          ) : (
            title
          )}
        </div>
        {aside}
      </div>
      {children}
    </section>
  );
}
