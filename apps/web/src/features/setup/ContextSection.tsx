// The conversation's context: how full it is and a stacked bar of where it goes. In the setup sidebar (`view:
// "settings"`) with whether older messages are summarized when it fills and its thresholds, and an icon to the panel;
// in the panel's Context tab (`view: "breakdown"`) with each category and its items. Only the total is the provider's
// count; the parts are Core's estimates at four characters a token.
import type { ConversationSetup } from "@workstation/protocol";
import { ControlButton } from "@workstation/ui";
import { PanelRightOpenIcon } from "lucide-react";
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
      {view === "settings" ? null : (
        <ContextRows parts={parts} scale={scale} limit={limit} total={total}>
          {extra}
        </ContextRows>
      )}
    </SetupSection>
  );
}
