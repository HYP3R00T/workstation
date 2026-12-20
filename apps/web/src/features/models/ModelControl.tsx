// The model and its effort, as one button at the message box's right: the provider's logo, the model's name and the
// effort in a word. It opens on the providers, each folding its models away; the one in use opens with the menu and
// shows a short list, with "More models" for the rest. Under a line, only what the model in use supports: its effort
// steps, which widen with their cost, and the provider's own controls it really has (Fast, Answer length). Connecting
// providers lives in Preferences.
import type { AnswerLength, ProviderState } from "@workstation/protocol";
import {
  Button,
  cn,
  Popover,
  PopoverContent,
  PopoverTrigger,
  Switch,
  ToggleGroup,
  ToggleGroupItem,
} from "@workstation/ui";
import {
  CheckIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  ChevronUpIcon,
} from "lucide-react";
import { useId, useState } from "react";
import { usePreferences } from "@/features/preferences/use-preferences.tsx";
import { type Choice, pickerChoices } from "./ModelPicker.tsx";
import { useModelNames, useProviderModels } from "./model-names.ts";
import { ModelLogo, ProviderLogo } from "./ProviderLogo.tsx";
import {
  chooseModel,
  chooseOptions,
  chooseThinking,
} from "./ThinkingPicker.tsx";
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
              "h-1.5 rounded-full transition-colors group-hover:opacity-80 group-focus-visible:ring-2 group-focus-visible:ring-ring",
              level === "off"
                ? index <= reached
                  ? "bg-foreground/40"
                  : "bg-foreground/15"
                : index > reached
                  ? "bg-foreground/15"
                  : index === reached
                    ? "bg-success"
                    : "bg-success/45",
            )}
          />
          <span
            className={cn(
              "whitespace-nowrap text-[11px]",
              level === value
                ? "font-medium text-success"
                : "text-muted-foreground",
            )}
          >
            {STEP_NAMES[level] ?? thinkingShort(level)}
          </span>
        </button>
      ))}
    </div>
  );
}

/** Each step's name under it, short enough to sit under the narrow ones. */
const STEP_NAMES: Record<string, string> = {
  off: "Off",
  minimal: "Min",
  low: "Low",
  medium: "Med",
  high: "High",
  xhigh: "XHigh",
  max: "Max",
};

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
  /** The one provider whose models are showing, as an accordion; the one in use opens with the menu. */
  const [expanded, setExpanded] = useState<string>();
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
  const choose = (provider: string, modelId: string) => {
    if (provider !== state.model.provider || modelId !== state.model.modelId)
      void chooseModel({ provider, modelId }, conversation);
  };

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) {
          setLevel(undefined);
          setExpanded(state.model.provider);
        }
      }}
    >
      <PopoverTrigger
        render={
          <Button
            variant="ghost"
            size="sm"
            aria-label={`${name}, ${thinkingLabel(state.thinkingLevel)}`}
            className="h-7 max-w-72 gap-1.5 rounded-full px-2.5 font-normal text-foreground hover:bg-foreground/10 aria-expanded:bg-foreground/10"
          />
        }
      >
        <ModelLogo
          provider={state.model.provider}
          providerName={current?.providerName ?? state.model.provider}
          modelId={state.model.modelId}
          className="size-3.5"
        />
        <span className="truncate font-medium">{name}</span>
        {thinks ? (
          <span className="shrink-0 text-success">
            {thinkingShort(state.thinkingLevel)}
          </span>
        ) : null}
        <ChevronDownIcon className="-mr-0.5 size-3.5 text-muted-foreground" />
      </PopoverTrigger>
      <PopoverContent
        side="top"
        align="end"
        sideOffset={8}
        className="w-72 gap-0 p-1"
      >
        <div className="flex max-h-[22rem] flex-col overflow-y-auto">
          {groups.map((group) => (
            <ProviderGroup
              key={group.id}
              id={group.id}
              name={group.provider}
              picked={group.choices}
              current={state.model}
              open={expanded === group.id}
              onToggle={() =>
                setExpanded(expanded === group.id ? undefined : group.id)
              }
              nameOf={nameOf}
              onChoose={choose}
            />
          ))}
        </div>
        <ProviderControls state={state} conversation={conversation} />
        {thinks ? (
          <div className="mt-1 flex flex-col gap-2 border-border/60 border-t px-2 pt-2.5 pb-2">
            <span className="text-sm">Effort</span>
            <ThinkingScale
              levels={levels}
              value={shown}
              onChoose={(next) => {
                setLevel(next);
                if (next !== state.thinkingLevel)
                  void chooseThinking(next, conversation);
              }}
            />
          </div>
        ) : null}
      </PopoverContent>
    </Popover>
  );
}

