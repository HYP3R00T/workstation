// The bar at the top of a page: where you are, the current place last and in full weight, and the page's own actions at
// the right end. Every page has one, so moving between pages keeps the same frame.
import { cn } from "cn";
import { createContext, type ReactNode, useContext } from "react";

/** What stands before a page's title: on a narrow window, the way back to the list the page was chosen from. */
const Start = createContext<ReactNode>(null);
export const PageStartProvider = Start.Provider;
export const PageStart = () => useContext(Start);

export function PageHeader({
  trail,
  actions,
  className,
}: {
  /** The places from the top down to this page; the last one is this page. */
  trail: ReactNode[];
  actions?: ReactNode;
  className?: string;
}) {
  return (
    <header
      className={cn(
        "flex h-11 shrink-0 items-center gap-2 px-4 text-sm",
        className,
      )}
    >
      <PageStart />
      {trail.map((part, index) => (
        <span
          // biome-ignore lint/suspicious/noArrayIndexKey: a trail's places keep their order
          key={index}
          className={cn(
            "flex min-w-0 items-center gap-2",
            index === trail.length - 1
              ? "font-medium"
              : "shrink-0 text-muted-foreground",
          )}
        >
          {index === 0 ? null : (
            <span className="text-muted-foreground/60">/</span>
          )}
          <span className="flex min-w-0 items-center gap-2 truncate [&_svg]:size-4 [&_svg]:shrink-0">
            {part}
          </span>
        </span>
      ))}
      {actions === undefined ? null : (
        <span className="ml-auto flex shrink-0 items-center gap-1">
          {actions}
        </span>
      )}
    </header>
  );
}
