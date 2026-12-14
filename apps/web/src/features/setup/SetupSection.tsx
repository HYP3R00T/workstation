// One section of the setup sidebar: a one-line header with a count that folds the section open and shut, remembered
// in this browser, and a small link to the section's page in Preferences.
import type { PreferenceTab } from "@workstation/protocol/settings";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
  ControlButton,
} from "@workstation/ui";
import { ChevronRightIcon, SlidersHorizontalIcon } from "lucide-react";
import { type ReactNode, useState } from "react";
import { useShell } from "@/app/shell.tsx";

const OPEN_KEY = "workstation.setup.sections";

function stored(): Record<string, boolean> {
  try {
    return JSON.parse(localStorage.getItem(OPEN_KEY) ?? "{}") as Record<
      string,
      boolean
    >;
  } catch {
    return {};
  }
}

export function SetupSection({
  id,
  title,
  summary,
  preferences,
  defaultOpen = true,
  actions,
  children,
}: {
  /** Names the section in the remembered state. */
  id: string;
  title: string;
  /** Shown at the end of the header, such as a count. */
  summary?: ReactNode;
  /** The Preferences page that holds the defaults behind this section. */
  preferences?: PreferenceTab;
  defaultOpen?: boolean;
  /** Small buttons beside the link, such as a reset. */
  actions?: ReactNode;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(() => stored()[id] ?? defaultOpen);
  const shell = useShell();
  return (
    <Collapsible
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        localStorage.setItem(
          OPEN_KEY,
          JSON.stringify({ ...stored(), [id]: next }),
        );
      }}
      render={<section aria-label={title} />}
    >
      <div className="flex h-8 items-center gap-1">
        <CollapsibleTrigger className="group/trigger flex min-w-0 flex-1 items-center gap-1.5 rounded-md px-1 text-left text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring">
          <ChevronRightIcon className="size-3.5 shrink-0 text-muted-foreground transition-transform group-data-[panel-open]/trigger:rotate-90" />
          <h3 className="font-semibold text-foreground">{title}</h3>
          <span className="ml-auto truncate text-xs text-muted-foreground tabular-nums">
            {summary}
          </span>
        </CollapsibleTrigger>
        {actions ??
          (preferences !== undefined ? (
            <span aria-hidden className="size-7 shrink-0" />
          ) : null)}
        {preferences === undefined ? null : (
          <ControlButton
            label={`${title} in Preferences`}
            side="left"
            onClick={() => shell.openPreferences(preferences)}
          >
            <SlidersHorizontalIcon />
          </ControlButton>
        )}
      </div>
      <CollapsibleContent>
        <div className="flex flex-col gap-0.5 pt-1">{children}</div>
      </CollapsibleContent>
    </Collapsible>
  );
}
