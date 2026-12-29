// A conversation's own compaction thresholds, folded under "Summarize when full": each one over the machine's
// (Preferences › Conversations), with Default following it again. Room for the answer has no machine setting of its
// own any more: by default it follows Conversations › Context limit and Summarize at.
import type { ConversationInfo } from "@workstation/protocol";
import {
  type SettingKey,
  settingDefinition,
} from "@workstation/protocol/settings";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@workstation/ui";
import { ChevronRightIcon } from "lucide-react";
import { SettingSelect, SettingsRow } from "@/components/settings/layout.tsx";
import { useOnClaudeCode } from "@/state/settings/mode.ts";
import { usePreferences } from "@/state/settings/preferences.tsx";

type Thresholds = NonNullable<ConversationInfo["compaction"]>;
type Field = keyof Thresholds;

/** Room for the answer, over what Context limit and Summarize at work out for the model. */
const RESERVE = {
  field: "reserveTokens" as const,
  label: "Room for the answer",
  options: [
    { value: "8192", label: "8K tokens" },
    { value: "16384", label: "16K tokens" },
    { value: "32768", label: "32K tokens" },
    { value: "65536", label: "64K tokens" },
  ],
};

const FIELDS: { field: Field; key: SettingKey; label: string }[] = [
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
  page = false,
}: {
  compaction: Thresholds | undefined;
  onChange: (change: Partial<Record<Field, number | null>>) => void;
  /** On a settings page: the rows share the page's control column instead of the sidebar's compact ones. */
  page?: boolean;
}) {
  const preferences = usePreferences();
  const onClaudeCode = useOnClaudeCode();
  // Claude Code summarizes by itself in its own way; a summary asked for with /compact is Core's, and keeps this much.
  const shown = (field: string) =>
    !onClaudeCode || field === "keepRecentTokens";
  const own = Object.keys(compaction ?? {}).filter(shown).length;
  return (
    <Collapsible className={page ? "text-sm" : "px-1 pt-1 text-xs"}>
      <CollapsibleTrigger
        className={`group flex w-full items-center gap-1 text-muted-foreground hover:text-foreground ${page ? "h-8" : ""}`}
      >
        <ChevronRightIcon className="size-3 transition-transform group-data-panel-open:rotate-90" />
        Thresholds{own > 0 ? ` · ${own} own` : ""}
      </CollapsibleTrigger>
      <CollapsibleContent
        className={page ? "flex flex-col" : "flex flex-col gap-1 pt-1 pl-4"}
      >
        {[
          {
            ...RESERVE,
            items: [
              { value: "default", label: "Default (from Context limit)" },
              ...RESERVE.options,
            ],
          },
          ...FIELDS.flatMap(({ field, key, label }) => {
            const definition = settingDefinition(key);
            if (definition?.type !== "enum") return [];
            const machine = String(preferences.value(key));
            const machineLabel =
              definition.options.find((option) => option.value === machine)
                ?.label ?? machine;
            return [
              {
                field,
                label,
                items: [
                  { value: "default", label: `Default (${machineLabel})` },
                  ...definition.options,
                ],
              },
            ];
          }),
        ].flatMap(({ field, label, items }) => {
          if (!shown(field)) return [];
          const value = compaction?.[field];
          const choice = {
            label,
            value: value === undefined ? "default" : String(value),
            items,
            onChange: (next: string) =>
              onChange({ [field]: next === "default" ? null : Number(next) }),
          };
          return page ? (
            <SettingsRow key={field} label={label} indent>
              <SettingSelect {...choice} />
            </SettingsRow>
          ) : (
            <div key={field} className="flex items-center gap-2">
              <span className="flex-1">{label}</span>
              <span className="shrink-0">
                <SettingSelect {...choice} />
              </span>
            </div>
          );
        })}
      </CollapsibleContent>
    </Collapsible>
  );
}
