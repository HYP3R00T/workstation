// What is selected in a studio, as a small label: above the message box before it goes with a message, and over the
// message once it has.
import {
  ARTIFACT_STUDIO,
  PAGE_STUDIO,
  type StudioSelection,
  WIDGET_STUDIO,
} from "@workstation/protocol";
import { Hint } from "@workstation/ui";
import { MousePointerClickIcon } from "lucide-react";
import { useStudios } from "./runtime.ts";

export function SelectionChip({ selection }: { selection: StudioSelection }) {
  const { studio, label, detail } = selection;
  const { loaded } = useStudios();
  const name =
    studio === PAGE_STUDIO ||
    studio === WIDGET_STUDIO ||
    studio === ARTIFACT_STUDIO
      ? selection.screen
      : (loaded[studio]?.info.name ?? studio);
  return (
    <Hint
      label={detail === undefined ? name : `${name}\n${detail.slice(0, 600)}`}
      render={
        <span className="inline-flex h-7 max-w-64 items-center gap-1.5 rounded-lg bg-muted px-2 text-xs [&_svg]:size-3.5 [&_svg]:shrink-0" />
      }
    >
      <MousePointerClickIcon className="text-muted-foreground" />
      <span className="truncate">{label}</span>
    </Hint>
  );
}
