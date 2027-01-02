// The rows inside an opened group, and how a long list is shown: a few first, more with a click, and the few again.
import { Button, cn } from "@workstation/ui";
import { type ReactNode, useState } from "react";
import { tokensText } from "./words.ts";

/** How many are added at once at most, so that no click makes an endless page. */
const STEP = 50;

/** How many of a list show: `first`, until more are asked for, and again once it is another list. */
export function useShown(first: number, list = "") {
  const [state, setState] = useState({ list, count: first });
  const count = state.list === list ? state.count : first;
  const setCount = (next: number) => setState({ list, count: next });
  return {
    count,
    /** `all` is how many there are. */
    rest: (all: number) => {
      const left = Math.min(all - count, STEP);
      return left <= 0 && count === first ? null : (
        <div className="flex gap-1">
          {left > 0 ? (
            <More onClick={() => setCount(count + left)}>Show {left} more</More>
          ) : null}
          {count > first ? (
            <More onClick={() => setCount(first)}>Show less</More>
          ) : null}
        </div>
      );
    },
  };
}

export const More = ({
  onClick,
  children = "Show more",
}: {
  onClick: () => void;
  children?: ReactNode;
}) => (
  <Button
    variant="ghost"
    size="sm"
    className="ml-1 text-muted-foreground"
    onClick={onClick}
  >
    {children}
  </Button>
);

/** One row: what it is, a few dim facts, its tokens, and under it words of its own. */
export function WorkLine({
  icon,
  title,
  facts,
  tokens,
  text,
  bad = false,
  titleBad = false,
  open,
  onClick,
}: {
  icon: ReactNode;
  title: ReactNode;
  facts?: string;
  tokens?: number | undefined;
  text?: string | undefined;
  /** Its words tell of a failure. */
  bad?: boolean;
  titleBad?: boolean;
  /** Absent for a row that does not open. */
  open?: boolean;
  onClick?: (() => void) | undefined;
}) {
  const Row = onClick === undefined ? "div" : "button";
  return (
    <Row
      {...(onClick === undefined ? {} : { type: "button", onClick })}
      aria-expanded={open}
      className={cn(
        "grid w-full grid-cols-[1.125rem_minmax(0,1fr)_3.75rem] items-center gap-x-3 rounded-lg px-3 py-2 text-left outline-none @min-[38rem]:grid-cols-[1.125rem_minmax(0,1fr)_auto_4.5rem]",
        onClick !== undefined &&
          "hover:bg-foreground/5 focus-visible:ring-2 focus-visible:ring-ring",
        open && "bg-foreground/5",
      )}
    >
      <span className="flex justify-center">{icon}</span>
      <span
        className={cn(
          "min-w-0 truncate text-[14.5px]",
          titleBad && "text-destructive",
        )}
      >
        {title}
      </span>
      <span className="max-w-80 truncate text-[13px] text-muted-foreground tabular-nums @max-[38rem]:order-last @max-[38rem]:col-span-2 @max-[38rem]:col-start-2 @max-[38rem]:max-w-full">
        {facts}
      </span>
      <span className="text-right text-[13.5px] tabular-nums">
        {tokens === undefined ? null : tokensText(tokens)}
      </span>
      {text === undefined ? null : (
        <span
          className={cn(
            "col-span-2 col-start-2 truncate text-[13.5px]",
            bad ? "text-destructive" : "text-muted-foreground",
          )}
        >
          {text}
        </span>
      )}
    </Row>
  );
}
