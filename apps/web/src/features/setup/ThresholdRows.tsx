// A conversation's own compaction thresholds, folded under "Summarize when full": each one over the machine's
// (Preferences › Advanced › Context), with Default following it again.
import type { ConversationInfo } from "@workstation/protocol";
import {
  type SettingKey,
  settingDefinition,
} from "@workstation/protocol/settings";
import { ChevronRightIcon } from "lucide-react";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible.tsx";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select.tsx";
import { usePreferences } from "@/features/preferences/use-preferences.tsx";

type Thresholds = NonNullable<ConversationInfo["compaction"]>;
type Field = keyof Thresholds;

const FIELDS: { field: Field; key: SettingKey; label: string }[] = [
  {
    field: "reserveTokens",
    key: "agent.compactionReserve",
    label: "Room for the answer",
  },
  {
    field: "keepRecentTokens",
    key: "agent.compactionKeepRecent",
    label: "Kept word for word",
  },
  {
    field: "backgroundTokens",
    key: "agent.compactionBackground",
    label: "Summarize ahead",
  },
];

export function ThresholdRows({
  compaction,
  onChange,
}: {
  compaction: Thresholds | undefined;
  onChange: (change: Partial<Record<Field, number | null>>) => void;
}) {
  const preferences = usePreferences();
  const own = Object.keys(compaction ?? {}).length;
  return (
    <Collapsible className="px-1 pt-1 text-xs">
      <CollapsibleTrigger className="group flex w-full items-center gap-1 text-muted-foreground hover:text-foreground">
        <ChevronRightIcon className="size-3 transition-transform group-data-panel-open:rotate-90" />
        Thresholds{own > 0 ? ` · ${own} own` : ""}
      </CollapsibleTrigger>
      <CollapsibleContent className="flex flex-col gap-1 pt-1 pl-4">
        {FIELDS.map(({ field, key, label }) => {
          const definition = settingDefinition(key);
          if (definition?.type !== "enum") return null;
          const machine = String(preferences.value(key));
          const machineLabel =
            definition.options.find((option) => option.value === machine)
              ?.label ?? machine;
          const items = [
            { value: "default", label: `Default (${machineLabel})` },
            ...definition.options,
          ];
          const value = compaction?.[field];
          return (
            <div key={field} className="flex items-center gap-2">
              <span className="flex-1">{label}</span>
              <Select
                items={items}
                value={value === undefined ? "default" : String(value)}
                onValueChange={(next) => {
                  if (next === null) return;
                  onChange({
                    [field]: next === "default" ? null : Number(next),
                  });
                }}
              >
                <SelectTrigger size="sm" aria-label={label}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent align="end">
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
      </CollapsibleContent>
    </Collapsible>
  );
}
