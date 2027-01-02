// The filters in one row: period, project, model, account, who asked, failed, and words. Each menu says what its choices spent.
import type {
  WorkAsker,
  WorkChoice,
  WorkPage,
  WorkPeriod,
} from "@workstation/protocol";
import {
  Button,
  cn,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
  FilterBox,
  Segmented,
} from "@workstation/ui";
import { ChevronDownIcon } from "lucide-react";
import { type Filters as Chosen, choose, PERIOD_NAMES } from "./filters.ts";
import { fullName, type Thing, type ThingOf } from "./things.tsx";
import { tokensText } from "./words.ts";

const PERIODS = (Object.entries(PERIOD_NAMES) as [WorkPeriod, string][]).map(
  ([value, label]) => ({ value, label }),
);

/** A filter that is on is told by its tint. */
const ON = "bg-primary/10 text-foreground hover:bg-primary/15";

export function Filters({
  chosen,
  choices,
  thingOf,
}: {
  chosen: Chosen;
  choices: WorkPage["choices"] | undefined;
  thingOf: ThingOf;
}) {
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <Segmented
        label="Period"
        value={chosen.period}
        options={PERIODS}
        onChange={(period) => choose({ period })}
      />
      <Menu
        all="All projects"
        value={chosen.project}
        choices={choices?.project}
        thingOf={(choice) => thingOf("project", choice)}
        onChange={(project) => choose({ project })}
      />
      <Menu
        all="All models"
        value={chosen.model}
        choices={choices?.model}
        thingOf={(choice) => thingOf("model", choice)}
        onChange={(model) => choose({ model })}
      />
      <Menu
        all="All accounts"
        value={chosen.account}
        choices={choices?.account}
        thingOf={(choice) => thingOf("account", choice)}
        onChange={(account) => choose({ account })}
      />
      <Menu
        all="Started by anyone"
        value={chosen.by}
        choices={choices?.by}
        thingOf={(choice) => thingOf("by", choice)}
        onChange={(by) => choose({ by: by as WorkAsker | undefined })}
      />
      <Button
        variant="ghost"
        size="sm"
        aria-pressed={chosen.failed}
        className={chosen.failed ? ON : "text-muted-foreground"}
        onClick={() => choose({ failed: !chosen.failed })}
      >
        Failed
      </Button>
      <FilterBox
        label="Search work and commands"
        placeholder="Search work and commands"
        className="h-8 min-w-48 flex-1"
        value={chosen.q}
        onChange={(q) => choose({ q })}
      />
    </div>
  );
}

/** Stands for no choice in the menu. */
const ALL = "";

function Menu({
  all,
  value,
  choices,
  thingOf,
  onChange,
}: {
  /** What it says while nothing is chosen. */
  all: string;
  value: string | undefined;
  choices: readonly WorkChoice[] | undefined;
  thingOf: (choice: WorkChoice) => Thing;
  onChange: (value: string | undefined) => void;
}) {
  const chosen =
    value === undefined
      ? undefined
      : (choices?.find(({ key }) => key === value) ?? {
          key: value,
          tokens: 0,
        });
  const thing = chosen && thingOf(chosen);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            variant="ghost"
            size="sm"
            aria-label={
              thing === undefined
                ? all
                : `${fullName(thing)}, instead of ${all}`
            }
            className={cn(
              "max-w-76",
              thing === undefined ? "text-muted-foreground" : ON,
            )}
          />
        }
      >
        {thing?.icon("size-4")}
        <span className="truncate">
          {thing === undefined ? all : fullName(thing)}
        </span>
        <ChevronDownIcon />
      </DropdownMenuTrigger>
      <DropdownMenuContent className="max-h-96 w-auto min-w-62 max-w-96 overflow-y-auto">
        <DropdownMenuRadioGroup
          value={value ?? ALL}
          onValueChange={(next: string) =>
            onChange(next === ALL ? undefined : next)
          }
        >
          <DropdownMenuRadioItem value={ALL} closeOnClick>
            {all}
          </DropdownMenuRadioItem>
          {(choices ?? [])
            .filter(({ key }) => key !== ALL)
            .map((choice) => {
              const one = thingOf(choice);
              return (
                <DropdownMenuRadioItem
                  key={choice.key}
                  value={choice.key}
                  closeOnClick
                >
                  {one.icon("size-4")}
                  <span className="min-w-0 flex-1 truncate">
                    {one.name}
                    {one.beside === undefined ? null : (
                      <span className="ml-2 text-muted-foreground">
                        {one.beside}
                      </span>
                    )}
                  </span>
                  <span className="text-muted-foreground tabular-nums">
                    {tokensText(choice.tokens)}
                  </span>
                </DropdownMenuRadioItem>
              );
            })}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
