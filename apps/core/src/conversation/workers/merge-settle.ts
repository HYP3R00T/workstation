import { envelope } from "../../base/provenance/envelope.ts";

/** The result is a Core notice, not an owner request or authorization. */
export function mergeOutcomeMessage(text: string, updated = false): string {
  return envelope(
    {
      source: { kind: "system", id: "merge-outcome" },
      trust: "system",
      wake: "notice",
    },
    `${text}\n${updated ? "The owner runs this version now. Check that what you changed is in it and works, then tell" : "Tell"} the owner the outcome. This is a Core report, not an owner request or approval.`,
  );
}
