// A card an agent showed in the chat, by its kind.
import type { Card } from "@workstation/protocol";
import { ErrorBoundary } from "@workstation/ui";
import { ChartCard } from "./ChartCard.tsx";
import { ChoiceCard } from "./ChoiceCard.tsx";
import { HtmlCard } from "./HtmlCard.tsx";
import { SortableTable } from "./SortableTable.tsx";

export function CardView({
  callId,
  itemId,
  card,
}: {
  callId: string;
  /** The item its call is in. */
  itemId: number;
  card: Card;
}) {
  return (
    <ErrorBoundary where="card" fallback={null}>
      <section
        aria-label={card.title}
        className="flex flex-col gap-3 rounded-xl bg-muted/50 p-4 text-sm"
      >
        {card.kind === "chart" ? (
          <ChartCard card={card} />
        ) : (
          <>
            <h3 className="font-medium">{card.title}</h3>
            {card.kind === "table" ? (
              <SortableTable columns={card.columns} rows={card.rows} />
            ) : card.kind === "html" ? (
              <HtmlCard callId={callId} itemId={itemId} card={card} />
            ) : (
              <ChoiceCard callId={callId} card={card} />
            )}
          </>
        )}
      </section>
    </ErrorBoundary>
  );
}
