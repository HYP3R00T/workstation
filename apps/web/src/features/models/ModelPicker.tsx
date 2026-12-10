// The header's model picker. It offers only the models the owner turned on or starred (favorites first), plus the
// built-in stub, as Console does: connecting a provider adds none of its models here.
import type { ProviderState } from "@workstation/protocol";
import { BotIcon, ChevronsUpDownIcon } from "lucide-react";
import { Button } from "@/components/ui/button.tsx";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu.tsx";
import { usePreferences } from "@/features/preferences/use-preferences.tsx";
import { call } from "@/lib/api.ts";
import { modelLabel } from "./ModelsPanel.tsx";

type Choice = {
  provider: string;
  modelId: string;
  label: string;
  favorite: boolean;
};

/** The picker's models: favorites, then enabled ones, from connected providers; the built-in ones always. */
export function pickerChoices(
  state: ProviderState,
  enabled: readonly string[],
  favorites: readonly string[],
): Choice[] {
  const byId = new Map(
    state.providers.map((provider) => [provider.id, provider]),
  );
  const refs = [...new Set([...favorites, ...enabled])];
  const choices: Choice[] = [];
  for (const ref of refs) {
    const slash = ref.indexOf("/");
    const provider = byId.get(ref.slice(0, slash));
    if (slash < 0 || provider === undefined) continue;
    if (provider.builtin || provider.connected === undefined) continue;
    choices.push({
      provider: provider.id,
      modelId: ref.slice(slash + 1),
      label: `${provider.name} · ${ref.slice(slash + 1)}`,
      favorite: favorites.includes(ref),
    });
  }
  choices.sort((a, b) => Number(b.favorite) - Number(a.favorite));
  // The model in use stays listed even when it is not turned on, so the picker always shows what answers.
  const inUse = `${state.model.provider}/${state.model.modelId}`;
  const listed = (ref: string) =>
    choices.some((choice) => `${choice.provider}/${choice.modelId}` === ref);
  if (
    !listed(inUse) &&
    inUse !== `${state.defaultModel.provider}/${state.defaultModel.modelId}`
  ) {
    const provider = byId.get(state.model.provider);
    choices.push({
      ...state.model,
      label: `${provider?.name ?? state.model.provider} · ${state.model.modelId}`,
      favorite: false,
    });
  }
  const builtin = byId.get(state.defaultModel.provider);
  choices.push({
    ...state.defaultModel,
    label: builtin?.name ?? state.defaultModel.provider,
    favorite: false,
  });
  return choices;
}

export function ModelPicker({
  state,
  onManage,
  compact = false,
}: {
  state: ProviderState | undefined;
  onManage: () => void;
  /** Small and borderless, for the status bar. */
  compact?: boolean;
}) {
  const triggerProps = compact
    ? ({
        variant: "ghost",
        size: "xs",
        className:
          "max-w-60 truncate font-normal text-muted-foreground hover:text-foreground",
      } as const)
    : ({
        variant: "outline",
        size: "sm",
        className: "max-w-56 truncate",
      } as const);
  const preferences = usePreferences();
  if (state === undefined) {
    return (
      <Button {...triggerProps} disabled>
        Model
      </Button>
    );
  }
  const choices = pickerChoices(
    state,
    (preferences.value("models.enabled") as string[]) ?? [],
    (preferences.value("models.favorites") as string[]) ?? [],
  );
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={<Button {...triggerProps} title="The model that answers" />}
      >
        {compact ? <BotIcon /> : null}
        {modelLabel(state)}
        {compact ? <ChevronsUpDownIcon className="opacity-60" /> : null}
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        side={compact ? "top" : "bottom"}
        className="min-w-64"
      >
        <DropdownMenuGroup>
          <DropdownMenuLabel>Answer with</DropdownMenuLabel>
          {choices.map((choice) => {
            const current =
              choice.provider === state.model.provider &&
              choice.modelId === state.model.modelId;
            return (
              <DropdownMenuItem
                key={`${choice.provider}/${choice.modelId}`}
                disabled={current}
                onClick={() =>
                  void call("PUT", "/api/model", {
                    provider: choice.provider,
                    modelId: choice.modelId,
                  })
                }
              >
                {choice.favorite ? "★ " : ""}
                {choice.label}
                {current ? (
                  <span className="ml-auto text-xs text-muted-foreground">
                    in use
                  </span>
                ) : null}
              </DropdownMenuItem>
            );
          })}
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem onClick={onManage}>
          Connect providers and choose models…
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
