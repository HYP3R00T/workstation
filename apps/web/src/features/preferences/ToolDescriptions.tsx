// What a tool tells the model it does, editable: the owner can replace a tool's own description for every
// conversation; Reset goes back to the tool's own. A change reaches the next request. Shown on the Tools page.
import type { ToolInfo } from "@workstation/protocol";
import { ChevronRightIcon, RotateCcwIcon, Undo2Icon } from "lucide-react";
import { useEffect, useState } from "react";
import { ControlButton } from "@/components/ControlButton.tsx";
import { Button } from "@/components/ui/button.tsx";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";

export function ToolDescription({
  tool,
  own,
  onSave,
  inline = false,
}: {
  tool: ToolInfo;
  own: string | undefined;
  onSave: (text: string | null) => Promise<void>;
  /** Only the editor, for a page that shows the tool's name itself (the Tools page). */
  inline?: boolean;
}) {
  const original = tool.modelDescription ?? tool.description;
  const current = own ?? original;
  const [draft, setDraft] = useState(current);
  useEffect(() => setDraft(current), [current]);
  const changed = draft !== current;
  const form = (
    <form
      className={
        inline
          ? "flex flex-col gap-1.5"
          : "flex flex-col gap-1.5 pr-1.5 pb-2 pl-7"
      }
      onSubmit={(event) => {
        event.preventDefault();
        if (changed && draft.trim() !== "")
          void onSave(draft === original ? null : draft);
      }}
    >
      <Textarea
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
        className="max-h-96 min-h-20 font-mono text-xs leading-relaxed md:text-xs"
        aria-label={`${tool.name} description`}
      />
      <div className="flex justify-end gap-1">
        {own === undefined ? null : (
          <ControlButton
            label="Reset to default"
            type="button"
            onClick={() => void onSave(null)}
          >
            <RotateCcwIcon />
          </ControlButton>
        )}
        {changed ? (
          <>
            <ControlButton
              label="Revert changes"
              type="button"
              onClick={() => setDraft(current)}
            >
              <Undo2Icon />
            </ControlButton>
            <Button type="submit" size="xs" disabled={draft.trim() === ""}>
              Save
            </Button>
          </>
        ) : null}
      </div>
    </form>
  );
  if (inline) return form;
  return (
    <Collapsible className="rounded-md hover:bg-muted/40 has-data-[panel-open]:bg-muted/40">
      <CollapsibleTrigger className="group/trigger flex w-full min-w-0 items-center gap-1.5 px-1.5 py-1.5 text-left">
        <ChevronRightIcon className="size-3.5 shrink-0 text-muted-foreground transition-transform group-data-[panel-open]/trigger:rotate-90" />
        <span className="font-mono text-xs font-medium">{tool.name}</span>
        {own === undefined ? null : (
          <span className="text-xs text-primary">Edited</span>
        )}
        <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground group-data-[panel-open]/trigger:invisible">
          {current.split("\n")[0]}
        </span>
      </CollapsibleTrigger>
      <CollapsibleContent>{form}</CollapsibleContent>
    </Collapsible>
  );
}
