// A changed file in a list: its name and how much changed, and its lines once it is open.
import { cn, Hint } from "@workstation/ui";
import { ChevronDownIcon, ChevronRightIcon } from "lucide-react";
import { type ReactNode, useState } from "react";
import { FileTypeIcon } from "@/features/conversation/files/FileTypeIcon.tsx";
import { type Comments, DiffLines } from "./DiffLines.tsx";

export const KIND = {
  added: "new",
  changed: undefined,
  removed: "removed",
};

export function ChangedFile({
  path,
  name,
  note,
  undone = false,
  added,
  removed,
  url,
  comments,
  children,
}: {
  path: string;
  name: string;
  note: string | undefined;
  undone?: boolean;
  /** Lines; absent for a file that is not text. */
  added: number | undefined;
  removed: number | undefined;
  /** Where its lines are read. */
  url: string;
  comments: Comments;
  /** What can be done with it. */
  children?: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <li>
      <div className="flex items-center gap-1 rounded-md pr-1 hover:bg-muted/50">
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
          className="flex min-w-0 flex-1 items-center gap-2 px-2 py-1.5 text-left text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring [&_svg]:size-3.5 [&_svg]:shrink-0 [&_svg]:text-muted-foreground"
        >
          {open ? <ChevronDownIcon /> : <ChevronRightIcon />}
          <FileTypeIcon path={path} />
          <Hint
            label={path}
            whenCut
            render={
              <span
                className={cn(
                  "min-w-0 truncate font-mono text-xs",
                  undone && "text-muted-foreground line-through",
                )}
              />
            }
          >
            {name}
          </Hint>
          {note === undefined ? null : (
            <span className="shrink-0 text-xs text-muted-foreground">
              {note}
            </span>
          )}
          {added === undefined ? null : (
            <span className="ml-auto shrink-0 text-xs tabular-nums">
              <span className="text-success">+{added}</span>{" "}
              <span className="text-destructive">−{removed}</span>
            </span>
          )}
        </button>
        {children}
      </div>
      {open ? (
        <div className="px-2 pb-2">
          <DiffLines url={url} path={path} comments={comments} />
        </div>
      ) : null}
    </li>
  );
}
