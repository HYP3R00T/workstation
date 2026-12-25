// One part of what an agent receives, as a box that opens and closes: shut until opened, and remembered in this
// browser. A part that is text shows it rendered, with a button in the box for the plain characters.
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
  IconButton,
  InfoTip,
  useFolded,
} from "@workstation/ui";
import { cn } from "cn";
import { ChevronRightIcon, Code2Icon, EyeIcon } from "lucide-react";
import { type ReactNode, useState } from "react";
import { PromptText } from "./PromptText.tsx";

export function PromptBox({
  id,
  title,
  count,
  about,
  info,
  text,
  actions,
  children,
}: {
  /** Names the box among all, to remember whether it is open. */
  id: string;
  title: string;
  /** Its size, at the right. */
  count?: ReactNode;
  /** What the info button is called. */
  about: string;
  info: ReactNode;
  /** The part's text; leave out for a part that is something else, given as children. */
  text?: string;
  actions?: ReactNode;
  children?: ReactNode;
}) {
  const [open, setOpen] = useFolded(`prompt:${id}`);
  const [raw, setRaw] = useState(false);
  return (
    <Collapsible
      open={open}
      onOpenChange={setOpen}
      render={
        <section
          aria-label={title}
          className="min-w-0 overflow-hidden rounded-xl bg-card"
        />
      }
    >
      {/* The whole bar opens the box: the trigger covers it, and only the buttons sit above it. */}
      <div className="relative flex h-10 items-center gap-1 pr-2 pl-3 hover:bg-muted/40 has-[>button:focus-visible]:ring-2 has-[>button:focus-visible]:ring-ring/50 has-[>button:focus-visible]:ring-inset">
        <CollapsibleTrigger
          aria-label={title}
          className="absolute inset-0 outline-none"
        />
        <ChevronRightIcon
          className={cn(
            "pointer-events-none size-3.5 shrink-0 text-muted-foreground transition-transform",
            open && "rotate-90",
          )}
        />
        <h4 className="pointer-events-none min-w-0 flex-1 truncate pl-1 text-sm font-medium">
          {title}
        </h4>
        {count === undefined ? null : (
          <span className="pointer-events-none text-xs text-muted-foreground tabular-nums">
            {count}
          </span>
        )}
        <div className="relative flex shrink-0 items-center">
          {open && text !== undefined ? (
            <IconButton
              label={raw ? "Show rendered" : "Show raw"}
              onClick={() => setRaw(!raw)}
            >
              {raw ? <EyeIcon /> : <Code2Icon />}
            </IconButton>
          ) : null}
          {actions}
          <InfoTip label={about} side="left">
            {info}
          </InfoTip>
        </div>
      </div>
      <CollapsibleContent>
        <div className="min-w-0 px-4 pt-1 pb-4">
          {text === undefined ? children : <PromptText text={text} raw={raw} />}
        </div>
      </CollapsibleContent>
    </Collapsible>
  );
}
