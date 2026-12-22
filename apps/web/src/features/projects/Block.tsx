// A titled block of a project page.
import type { ReactNode } from "react";

export function Block({
  title,
  aside,
  children,
}: {
  title: string;
  aside?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section
      aria-label={title}
      className="flex min-w-0 flex-col gap-3 rounded-xl bg-muted/40 p-4"
    >
      <div className="flex items-start gap-2">
        <h2 className="min-w-0 flex-1 text-sm font-medium">{title}</h2>
        {aside}
      </div>
      {children}
    </section>
  );
}
