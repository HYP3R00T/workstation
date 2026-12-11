// How Durable runs one tool, for the whole machine: replay after a crash, one call at a time, how much output is kept,
// and whether it waits behind tool_search. Each choice is over the tool's own; "Its own" goes back to it. Applies from
// the next call. Projects and conversations cannot change these: Durable keeps one registration per tool.
import type { ToolInfo, ToolRule } from "@workstation/protocol";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select.tsx";
import { ScopeBadges } from "./ScopeBadges.tsx";

type Field = keyof ToolRule;
type Choice = { value: string; label: string };

const kb = (bytes: number) =>
  bytes >= 1024 * 1024 ? `${bytes / 1024 / 1024} MB` : `${bytes / 1024} KB`;

const FIELDS: {
  field: Field;
  label: string;
  choices: Choice[];
  /** How the tool's own value reads; undefined is Durable's default. */
  show: (value: unknown) => string;
}[] = [
  {
    field: "replay",
    label: "After a crash",
    choices: [
      { value: "safe", label: "Run it again" },
      { value: "unsafe", label: "End it with an error" },
    ],
    show: (value) =>
      value === "safe" ? "run it again" : "end it with an error",
  },
  {
    field: "executionMode",
    label: "With other calls",
    choices: [
      { value: "parallel", label: "Together" },
      { value: "sequential", label: "One at a time" },
    ],
    show: (value) => (value === "sequential" ? "one at a time" : "together"),
  },
  {
    field: "maxBytes",
    label: "Output kept",
    choices: [10, 50, 200, 1024, 4096].map((size) => ({
      value: String(size * 1024),
      label: kb(size * 1024),
    })),
    show: (value) => (typeof value === "number" ? kb(value) : "50 KB"),
  },
  {
    field: "maxLines",
    label: "Lines kept",
    choices: [200, 2000, 10_000, 100_000].map((lines) => ({
      value: String(lines),
      label: lines.toLocaleString(),
    })),
    show: (value) =>
      typeof value === "number" ? value.toLocaleString() : "2,000",
  },
  {
    field: "retain",
    label: "When cut, keep",
    choices: [
      { value: "head", label: "The start" },
      { value: "tail", label: "The end" },
    ],
    show: (value) => (value === "tail" ? "the end" : "the start"),
  },
  {
    field: "deferred",
    label: "Offered",
    choices: [
      { value: "false", label: "Always" },
      { value: "true", label: "When found by tool_search" },
    ],
    show: (value) => (value === true ? "when found" : "always"),
  },
];

function parse(field: Field, value: string): ToolRule[Field] {
  if (field === "maxBytes" || field === "maxLines") return Number(value);
  if (field === "deferred") return value === "true";
  return value as ToolRule[Field];
}

export function ToolRules({
  tool,
  rule,
  onChange,
}: {
  tool: ToolInfo;
  rule: ToolRule | undefined;
  onChange: (rule: ToolRule | null) => Promise<void>;
}) {
  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center gap-2">
        <h3 className="text-xs font-semibold text-foreground/80">
          How it runs
        </h3>
        <ScopeBadges scopes={["backend", "call"]} />
      </div>
      {FIELDS.map(({ field, label, choices, show }) => {
        const items = [
          { value: "own", label: `Its own (${show(tool.rules?.[field])})` },
          ...choices,
        ];
        const value = rule?.[field];
        return (
          <div key={field} className="flex items-center gap-2 text-xs">
            <span className="w-32 shrink-0">{label}</span>
            <Select
              items={items}
              value={value === undefined ? "own" : String(value)}
              onValueChange={(next) => {
                if (next === null) return;
                const updated: Record<string, unknown> = { ...rule };
                if (next === "own") delete updated[field];
                else updated[field] = parse(field, next);
                void onChange(
                  Object.keys(updated).length === 0
                    ? null
                    : (updated as ToolRule),
                );
              }}
            >
              <SelectTrigger size="sm" aria-label={`${tool.label}: ${label}`}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {items.map((item) => (
                  <SelectItem key={item.value} value={item.value}>
                    {item.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        );
      })}
      {rule?.deferred === true ? (
        <p className="text-xs text-muted-foreground">
          Switch on Tool search too, or the model cannot find it.
        </p>
      ) : null}
    </div>
  );
}
