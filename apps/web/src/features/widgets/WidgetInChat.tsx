// A widget an agent showed in the chat: the same one as on Home, live as it is now, as high as it is by itself.
import { OWN_WIDGET, type Text } from "@workstation/protocol";
import { useWidgetState } from "./surfaces.ts";
import { WidgetFrame } from "./WidgetFrame.tsx";
import { useWidgetHostSoon, useWidgets } from "./widgets.ts";

/** The widget a call of the widgets tool shows, or undefined for another action. */
export function shownWidget(args: Text): string | undefined {
  try {
    const { action, widget } = JSON.parse(args.text);
    return action === "show" && typeof widget === "string" ? widget : undefined;
  } catch {
    return undefined;
  }
}

/** A row and the gap after it, in pixels, as in the grid. */
const ROW = 84;

export function WidgetInChat({ id }: { id: string }) {
  const ready = useWidgetState() !== undefined;
  const host = useWidgetHostSoon();
  const widgets = useWidgets();
  const widget = widgets.get(id) ?? widgets.get(`${OWN_WIDGET}${id}`);
  if (!ready || host === undefined) return null;
  if (widget === undefined)
    return (
      <p className="text-xs text-muted-foreground">
        The widget {id} is not here now.
      </p>
    );
  return (
    <div
      className="max-w-full overflow-hidden rounded-xl bg-muted/50"
      style={{ height: widget.info.size[1] * ROW - 12 }}
    >
      <WidgetFrame widget={widget} />
    </div>
  );
}
