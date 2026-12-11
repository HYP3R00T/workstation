// The conversation's context: how full it is and a stacked bar of where it goes. In the setup sidebar (`view:
// "settings"`) with whether older messages are summarized when it fills and its thresholds, and an icon to the panel;
// in the panel's Context tab (`view: "breakdown"`) with each category and its items. Only the total is the provider's
// count; the parts are Core's estimates at four characters a token.
import type {
  ConversationInfo,
  ConversationSetup,
} from "@workstation/protocol";
import { cn } from "cn";
import { ChevronRightIcon, PanelRightOpenIcon } from "lucide-react";
import type { ReactNode } from "react";
import { ControlButton } from "@/components/ControlButton.tsx";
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
import { SetupSection } from "./SetupSection.tsx";
import { ThresholdRows } from "./ThresholdRows.tsx";

export const compact = new Intl.NumberFormat(undefined, {
  notation: "compact",
  maximumFractionDigits: 1,
});

type Item = { key: string; label: string; tokens?: number };
type Part = {
  key: string;
  label: string;
  className: string;
  tokens: number;
  items: Item[];
};

const ESTIMATE = "Estimated at four characters a token";

/** The parts of the context, largest kinds first, each with the items it can list. */
function partsOf(setup: ConversationSetup): Part[] {
  const { parts } = setup.context;
  const tools = setup.groups.flatMap((group) =>
    group.tools
      .filter((tool) => tool.enabled && tool.unavailable === undefined)
      .map((tool) => ({ key: tool.name, label: tool.label })),
  );
  const skills = (setup.skills ?? [])
    .filter(
      (skill) =>
        skill.enabled &&
        skill.modelInvocable &&
        skill.status === "ok" &&
        skill.dropped !== true,
    )
    .map((skill) => ({
      key: skill.path,
      label: skill.name,
      tokens: skill.listingTokens,
    }));
  const layers = setup.layers
    .filter((layer) => layer.text.trim() !== "")
    .map((layer) => ({
      key: `${layer.level}:${layer.id ?? ""}`,
      label: layer.name ?? layer.level,
      tokens: Math.ceil(layer.text.length / 4),
    }));
  const files = (setup.folderFiles ?? []).map((file) => ({
    key: file.path,
    label: file.path,
    tokens: file.tokens,
  }));
  return [
    {
      key: "messages",
      label: "Messages",
      className: "bg-primary",
      tokens: parts.messages,
      items: [],
    },
    {
      key: "tools",
      label: "Tools",
      className: "bg-chart-4",
      tokens: parts.tools,
      items: tools,
    },
    {
      key: "skills",
      label: "Skills",
      className: "bg-chart-3",
      tokens: parts.skills ?? 0,
      items: skills,
    },
    {
      key: "system",
      label: "System prompt",
      className: "bg-chart-2",
      tokens: parts.system,
      items: [],
    },
    {
      key: "instructions",
      label: "Instructions",
      className: "bg-chart-5",
      tokens: parts.instructions ?? 0,
      items: layers,
    },
    {
      key: "folderFiles",
      label: "Folder files",
      className: "bg-chart-1",
      tokens: parts.folderFiles ?? 0,
      items: files,
    },
  ];
}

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
}: {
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
  const full = percent !== undefined && percent > 85;
  const summary =
    used === undefined
      ? "Empty"
      : `${percent === undefined ? "" : `${Math.round(percent)}% · `}${compact.format(used)}${limit === undefined ? "" : ` / ${compact.format(limit)}`}`;
  return (
    <SetupSection
      id="context"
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
      <div
        className="mx-1 flex h-1.5 gap-0.5 overflow-hidden rounded-full bg-muted"
        role="img"
        aria-label={summary}
        title={ESTIMATE}
      >
        {used === undefined
          ? null
          : parts.map((part) => (
              <span
                key={part.key}
                className={cn(
                  "h-full shrink-0 rounded-full",
                  full ? "bg-destructive" : part.className,
                )}
                style={{
                  width: `${(part.tokens / scale) * 100}%`,
                  // A sliver still shows as a dot, not a square.
                  minWidth: part.tokens > 0 ? "0.375rem" : 0,
                }}
              />
            ))}
      </div>
      {view === "settings" && onAutoCompaction !== undefined ? (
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
      {view === "settings" && onCompaction !== undefined ? (
        <ThresholdRows compaction={compaction} onChange={onCompaction} />
      ) : null}
      {view === "settings" ? null : (
        <ul className="flex flex-col pt-1 text-xs" title={ESTIMATE}>
          {parts.map((part) => (
            <PartRow key={part.key} part={part} scale={scale} />
          ))}
          {limit === undefined ? null : (
            <Row
              dot="bg-muted"
              label="Free space"
              tokens={Math.max(0, limit - total)}
              share={Math.max(0, limit - total) / limit}
            />
          )}
        </ul>
      )}
    </SetupSection>
  );
}

function Row({
  dot,
  label,
  tokens,
  share,
  open,
}: {
  dot: string;
  label: string;
  tokens: number;
  share: number;
  open?: boolean;
}) {
  return (
    <span className="flex w-full items-center gap-2 py-0.5">
      <ChevronRightIcon
        className={cn(
          "size-3 shrink-0 text-muted-foreground transition-transform group-data-[panel-open]/part:rotate-90",
          open === undefined && "invisible",
        )}
      />
      <span className={cn("size-2 shrink-0 rounded-full", dot)} />
      <span className="flex-1 truncate text-left">{label}</span>
      <span className="text-muted-foreground tabular-nums">
        ~{compact.format(tokens)}
      </span>
      <span className="w-9 text-right text-muted-foreground tabular-nums">
        {tokens === 0 ? "0" : share < 0.001 ? "<0.1" : (share * 100).toFixed(1)}
        %
      </span>
    </span>
  );
}

function PartRow({ part, scale }: { part: Part; scale: number }) {
  const row = (open?: boolean): ReactNode => (
    <Row
      dot={part.className}
      label={part.label}
      tokens={part.tokens}
      share={part.tokens / scale}
      {...(open === undefined ? {} : { open })}
    />
  );
  if (part.items.length === 0) return <li className="px-1">{row()}</li>;
  return (
    <li>
      <Collapsible className="rounded-md hover:bg-muted/40 has-data-[panel-open]:bg-muted/40">
        <CollapsibleTrigger
          className="group/part w-full px-1"
          aria-label={`${part.label} items`}
        >
          {row(false)}
        </CollapsibleTrigger>
        <CollapsibleContent>
          <ul className="flex flex-col pb-1 pl-9 pr-1">
            {part.items.map((item) => (
              <li
                key={item.key}
                className="flex items-center gap-2 py-0.5"
                title={item.label}
              >
                <span className="min-w-0 flex-1 truncate text-muted-foreground">
                  {item.label}
                </span>
                {item.tokens === undefined ? null : (
                  <span className="text-muted-foreground tabular-nums">
                    ~{compact.format(item.tokens)}
                  </span>
                )}
              </li>
            ))}
          </ul>
        </CollapsibleContent>
      </Collapsible>
    </li>
  );
}
