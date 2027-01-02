// A card on Home's right half: its title, and what belongs to it.
import type { ReactNode } from "react";

/** The ground of every card on Home, widgets too: the picture shows through a little. */
const CARD = "rounded-[18px] bg-card/90";

/** A control of a section that is in sight while the pointer or the keyboard is in it, and always on a touch screen. */
export const ON_DEMAND =
  "opacity-0 transition-opacity group-hover/section:opacity-100 group-focus-within/section:opacity-100 data-popup-open:opacity-100 pointer-coarse:opacity-100";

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
    <section className={`group/section ${CARD} p-3`}>
      <div className="mb-1 flex min-h-8 items-center gap-2 pl-2.5">
        <div className="min-w-0 flex-1">
          {typeof title === "string" ? (
            <h2 className="text-[15px] font-medium">{title}</h2>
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
