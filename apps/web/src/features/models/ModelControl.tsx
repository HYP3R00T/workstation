// The model and thinking level, as one button at the message box's right: the model's name and its thinking steps.
// It opens on the models in your picker, grouped by provider, over the thinking levels the model in use supports as
// steps that widen with their cost. Connecting providers lives in Preferences.
import type { ProviderState } from "@workstation/protocol";
import {
  Button,
  cn,
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@workstation/ui";
import { CheckIcon, ChevronsUpDownIcon } from "lucide-react";
import { useState } from "react";
import { usePreferences } from "@/features/preferences/use-preferences.tsx";
import { type Choice, pickerChoices } from "./ModelPicker.tsx";
import { useModelNames } from "./model-names.ts";
import { ProviderLogo } from "./ProviderLogo.tsx";
import { ThinkingBars } from "./ThinkingBars.tsx";
import { chooseModel, chooseThinking } from "./ThinkingPicker.tsx";
import { thinkingLabel, thinkingShort } from "./thinking.ts";

/** Choices grouped under their provider, in the owner's order. */
function grouped(
  choices: Choice[],
): { id: string; provider: string; choices: Choice[] }[] {
  const groups: { id: string; provider: string; choices: Choice[] }[] = [];
  for (const choice of choices) {
    const group = groups.find((item) => item.provider === choice.providerName);
    if (group === undefined)
      groups.push({
        id: choice.provider,
        provider: choice.providerName,
        choices: [choice],
      });
    else group.choices.push(choice);
  }
  return groups;
}

/**
 * A thinking level's colour, from a spectrum spread over the model's own steps: the least is blue, the most red, and
 * the steps between pass through teal, green, yellow and orange. No thinking is the muted grey. Bright enough to read
 * on light and dark themes alike.
 */
export function levelColor(levels: readonly string[], level: string): string {
  const steps = levels.filter((item) => item !== "off");
  const at = steps.indexOf(level);
  if (at < 0) return "var(--muted-foreground)";
  const share = steps.length <= 1 ? 1 : at / (steps.length - 1);
  const hue = 250 - share * (250 - 25);
  // Yellow only reads as yellow when it is light, so the spectrum brightens around it.
  const light = 0.7 + 0.13 * Math.exp(-(((hue - 100) / 35) ** 2));
  return `oklch(${light.toFixed(3)} 0.19 ${hue.toFixed(1)})`;
}

/** Each level as a step you click, widening with its cost, with its name under it. */
function ThinkingScale({
  levels,
  value,
  onChoose,
}: {
  levels: readonly string[];
  value: string;
  onChoose: (level: string) => void;
}) {
  const reached = levels.indexOf(value);
  return (
    <div
      role="radiogroup"
      aria-label="Thinking"
      className="flex items-end gap-1"
    >
      {levels.map((level, index) => (
        <button
          key={level}
          type="button"
          aria-pressed={level === value}
          aria-label={thinkingLabel(level)}
          onClick={() => onChoose(level)}
          style={{ flexGrow: GROW[level] ?? 1 }}
          className="group flex min-w-0 basis-0 flex-col gap-1.5 text-left outline-none"
        >
          <span
            className={cn(
              "h-2 rounded-full transition-colors group-hover:opacity-80 group-focus-visible:ring-2 group-focus-visible:ring-ring",
              level === "off"
                ? index <= reached
                  ? "bg-foreground/40"
                  : "bg-foreground/15"
                : index > reached
                  ? "bg-foreground/15"
                  : COSTLY.has(level)
                    ? "bg-warning"
                    : "bg-success",
            )}
          />
          <span
            className={cn(
              "whitespace-nowrap text-[11px]",
              level === value
                ? "font-medium text-foreground"
                : "text-muted-foreground",
            )}
          >
            {thinkingShort(level)}
          </span>
        </button>
      ))}
    </div>
  );
}

/** How wide each step is, roughly its cost. */
const GROW: Record<string, number> = {
  off: 0.6,
  minimal: 0.7,
  low: 0.8,
  medium: 1.1,
  high: 1.6,
  xhigh: 2,
  max: 2.4,
};
const COSTLY = new Set(["high", "xhigh", "max"]);

export function ModelControl({
  state,
  conversation,
}: {
  /** The model and levels to show: the conversation's own, or the defaults for a new one. */
  state: ProviderState | undefined;
  /** The conversation to change; none changes the defaults for new conversations. */
  conversation?: number | undefined;
}) {
  const preferences = usePreferences();
  const [open, setOpen] = useState(false);
  const [level, setLevel] = useState<string>();
  const choices =
    state === undefined
      ? []
      : pickerChoices(
          state,
          (preferences.value("models.enabled") as string[]) ?? [],
        );
  const names = useModelNames([
    ...new Map(
      choices
        .filter((choice) => choice.name !== choice.providerName)
        .map((choice) => [choice.provider, choice.providerName] as const),
    ),
  ]);
  if (state === undefined)
    return (
      <Button variant="ghost" size="sm" disabled className="rounded-full">
        Model
      </Button>
    );
  const nameOf = (choice: {
    provider: string;
    modelId: string;
    name: string;
  }) => names[`${choice.provider}/${choice.modelId}`] ?? choice.name;
  const current = choices.find(
    (choice) =>
      choice.provider === state.model.provider &&
      choice.modelId === state.model.modelId,
  );
  const name = current === undefined ? state.model.modelId : nameOf(current);
  const levels = state.thinkingLevels;
  const thinks = levels.some((item) => item !== "off");
  const shown = level ?? state.thinkingLevel;
  const groups = grouped(choices);
  const headings = groups.length > 1;

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) setLevel(undefined);
      }}
    >
      <PopoverTrigger
        render={
          <Button
            variant="ghost"
            size="sm"
            aria-label={`${name}, ${thinkingLabel(state.thinkingLevel)}`}
            className="h-7 max-w-72 gap-1.5 rounded-full bg-foreground/[0.06] px-3 font-normal text-foreground hover:bg-foreground/10 aria-expanded:bg-foreground/10"
          />
        }
      >
        <ProviderLogo
          provider={state.model.provider}
          name={current?.providerName ?? state.model.provider}
          className="-ml-1 size-3.5"
        />
        <span className="truncate">{name}</span>
        {thinks ? (
          <ThinkingBars
            level={state.thinkingLevel}
            levels={levels}
            className="shrink-0"
          />
        ) : null}
        <ChevronsUpDownIcon className="-mr-1 size-3.5 text-muted-foreground" />
      </PopoverTrigger>
      <PopoverContent
        side="top"
        align="end"
        sideOffset={12}
        className="w-80 gap-0 p-1.5"
      >
        <div className="flex max-h-72 flex-col overflow-y-auto">
          {groups.map((group) => (
            <div key={group.provider} className="flex flex-col">
              {headings ? (
                <div className="flex items-center gap-2 px-2 pt-2 pb-1 text-xs text-muted-foreground">
                  <ProviderLogo
                    provider={group.id}
                    name={group.provider}
                    className="size-3"
                  />
                  {group.provider}
                </div>
              ) : null}
              {group.choices.map((choice) => (
                <button
                  type="button"
                  key={`${choice.provider}/${choice.modelId}`}
                  className={cn(
                    "flex h-8 items-center gap-2 rounded-md px-2 text-left text-sm outline-none hover:bg-accent focus-visible:bg-accent",
                    choice === current && "bg-accent/60",
                  )}
                  onClick={() => {
                    if (choice !== current)
                      void chooseModel(
                        { provider: choice.provider, modelId: choice.modelId },
                        conversation,
                      );
                  }}
                >
                  <ProviderLogo
                    provider={choice.provider}
                    name={choice.providerName}
                    className="size-3.5"
                  />
                  <span className="min-w-0 flex-1 truncate">
                    {nameOf(choice)}
                  </span>
                  {choice === current ? (
                    <CheckIcon className="size-3.5 text-muted-foreground" />
                  ) : null}
                </button>
              ))}
            </div>
          ))}
        </div>
        {thinks ? (
          <div className="mt-1.5 flex flex-col gap-2 border-border/60 border-t px-2 pt-3 pb-2">
            <span className="text-sm font-medium">Thinking</span>
            <ThinkingScale
              levels={levels}
              value={shown}
              onChoose={(next) => {
                setLevel(next);
                if (next !== state.thinkingLevel)
                  void chooseThinking(next, conversation);
              }}
            />
            <span className="text-xs text-muted-foreground">
              Each step costs more: medium about 1×, high about 2.5×, the most
              about 6×.
            </span>
          </div>
        ) : null}
      </PopoverContent>
    </Popover>
  );
}
