// What stands on a page of widgets only while it is arranged: the list to add from, and the way back to how one of
// Workstation's own came.
import { OWN_WIDGET } from "@workstation/protocol";
import {
  Button,
  IconButton,
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@workstation/ui";
import { PlusIcon, RotateCcwIcon, Trash2Icon } from "lucide-react";
import { NamedIcon } from "@/components/NamedIcon.tsx";
import { deleteWidget, originalWidget, useWidgetState } from "./surfaces.ts";
import type { Widget } from "./widgets.ts";

/** For one of Workstation's own that was changed: the way back to how it came. */
export function Original({ widget: { info } }: { widget: Widget }) {
  const shipped = useWidgetState()?.own.find(
    ({ id }) => id === info.id,
  )?.shipped;
  if (shipped?.changed !== true) return null;
  return (
    <IconButton
      label={shipped.newer ? "Take the newer one" : "Back to the original"}
      onClick={() => void originalWidget(info.id)}
    >
      <RotateCcwIcon className={shipped.newer ? "text-info" : undefined} />
    </IconButton>
  );
}

/** The widgets that are not on the page, each added at its end. */
export function AddWidget({
  widgets,
  onAdd,
}: {
  widgets: readonly Widget[];
  onAdd: (widget: Widget) => void;
}) {
  return (
    <Popover>
      <PopoverTrigger
        render={
          <Button variant="ghost" size="sm" disabled={widgets.length === 0} />
        }
      >
        <PlusIcon />
        Add
      </PopoverTrigger>
      <PopoverContent
        align="end"
        aria-label="Add a widget"
        className="max-h-(--available-height) w-max max-w-(--available-width) min-w-64 gap-0 overflow-y-auto p-1"
      >
        {widgets.map((widget) => (
          <div key={widget.info.id} className="flex items-center">
            <Button
              variant="ghost"
              size="sm"
              className="min-w-0 flex-1 justify-start font-normal"
              onClick={() => onAdd(widget)}
            >
              <NamedIcon name={widget.info.icon} />
              <span className="min-w-0 flex-1 truncate text-left">
                {widget.info.title}
              </span>
              {widget.info.studio === undefined ? null : (
                <span className="text-xs text-muted-foreground">
                  {widget.info.studio}
                </span>
              )}
            </Button>
            {widget.info.id.startsWith(OWN_WIDGET) ? (
              <IconButton
                danger
                label={`Delete ${widget.info.title}`}
                onClick={() => void deleteWidget(widget.info.id)}
              >
                <Trash2Icon />
              </IconButton>
            ) : null}
          </div>
        ))}
      </PopoverContent>
    </Popover>
  );
}