/** The provider's own controls, only those the model in use really has: Fast, and Answer length. */
function ProviderControls({
  state,
  conversation,
}: {
  state: ProviderState;
  conversation: number | undefined;
}) {
  const fastId = useId();
  const controls = state.controls;
  if (controls === undefined || (!controls.fast && !controls.answerLength))
    return null;
  return (
    <div className="mt-1 flex flex-col gap-2.5 border-border/60 border-t px-2 pt-2.5 pb-2">
      {controls.fast ? (
        <div className="flex items-center gap-2 text-sm">
          <label htmlFor={fastId} className="flex min-w-0 flex-1 flex-col">
            Fast
            <span className="text-xs text-muted-foreground">
              Priority processing, uses more of your plan
            </span>
          </label>
          <Switch
            id={fastId}
            size="sm"
            checked={state.fast === true}
            onCheckedChange={(fast) =>
              void chooseOptions({ fast: fast ? true : null }, conversation)
            }
          />
        </div>
      ) : null}
      {controls.answerLength ? (
        <div className="flex flex-col gap-1.5">
          <span className="text-sm">Answer length</span>
          <ToggleGroup
            variant="segmented"
            aria-label="Answer length"
            value={[state.answerLength ?? "medium"]}
            onValueChange={(values) => {
              const next = values[0];
              if (next !== undefined)
                void chooseOptions(
                  { answerLength: next as AnswerLength },
                  conversation,
                );
            }}
          >
            {[
              { value: "low", label: "Short" },
              { value: "medium", label: "Medium" },
              { value: "high", label: "Long" },
            ].map((option) => (
              <ToggleGroupItem key={option.value} value={option.value}>
                {option.label}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        </div>
      ) : null}
    </div>
  );
}

/** How many of a provider's models show before "More models". */
const SHORT_LIST = 4;

/**
 * One provider: its row opens and closes its models. Open, it shows the models you picked (the one in use always
 * among them), and "More models" adds the rest the provider offers.
 */
function ProviderGroup({
  id,
  name,
  picked,
  current,
  open,
  onToggle,
  nameOf,
  onChoose,
}: {
  id: string;
  name: string;
  picked: Choice[];
  current: { provider: string; modelId: string };
  open: boolean;
  onToggle: () => void;
  nameOf: (choice: {
    provider: string;
    modelId: string;
    name: string;
  }) => string;
  onChoose: (provider: string, modelId: string) => void;
}) {
  const [more, setMore] = useState(false);
  const all = useProviderModels(open && more ? id : undefined);
  const holds = current.provider === id;
  const inUse = picked.find((choice) => choice.modelId === current.modelId);
  const short = picked.slice(0, SHORT_LIST);
  if (inUse !== undefined && !short.includes(inUse))
    short[short.length - 1] = inUse;
  const rows: { modelId: string; name: string }[] = more
    ? [
        ...picked.map((choice) => ({
          modelId: choice.modelId,
          name: nameOf(choice),
        })),
        ...(all ?? [])
          .filter((model) => !picked.some((item) => item.modelId === model.id))
          // Newest names first: "GPT-6.1" before "GPT-4o".
          .sort((a, b) =>
            b.name.localeCompare(a.name, undefined, { numeric: true }),
          )
          .map((model) => ({
            modelId: model.id,
            name: nameOf({ provider: id, modelId: model.id, name: model.name }),
          })),
      ]
    : short.map((choice) => ({
        modelId: choice.modelId,
        name: nameOf(choice),
      }));
  const offersMore = picked.length > SHORT_LIST || id !== "workstation";
  return (
    <div className="flex flex-col">
      <button
        type="button"
        aria-expanded={open}
        onClick={onToggle}
        className="flex h-8 items-center gap-2 rounded-md px-2 text-left text-sm outline-none hover:bg-accent focus-visible:bg-accent"
      >
        <ProviderLogo provider={id} name={name} className="size-3.5" />
        <span className={cn("min-w-0 flex-1 truncate", holds && "font-medium")}>
          {name}
        </span>
        {holds && !open ? (
          <span className="max-w-28 truncate text-xs text-muted-foreground">
            {nameOf({ ...current, name: current.modelId })}
          </span>
        ) : null}
        <ChevronRightIcon
          className={cn(
            "size-3.5 text-muted-foreground transition-transform duration-200",
            open && "rotate-90",
          )}
        />
      </button>
      <div
        inert={!open}
        style={{ gridTemplateRows: open ? "1fr" : "0fr" }}
        className="grid transition-[grid-template-rows] duration-200 ease-out"
      >
        <div className="flex min-h-0 flex-col overflow-hidden pb-0.5">
          {rows.map((row) => {
            const chosen = holds && row.modelId === current.modelId;
            return (
              <button
                type="button"
                key={row.modelId}
                onClick={() => onChoose(id, row.modelId)}
                className={cn(
                  "flex h-7 shrink-0 items-center gap-2 rounded-md pr-2 pl-7.5 text-left text-sm outline-none hover:bg-accent focus-visible:bg-accent",
                  chosen
                    ? "bg-accent/60 font-medium"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                <ModelLogo
                  provider={id}
                  providerName={name}
                  modelId={row.modelId}
                  className="size-3.5"
                />
                <span className="min-w-0 flex-1 truncate">{row.name}</span>
                {chosen ? <CheckIcon className="size-3.5" /> : null}
              </button>
            );
          })}
          {offersMore ? (
            <button
              type="button"
              onClick={() => setMore(!more)}
              className="flex h-7 items-center gap-1 rounded-md pl-7.5 text-left text-xs text-muted-foreground outline-none hover:text-foreground focus-visible:bg-accent"
            >
              {more
                ? all === undefined
                  ? "Loading models…"
                  : "Fewer models"
                : "More models"}
              {more ? (
                <ChevronUpIcon className="size-3" />
              ) : (
                <ChevronDownIcon className="size-3" />
              )}
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
}
