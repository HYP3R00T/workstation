// The model and its effort, as one button at the message box's right: the provider's logo, the model's name and the
// effort in a word. It opens on the providers, each folding its models away; the one in use opens with the menu and
// shows a short list, with "More models" for the rest. Under a line, the accounts where that provider has several, and
// only what the model in use supports: its effort steps, which widen with their cost, and the provider's own controls it
// really has (Fast, Answer length). Connecting providers lives in Preferences.
import { baseProvider, type ProviderState } from "@workstation/protocol";
import {
  Button,
  ChosenDot,
  cn,
  Popover,
  PopoverContent,
  PopoverTrigger,
  Segmented,
  Switch,
} from "@workstation/ui";
import { ChevronDownIcon, ChevronRightIcon, ChevronUpIcon } from "lucide-react";
import { useId, useState } from "react";
import { usePreferences } from "@/state/settings/preferences.tsx";
import { useProgramOf } from "@/state/settings/programs.ts";
import { AccountRow } from "./AccountRow.tsx";
import { useAccounts } from "./accounts.ts";
import { type Choice, grouped, pickerChoices } from "./ModelPicker.tsx";
import { useModelNames, useProviderModels } from "./model-names.ts";
import { ModelLogo, ProviderLogo } from "./ProviderLogo.tsx";
import {
  chooseModel,
  chooseOptions,
  chooseThinking,
  type Setting,
} from "./ThinkingPicker.tsx";
import { thinkingLabel, thinkingShort } from "./thinking.ts";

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
  state: Setting | undefined;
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
  const accounts = useAccounts(state, conversation, open);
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
  const account = accounts.find(({ chosen }) => chosen)?.name;
  const shown = level ?? state.thinkingLevel;
  const groups = grouped(choices, state.providers);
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
          setExpanded(baseProvider(state.model.provider));
        }
      }}
    >
      <PopoverTrigger
        render={
          <Button
            variant="ghost"
            size="sm"
            aria-label={[name, thinkingLabel(state.thinkingLevel), account]
              .filter(Boolean)
              .join(", ")}
            className="h-7 max-w-80 gap-1.5 rounded-full px-2.5 font-normal text-foreground hover:bg-foreground/10 aria-expanded:bg-foreground/10"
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
        {account === undefined ? null : (
          <span className="max-w-28 shrink-0 truncate text-muted-foreground">
            {account}
          </span>
        )}
        <ChevronDownIcon className="-mr-0.5 size-3.5 text-muted-foreground" />
      </PopoverTrigger>
      <PopoverContent
        side="top"
        align="end"
        sideOffset={8}
        className="w-max max-w-(--available-width) min-w-72 gap-0 p-1"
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
        {accounts.length === 0 ? null : (
          <AccountRow accounts={accounts} modelId={state.model.modelId} />
        )}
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
          <Segmented
            label="Answer length"
            value={state.answerLength ?? "medium"}
            options={[
              { value: "low", label: "Short" },
              { value: "medium", label: "Medium" },
              { value: "high", label: "Long" },
            ]}
            onChange={(answerLength) =>
              void chooseOptions({ answerLength }, conversation)
            }
          />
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
  const holds = baseProvider(current.provider) === id;
  // The account in use goes on with another model; without one it is the account that model was picked for.
  const other = holds ? current.provider : (picked[0]?.provider ?? id);
  const all = useProviderModels(open && more ? other : undefined);
  const inUse = picked.find((choice) => choice.modelId === current.modelId);
  const short = picked.slice(0, SHORT_LIST);
  if (inUse !== undefined && !short.includes(inUse))
    short[short.length - 1] = inUse;
  const rows: { provider: string; modelId: string; name: string }[] = more
    ? [
        ...picked.map((choice) => ({
          provider: holds ? other : choice.provider,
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
            provider: other,
            modelId: model.id,
            name: nameOf({
              provider: other,
              modelId: model.id,
              name: model.name,
            }),
          })),
      ]
    : short.map((choice) => ({
        provider: holds ? other : choice.provider,
        modelId: choice.modelId,
        name: nameOf(choice),
      }));
  // A program's own are all in the list.
  const whole = useProgramOf({ provider: id }) !== undefined;
  const offersMore =
    picked.length > SHORT_LIST || (id !== "workstation" && !whole);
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
                onClick={() => onChoose(row.provider, row.modelId)}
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
                {chosen ? <ChosenDot label="Chosen" /> : null}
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
