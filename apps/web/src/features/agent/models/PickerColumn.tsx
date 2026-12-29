// The models in the picker, in their order.

import type { ProviderState } from "@workstation/protocol";
import { Hint, IconButton, ReorderGrip, useReorder } from "@workstation/ui";
import { XIcon } from "lucide-react";
import { splitRef, usePickerList } from "./model-lists.ts";

/** The models the picker offers, in order, across providers: drag a grip, or press its arrow keys, to move one. */
export function PickerColumn({
  state,
  className,
}: {
  state: ProviderState;
  className: string;
}) {
  const [list, setList] = usePickerList();
  const byId = new Map(state.providers.map((p) => [p.id, p]));
  const reorder = useReorder(list.length, (from, to) => {
    const next = [...list];
    const [item] = next.splice(from, 1);
    next.splice(to, 0, item as string);
    setList(next);
  });
  return (
    <aside
      aria-label="Your model picker"
      className={`flex min-h-0 min-w-0 flex-col gap-1 rounded-xl bg-muted/50 p-4 ${className}`}
    >
      <h3 className="text-base font-semibold">Your model picker</h3>
      {list.length === 0 ? (
        <p className="pb-2 text-muted-foreground">
          Add models from a provider.
        </p>
      ) : null}
      <ol
        ref={(node) => {
          reorder.listRef.current = node;
        }}
        aria-label="Model picker order"
        className="relative -mx-2 flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto px-2"
      >
        {reorder.order().map((index) => {
          const ref = list[index] as string;
          const { provider: providerId, modelId } = splitRef(ref);
          const provider = byId.get(providerId);
          const usable = provider?.connected !== undefined;
          const current =
            state.model.provider === providerId &&
            state.model.modelId === modelId;
          return (
            <li
              key={ref}
              data-reorder-row={index}
              className={`group flex items-center gap-2 rounded-lg py-1.5 pr-1 pl-1 ${
                reorder.dragging === index
                  ? "bg-background shadow-sm"
                  : "hover:bg-background/70"
              }`}
            >
              <ReorderGrip
                reorder={reorder}
                index={index}
                name={modelId}
                className="text-muted-foreground/50 group-hover:text-muted-foreground"
              />
              <Hint
                label={ref}
                whenCut
                render={<span className="min-w-0 flex-1 leading-snug" />}
              >
                <span className="block truncate">{modelId}</span>
                <span className="block truncate text-xs text-muted-foreground">
                  {provider?.name ?? providerId}
                  {usable ? "" : ", not connected yet"}
                </span>
              </Hint>
              {current ? (
                <span className="shrink-0 text-xs text-muted-foreground">
                  In use
                </span>
              ) : null}
              <IconButton
                danger
                label={`Remove ${modelId} from your model picker`}
                className="text-muted-foreground opacity-0 group-hover:opacity-100 focus-visible:opacity-100 max-[900px]:opacity-100"
                onClick={() => setList(list.filter((item) => item !== ref))}
              >
                <XIcon />
              </IconButton>
            </li>
          );
        })}
      </ol>
    </aside>
  );
}
