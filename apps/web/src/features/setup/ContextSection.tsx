// The conversation's context, in the panel's Context tab: how full it is, a stacked bar of where it goes, and each
// category with its items. Only the total is the provider's count; the parts are Core's estimates at four characters a
// token.
import type { ConversationSetup } from "@workstation/protocol";
import type { ReactNode } from "react";
import {
  ContextBar,
  ContextRows,
  compact,
  partsOf,
} from "./ContextBreakdown.tsx";
import { SetupSection } from "./SetupSection.tsx";

export function ContextSection({
  setup,
  extra,
}: {
  /** Rows under the breakdown, on the same grid. */
  extra?: ReactNode;
  setup: ConversationSetup;
}) {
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
    <SetupSection id="panel-context" title="Context" summary={summary}>
      <ContextBar
        className="mx-1"
        parts={used === undefined ? [] : parts}
        scale={scale}
        label={summary}
      />
      <ContextRows parts={parts} scale={scale} limit={limit} total={total}>
        {extra}
      </ContextRows>
    </SetupSection>
  );
}
