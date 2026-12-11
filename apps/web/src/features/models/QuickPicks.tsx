// "Select model" and "Set thinking level" from the palette or /model and /thinking: a searchable list, as the
// theme picker is. The model list is the model picker's: the owner's list in order, then the stub.
import type { ProviderState } from "@workstation/protocol";
import { CheckIcon } from "lucide-react";
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command.tsx";
import { usePreferences } from "@/features/preferences/use-preferences.tsx";
import { pickerChoices } from "./ModelPicker.tsx";
import { chooseModel, chooseThinking } from "./ThinkingPicker.tsx";
import { thinkingLabel } from "./thinking.ts";

export type QuickPick = "model" | "thinking";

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
  const items: {
    id: string;
    label: string;
    current: boolean;
    pick: () => void;
  }[] = [];
  if (state !== undefined && open === "model") {
    for (const choice of pickerChoices(
      state,
      (preferences.value("models.enabled") as string[]) ?? [],
    )) {
      items.push({
        id: `${choice.provider}/${choice.modelId}`,
        label: choice.label,
        current:
          choice.provider === state.model.provider &&
          choice.modelId === state.model.modelId,
        pick: () =>
          void chooseModel(
            { provider: choice.provider, modelId: choice.modelId },
            conversation,
          ),
      });
    }
  }
  if (state !== undefined && open === "thinking") {
    for (const level of state.thinkingLevels) {
      items.push({
        id: level,
        label: thinkingLabel(level),
        current: level === state.thinkingLevel,
        pick: () => void chooseThinking(level, conversation),
      });
    }
  }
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
              onSelect={() => {
                onClose();
                item.pick();
              }}
            >
              {item.label}
              {item.current ? <CheckIcon className="ml-auto" /> : null}
            </CommandItem>
          ))}
        </CommandGroup>
      </CommandList>
    </CommandDialog>
  );
}
