// "Select model" and "Set thinking level" from the palette or /model and /thinking: a searchable list, as the
// theme picker is. The model list is the model picker's: favorites, then the models turned on, then the stub.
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
import { call } from "@/lib/api.ts";
import { pickerChoices } from "./ModelPicker.tsx";
import { chooseThinking } from "./ThinkingPicker.tsx";
import { thinkingLabel } from "./thinking.ts";

export type QuickPick = "model" | "thinking";

export function QuickPicks({
  open,
  onClose,
  state,
  onManage,
}: {
  open: QuickPick | undefined;
  onClose: () => void;
  state: ProviderState | undefined;
  onManage: () => void;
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
      (preferences.value("models.favorites") as string[]) ?? [],
    )) {
      items.push({
        id: `${choice.provider}/${choice.modelId}`,
        label: `${choice.favorite ? "★ " : ""}${choice.label}`,
        current:
          choice.provider === state.model.provider &&
          choice.modelId === state.model.modelId,
        pick: () =>
          void call("PUT", "/api/model", {
            provider: choice.provider,
            modelId: choice.modelId,
          }),
      });
    }
    items.push({
      id: "manage",
      label: "Connect providers and choose models…",
      current: false,
      pick: onManage,
    });
  }
  if (state !== undefined && open === "thinking") {
    for (const level of state.thinkingLevels) {
      items.push({
        id: level,
        label: thinkingLabel(level),
        current: level === state.thinkingLevel,
        pick: () => void chooseThinking(level),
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
