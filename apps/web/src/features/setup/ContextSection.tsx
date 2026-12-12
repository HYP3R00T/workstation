// The conversation's context: how full it is and a stacked bar of where it goes. In the setup sidebar (`view:
// "settings"`) with whether older messages are summarized when it fills and its thresholds, and an icon to the panel;
// in the panel's Context tab (`view: "breakdown"`) with each category and its items. Only the total is the provider's
// count; the parts are Core's estimates at four characters a token.
import type {
  ConversationInfo,
  ConversationSetup,
} from "@workstation/protocol";
import { PanelRightOpenIcon } from "lucide-react";
import type { ReactNode } from "react";
import { ControlButton } from "@/components/ControlButton.tsx";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select.tsx";
import { usePreferences } from "@/features/preferences/use-preferences.tsx";
import {
  ContextBar,
  ContextRows,
  compact,
  partsOf,
} from "./ContextBreakdown.tsx";
import { SetupSection } from "./SetupSection.tsx";
import { ThresholdRows } from "./ThresholdRows.tsx";

const COMPACTION = [
  { value: "default", label: "Default" },
  { value: "on", label: "On" },
  { value: "off", label: "Off" },
] as const;

export function ContextSection({
  setup,
  autoCompaction,
  onAutoCompaction,
  compaction,
  onCompaction,
  view = "breakdown",
  onBreakdown,
  sectionId = "context",
  extra,
}: {
  /** Names the section in the remembered open state; the panel's differs from the sidebar's. */
  sectionId?: string;
  /** Rows under the breakdown, on the same grid. */
  extra?: ReactNode;
  setup: ConversationSetup;
  view?: "settings" | "breakdown";
  /** In the sidebar: opens the breakdown in the panel. */
  onBreakdown?: () => void;
  /** The conversation's own choice; undefined follows Preferences. */
  autoCompaction?: boolean | undefined;
  onAutoCompaction?: (value: boolean | null) => void;
  /** Its own thresholds, and a way to change them; without it they are not shown. */
  compaction?: ConversationInfo["compaction"];
  onCompaction?: (change: Record<string, number | null>) => void;
}) {
  const fallback = usePreferences().value("agent.autoCompaction") !== false;
  const { used, limit } = setup.context;
  const parts = partsOf(setup);
  const estimated = parts.reduce((sum, part) => sum + part.tokens, 0);
  const total = used ?? estimated;
  const scale = limit ?? Math.max(total, 1);
  const percent = limit === undefined ? undefined : (total / limit) * 100;
  const summary =
    used === undefined
      ? "Empty"
      : `${percent === undefined ? "" : `${Math.round(percent)}% · `}${compact.format(used)}${limit === undefined ? "" : ` / ${compact.format(limit)}`}`;
  return (
    <SetupSection
      id={sectionId}
      title="Context"
      summary={summary}
      actions={
        view === "settings" && onBreakdown !== undefined ? (
          <ControlButton
            label="Where it goes, in the panel"
            side="left"
            onClick={onBreakdown}
          >
            <PanelRightOpenIcon />
          </ControlButton>
        ) : null
      }
    >
      <ContextBar
        className="mx-1"
        parts={used === undefined ? [] : parts}
        scale={scale}
        label={summary}
      />
      {onAutoCompaction !== undefined ? (
        <div className="flex items-center gap-2 px-1 pt-1.5 text-xs">
          <span className="flex-1">Summarize when full</span>
          <Select
            items={COMPACTION.map((item) => ({
              value: item.value,
              label:
                item.value === "default"
                  ? `Default (${fallback ? "on" : "off"})`
                  : item.label,
            }))}
            value={
              autoCompaction === undefined
                ? "default"
                : autoCompaction
                  ? "on"
                  : "off"
            }
            onValueChange={(next) => {
              if (next === null) return;
              onAutoCompaction(next === "default" ? null : next === "on");
            }}
          >
            <SelectTrigger size="sm" aria-label="Summarize when full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent align="end">
              {COMPACTION.map((item) => (
                <SelectItem key={item.value} value={item.value}>
                  {item.value === "default"
                    ? `Default (${fallback ? "on" : "off"})`
                    : item.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      ) : null}
      {onCompaction !== undefined ? (
        <ThresholdRows compaction={compaction} onChange={onCompaction} />
      ) : null}
      {view === "settings" ? null : (
        <ContextRows parts={parts} scale={scale} limit={limit} total={total}>
          {extra}
        </ContextRows>
      )}
    </SetupSection>
  );
}
