// The model and thinking level, as one button at the message box's right, as in ChatGPT: the model's name and, small
// and faded, its thinking level. It opens on a row like the machine switcher, with the model's name and level, which
// drops a menu of the models grouped by provider, over a thick slider whose steps are the levels the model in use
// supports and whose fill takes the level's colour. Connecting providers lives in Preferences.
import { Slider as SliderPrimitive } from "@base-ui/react/slider";
import type { ProviderState } from "@workstation/protocol";
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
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

/** The track's inner padding and the thumb's size, in pixels: the fill hugs the thumb with the same padding all round. */
const PAD = 3;
const THUMB = 16;

/**
 * A thick track whose fill, in the level's colour, runs to just past a round white thumb, with a faint mark at each
 * step still ahead. Base UI's edge alignment keeps the thumb inside the track, so the marks and the fill use the same
 * arithmetic as the thumb's centre.
 */
function LevelSlider({
  levels,
  value,
  onChange,
  onCommit,
}: {
  levels: readonly string[];
  value: string;
  onChange: (level: string) => void;
  onCommit: (level: string) => void;
}) {
  const index = Math.max(0, levels.indexOf(value));
  const last = Math.max(1, levels.length - 1);
  const centre = (step: number) =>
    `calc(${PAD + THUMB / 2}px + (100% - ${2 * PAD + THUMB}px) * ${step / last})`;
  const at = (raw: number | readonly number[]) =>
    levels[Array.isArray(raw) ? (raw[0] ?? 0) : (raw as number)];
  return (
    <SliderPrimitive.Root
      aria-label="Thinking"
      min={0}
      max={last}
      step={1}
      value={index}
      thumbAlignment="edge"
      onValueChange={(raw) => {
        const next = at(raw);
        if (next !== undefined) onChange(next);
      }}
      onValueCommitted={(raw) => {
        const next = at(raw);
        if (next !== undefined) onCommit(next);
      }}
      className="relative w-full touch-none rounded-full bg-muted select-none"
      style={{ padding: PAD }}
    >
      {value === "off" ? null : (
        <span
          aria-hidden
          className="absolute inset-y-0 left-0 rounded-full"
          style={{
            width: `calc(${centre(index)} + ${THUMB / 2 + PAD}px)`,
            backgroundColor: levelColor(levels, value),
          }}
        />
      )}
      {levels.map((item, step) =>
        step > index ? (
          <span
            key={item}
            aria-hidden
            className="absolute top-1/2 size-1 -translate-1/2 rounded-full bg-foreground/25"
            style={{ left: centre(step) }}
          />
        ) : null,
      )}
      <SliderPrimitive.Control
        className="relative w-full"
        style={{ height: THUMB }}
      >
        <SliderPrimitive.Track className="size-full">
          <SliderPrimitive.Thumb
            className="rounded-full bg-white shadow-[0_1px_3px_rgb(0_0_0/0.25)] outline-none focus-visible:ring-3 focus-visible:ring-ring/60"
            style={{ width: THUMB, height: THUMB }}
          />
        </SliderPrimitive.Track>
      </SliderPrimitive.Control>
    </SliderPrimitive.Root>
  );
}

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
          <span className="shrink-0 text-xs text-muted-foreground">
            {thinkingShort(state.thinkingLevel)}
          </span>
        ) : null}
        <ChevronsUpDownIcon className="-mr-1 size-3.5 text-muted-foreground" />
      </PopoverTrigger>
      <PopoverContent
        side="top"
        align="end"
        sideOffset={12}
        className="w-80 gap-3 p-3"
      >
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button
                variant="ghost"
                aria-label="Model"
                className="h-12 w-full justify-start gap-2 rounded-lg px-2 font-normal aria-expanded:bg-accent"
              />
            }
          >
            <span className="grid min-w-0 flex-1 text-left leading-tight">
              <span className="truncate text-sm font-medium">{name}</span>
              <span
                className="truncate text-xs text-muted-foreground"
                style={
                  thinks ? { color: levelColor(levels, shown) } : undefined
                }
              >
                {thinks ? thinkingShort(shown) : "No thinking"}
              </span>
            </span>
            <ChevronsUpDownIcon className="ml-auto text-muted-foreground" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="min-w-60">
            {groups.map((group, at) => (
              <DropdownMenuGroup key={group.provider}>
                {at > 0 ? <DropdownMenuSeparator /> : null}
                {headings &&
                !group.choices.every(
                  (choice) => choice.name === group.provider,
                ) ? (
                  <DropdownMenuLabel className="flex items-center gap-2">
                    <ProviderLogo
                      provider={group.id}
                      name={group.provider}
                      className="size-3.5"
                    />
                    {group.provider}
                  </DropdownMenuLabel>
                ) : null}
                {group.choices.map((choice) => (
                  <DropdownMenuItem
                    key={`${choice.provider}/${choice.modelId}`}
                    onClick={() => {
                      if (choice !== current)
                        void chooseModel(
                          {
                            provider: choice.provider,
                            modelId: choice.modelId,
                          },
                          conversation,
                        );
                    }}
                  >
                    {nameOf(choice)}
                    {choice === current ? (
                      <CheckIcon className="ml-auto" />
                    ) : null}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuGroup>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
        {thinks ? (
          <LevelSlider
            levels={levels}
            value={shown}
            onChange={setLevel}
            onCommit={(next) => {
              if (next !== state.thinkingLevel)
                void chooseThinking(next, conversation);
            }}
          />
        ) : null}
      </PopoverContent>
    </Popover>
  );
}
