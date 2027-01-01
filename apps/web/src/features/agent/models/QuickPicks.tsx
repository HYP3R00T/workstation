// "Select model" and "Set thinking level" from the palette or /model and /thinking: a searchable list, as the
// theme picker is. The model list is the model picker's: the owner's list in order, then the stub.
import type { ProviderState } from "@workstation/protocol";
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  Command as CommandRoot,
} from "@workstation/ui";
import type { Choice } from "@/commands/registry.ts";
import { usePreferences } from "@/state/settings/preferences.tsx";
import { pickerChoices } from "./ModelPicker.tsx";
import { chooseModel, chooseThinking } from "./ThinkingPicker.tsx";
import { thinkingLabel } from "./thinking.ts";

export type QuickPick = "model" | "thinking";

/** The rows of a model or thinking list, shared by the dialog and the chat box's `/model` and `/thinking`. */
export function quickPickItems(
  kind: QuickPick | undefined,
  state: ProviderState | undefined,
  enabled: string[],
  conversation?: number,
): Choice[] {
  const items: Choice[] = [];
  if (state !== undefined && kind === "model") {
    for (const choice of pickerChoices(state, enabled)) {
      items.push({
        id: `${choice.provider}/${choice.modelId}`,
        label: choice.label,
        current:
          choice.provider === state.model.provider &&
          choice.modelId === state.model.modelId,
        pick: () =>
          void chooseModel(
            { provider: choice.provider, modelId: choice.modelId },
            state,
            conversation,
          ),
      });
    }
  }
  if (state !== undefined && kind === "thinking") {
    for (const level of state.thinkingLevels) {
      items.push({
        id: level,
        label: thinkingLabel(level),
        current: level === state.thinkingLevel,
        pick: () => void chooseThinking(level, conversation),
      });
    }
  }
  return items;
}

export function QuickPicks({
  open,
  onClose,
  state,
  conversation,
}: {
  open: QuickPick | undefined;
  onClose: () => void;
  /** The model and levels to show: the conversation's own, or the defaults for a new one. */
  state: ProviderState | undefined;
  /** The conversation to change; none changes the defaults for new conversations. */
  conversation?: number | undefined;
}) {
  const preferences = usePreferences();
  const items = quickPickItems(
    open,
    state,
    (preferences.value("models.enabled") as string[]) ?? [],
    conversation,
  );
  return (
    <CommandDialog
      open={open !== undefined}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      title={open === "thinking" ? "Set thinking level" : "Select model"}
      description={
        open === "thinking"
          ? "How hard the model thinks before answering."
          : "The model that answers in this conversation."
      }
    >
      <CommandRoot>
        <CommandInput
          placeholder={
            open === "thinking" ? "Set thinking level…" : "Select a model…"
          }
        />
        <CommandList>
          <CommandEmpty>Nothing matches.</CommandEmpty>
          <CommandGroup>
            {items.map((item) => (
              <CommandItem
                key={item.id}
                value={item.id}
                keywords={[item.label]}
                checked={item.current}
                onSelect={() => {
                  onClose();
                  item.pick();
                }}
              >
                {item.label}
              </CommandItem>
            ))}
          </CommandGroup>
        </CommandList>
      </CommandRoot>
    </CommandDialog>
  );
}
