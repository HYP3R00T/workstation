// A small page an agent wrote, in a frame that can reach neither Workstation nor the network: Core serves it with a
// policy that says so (http/apart.ts).
import type { CardOf } from "@workstation/protocol";
import { useContext, useRef, useState } from "react";
import { CardsContext } from "./card.ts";

export function HtmlCard({
  callId,
  itemId,
  card,
}: {
  callId: string;
  itemId: number;
  card: CardOf<"html">;
}) {
  const conversation = useContext(CardsContext)?.conversationId;
  const loads = useRef(0);
  const [left, setLeft] = useState(false);
  const [dark] = useState(() =>
    document.documentElement.classList.contains("dark"),
  );
  if (left || conversation === undefined)
    return (
      <p className="text-xs text-muted-foreground">
        {left ? "Closed: this card tried to open another page." : "Not shown."}
      </p>
    );
  return (
    <iframe
      title={card.title}
      src={`/api/conversations/${conversation}/messages/${itemId}/cards/${encodeURIComponent(callId)}?dark=${dark ? 1 : 0}`}
      sandbox="allow-scripts"
      referrerPolicy="no-referrer"
      style={{ height: card.height ?? 320 }}
      className="w-full rounded-md"
      onLoad={() => {
        loads.current += 1;
        if (loads.current > 1) setLeft(true);
      }}
    />
  );
}
