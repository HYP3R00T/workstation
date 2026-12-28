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
import {
  PlusIcon,
  RotateCcwIcon,
  SparklesIcon,
  Trash2Icon,
} from "lucide-react";
import { useContext } from "react";
import { NamedIcon } from "@/components/NamedIcon.tsx";
import { useAsk } from "@/state/window/ask.ts";
import { ATHENA } from "@/state/window/tab-moves.ts";
import { WidgetPlaceContext } from "./place.ts";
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

/** The widgets that are not on the page, each added at its end, and the way to have another made. */
export function AddWidget({
  widgets,
  onAdd,
}: {
  widgets: readonly Widget[];
  onAdd: (widget: Widget) => void;
}) {
  const { workspace } = useContext(WidgetPlaceContext);
  const ask = useAsk(workspace);
  const shipped = new Set(
    useWidgetState()?.own.flatMap((item) =>
      item.shipped === undefined ? [] : [item.id],
    ),
  );
  const of = (group: "studio" | "workstation" | "own") =>
    widgets.filter(
      ({ info }) =>
        group ===
        (info.studio !== undefined
          ? "studio"
          : shipped.has(info.id)
            ? "workstation"
            : "own"),
    );
  return (
    <Popover>
      <PopoverTrigger render={<Button variant="ghost" size="sm" />}>
        <PlusIcon />
        Add
      </PopoverTrigger>
      <PopoverContent
        align="end"
        aria-label="Add a widget"
        className="max-h-(--available-height) w-max max-w-(--available-width) min-w-64 gap-0 overflow-y-auto p-1"
      >
        <Group title="From your studios" widgets={of("studio")} onAdd={onAdd} />
        <Group
          title="From Workstation"
          widgets={of("workstation")}
          onAdd={onAdd}
        />
        <Group title="Made for you" widgets={of("own")} onAdd={onAdd} />
        <Button
          variant="ghost"
          size="sm"
          className="mt-1 justify-start font-normal"
          onClick={() =>
            void ask({
              space: ATHENA,
              text: "Make a widget that shows ",
              unfinished: true,
            })
          }
        >
          <SparklesIcon />
          Ask {workspace?.profile.name ?? "Athena"} to make one
        </Button>
      </PopoverContent>
    </Popover>
  );
}

function Group({
  title,
  widgets,
  onAdd,
}: {
  title: string;
  widgets: readonly Widget[];
  onAdd: (widget: Widget) => void;
}) {
  if (widgets.length === 0) return null;
  return (
    <section aria-label={title}>
      <h3 className="px-2.5 pt-2 pb-1 text-xs font-medium text-muted-foreground">
        {title}
      </h3>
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
    </section>
  );
}
