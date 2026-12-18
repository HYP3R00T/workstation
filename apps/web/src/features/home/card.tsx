// The quiet card Home's grid is made of: an icon and a title, then its content. It fills its grid cell, so the
// cards in one row share one height.
import type { ReactNode } from "react";

/** One quiet card below the fold. */
export function Card({
  icon,
  title,
  action,
  children,
}: {
  icon: ReactNode;
  title: string;
  /** On the right of the title, such as a link to the full view. */
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section
      aria-label={title}
      className="flex h-full min-h-36 min-w-0 flex-col gap-3 rounded-xl bg-card/85 p-4 backdrop-blur-md"
    >
      <h2 className="flex items-center gap-2 text-xs font-medium text-muted-foreground [&_svg]:size-3.5">
        {icon}
        <span className="flex-1">{title}</span>
        {action}
      </h2>
      {children}
    </section>
  );
}

export function Quiet({ children }: { children: ReactNode }) {
  return <p className="text-sm text-muted-foreground">{children}</p>;
}
