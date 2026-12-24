// Where a conversation's context goes: a bar of layered fills, one per kind, and a row for each with its token count
// and share, on one grid. The same bar and rows are in the panel, the setup sidebar and the status bar's tooltip.
// Only the total is the provider's count; the parts are Core's estimates at four characters a token.
import type { ConversationSetup } from "@workstation/protocol";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
  Hint,
} from "@workstation/ui";
import { cn } from "cn";
import { ChevronRightIcon } from "lucide-react";
import type { ReactNode } from "react";

export const compact = new Intl.NumberFormat(undefined, {
  notation: "compact",
  maximumFractionDigits: 1,
});

const ESTIMATE = "Estimated at four characters a token";

type Item = { key: string; label: string; tokens?: number };
export type Part = {
  key: string;
  label: string;
  /** The theme colour of its fill and its swatch. */
  className: string;
  tokens: number;
  items: Item[];
};

/** The parts of the context, in the order they are layered, each with the items it can list. */
export function partsOf(setup: ConversationSetup): Part[] {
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
  // The parts of the instructions, in the order the agent reads them.
  const LEVELS: Record<string, string> = {
    workstation: "base",
    personal: "personalization",
    everyone: "every conversation",
    coordinator: "your instructions for it",
    place: "project and folders",
    state: "status, notes and mode",
  };
  const layers = setup.layers
    .filter((layer) => layer.text.trim() !== "")
    .map((layer) => ({
      key: `${layer.level}:${layer.id ?? layer.name ?? ""}`,
      label:
        layer.level === "profile"
          ? `profile: ${layer.name ?? ""}`
          : (layer.name ?? LEVELS[layer.level] ?? layer.level),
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
      className: "bg-chart-1",
      tokens: parts.messages,
      items: [],
    },
    {
      key: "tools",
      label: "Tools",
      className: "bg-chart-2",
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
      className: "bg-chart-4",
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
      className: "bg-chart-6",
      tokens: parts.folderFiles ?? 0,
      items: files,
    },
  ];
}

/**
 * The bar: every part is a rounded fill that starts at the left edge and runs to its running total, painted from the
 * longest to the shortest so each shorter one lies over the one behind it, like sliders on one track.
 */
export function ContextBar({
  parts,
  scale,
  label,
  className,
}: {
  parts: readonly Part[];
  scale: number;
  label: string;
  className?: string;
}) {
  const active = parts.filter((part) => part.tokens > 0);
  return (
    <Hint
      label={ESTIMATE}
      render={
        <div
          className={cn(
            "flex h-1.5 overflow-hidden rounded-full bg-muted",
            className,
          )}
          role="img"
          aria-label={label}
        />
      }
    >
      {active.map((part) => (
        <span
          key={part.key}
          className={cn("h-full shrink-0", part.className)}
          style={{ width: `${Math.max((part.tokens / scale) * 100, 1.25)}%` }}
        />
      ))}
    </Hint>
  );
}

/** The columns every row shares: arrow, swatch, name, tokens, share. */
const GRID =
  "grid w-full grid-cols-[0.75rem_0.5rem_minmax(0,1fr)_auto_auto] items-center gap-x-2.5 py-0.5";

function Row({
  dot,
  label,
  tokens,
  value,
  open,
}: {
  dot: string;
  label: string;
  tokens: number;
  /** The last column: a share, or for rows that are not a share of the window, what they say. */
  value: string;
  open?: boolean;
}) {
  return (
    <span className={GRID}>
      <ChevronRightIcon
        className={cn(
          "size-3 text-muted-foreground transition-transform group-data-[panel-open]/part:rotate-90",
          open === undefined && "invisible",
        )}
      />
      <span className={cn("size-2 rounded-full", dot)} />
      <span className="truncate text-left">{label}</span>
      <span className="text-right text-muted-foreground tabular-nums">
        ~{compact.format(tokens)}
      </span>
      <span className="text-right text-muted-foreground tabular-nums">
        {value}
      </span>
    </span>
  );
}

const percentOf = (tokens: number, share: number): string =>
  tokens === 0
    ? "0%"
    : share < 0.001
      ? "<0.1%"
      : `${(share * 100).toFixed(1)}%`;

function PartRow({
  part,
  scale,
  items,
}: {
  part: Part;
  scale: number;
  items: boolean;
}) {
  const row = (open?: boolean): ReactNode => (
    <Row
      dot={part.className}
      label={part.label}
      tokens={part.tokens}
      value={percentOf(part.tokens, part.tokens / scale)}
      {...(open === undefined ? {} : { open })}
    />
  );
  if (!items || part.items.length === 0)
    return <li className="px-1">{row()}</li>;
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
          <ul className="flex flex-col pb-1 pl-[1.875rem] pr-1">
            {part.items.map((item) => (
              <Hint
                key={item.key}
                label={item.label}
                whenCut
                render={<li className="flex items-center gap-2 py-0.5" />}
              >
                <span className="min-w-0 flex-1 truncate text-muted-foreground">
                  {item.label}
                </span>
                {item.tokens === undefined ? null : (
                  <span className="text-muted-foreground tabular-nums">
                    ~{compact.format(item.tokens)}
                  </span>
                )}
              </Hint>
            ))}
          </ul>
        </CollapsibleContent>
      </Collapsible>
    </li>
  );
}

/** A row for something that is not a part of the window, such as what a conversation has spent. */
export function ExtraRow({
  label,
  tokens,
  value,
}: {
  label: string;
  tokens: number;
  value: string;
}) {
  return (
    <li className="px-1">
      <Row dot="bg-foreground/45" label={label} tokens={tokens} value={value} />
    </li>
  );
}

/** The rows: each part, then the free space; with `items`, a part that has any folds open to list them. */
export function ContextRows({
  parts,
  scale,
  limit,
  total,
  items = true,
  children,
}: {
  parts: readonly Part[];
  scale: number;
  limit: number | undefined;
  total: number;
  items?: boolean;
  /** More rows under them, on the same grid. */
  children?: ReactNode;
}) {
  return (
    <Hint
      label={ESTIMATE}
      render={<ul className="flex flex-col pt-1 text-xs" />}
    >
      {parts.map((part) => (
        <PartRow key={part.key} part={part} scale={scale} items={items} />
      ))}
      {limit === undefined ? null : (
        <li className="px-1">
          <Row
            dot="bg-background ring-1 ring-foreground/25"
            label="Free space"
            tokens={Math.max(0, limit - total)}
            value={percentOf(
              Math.max(0, limit - total),
              Math.max(0, limit - total) / limit,
            )}
          />
        </li>
      )}
      {children}
    </Hint>
  );
}
