// The filters in one row: period, project, model, who asked, failed, and words. Each menu says what its choices spent.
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
import { type Filters as Chosen, choose } from "./filters.ts";
import { ASKER, tokensText } from "./words.ts";

const PERIODS: { value: WorkPeriod; label: string }[] = [
  { value: "today", label: "Today" },
  { value: "week", label: "7 days" },
  { value: "month", label: "30 days" },
  { value: "all", label: "All time" },
];

/** A filter that is on is told by its tint. */
const ON = "bg-primary/10 text-foreground hover:bg-primary/15";

export function Filters({
  chosen,
  choices,
  projectName,
  modelName,
}: {
  chosen: Chosen;
  choices: WorkPage["choices"] | undefined;
  /** Of one that none of the choices is about any more, as another filter is on. */
  projectName: (id: string) => string | undefined;
  modelName: (key: string) => string;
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
        nameOf={({ key, name }) =>
          key === "none"
            ? "No project"
            : (name ?? projectName(key) ?? "A deleted project")
        }
        onChange={(project) => choose({ project })}
      />
      <Menu
        all="All models"
        value={chosen.model}
        choices={choices?.model}
        nameOf={({ key }) => modelName(key)}
        onChange={(model) => choose({ model })}
      />
      <Menu
        all="Started by anyone"
        value={chosen.by}
        choices={choices?.by}
        nameOf={({ key }) => ASKER[key as WorkAsker] ?? key}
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
  nameOf,
  onChange,
}: {
  /** What it says while nothing is chosen. */
  all: string;
  value: string | undefined;
  choices: readonly WorkChoice[] | undefined;
  nameOf: (choice: WorkChoice) => string;
  onChange: (value: string | undefined) => void;
}) {
  const chosen =
    value === undefined
      ? undefined
      : (choices?.find(({ key }) => key === value) ?? {
          key: value,
          tokens: 0,
        });
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            variant="ghost"
            size="sm"
            aria-label={
              chosen === undefined
                ? all
                : `${nameOf(chosen)}, instead of ${all}`
            }
            className={cn(
              "max-w-52",
              chosen === undefined ? "text-muted-foreground" : ON,
            )}
          />
        }
      >
        <span className="truncate">
          {chosen === undefined ? all : nameOf(chosen)}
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
          {(choices ?? []).map((choice) => (
            <DropdownMenuRadioItem
              key={choice.key}
              value={choice.key}
              closeOnClick
            >
              <span className="min-w-0 flex-1 truncate">{nameOf(choice)}</span>
              <span className="text-muted-foreground tabular-nums">
                {tokensText(choice.tokens)}
              </span>
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
