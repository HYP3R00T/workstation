// Who a schedule's messages are from, and how the owner's Inbox lists a run.
import { type Provenance, provenance } from "@workstation/protocol";

/** A schedule's messages: Core's, on the owner's standing order, which wakes the agent and approves nothing new. */
export function scheduleProvenance(item: {
  id: string;
  title?: string | undefined;
}): Provenance {
  return provenance(
    {
      kind: "schedule",
      id: item.id,
      ...(item.title === undefined || item.title === ""
        ? {}
        : { name: item.title }),
    },
    "schedule",
  );
}

/** A schedule's run as the owner's inbox lists it: in the conversation it went to, under the schedule's name. */
export function scheduleItem(
  conversationId: number,
  text: string,
  from: Provenance,
): { kind: "schedule"; conversationId: number; title: string; text: string } {
  const source = from.source;
  const name =
    source.kind === "schedule" && source.name !== undefined
      ? source.name
      : "Schedule";
  return { kind: "schedule", conversationId, title: name, text };
}
