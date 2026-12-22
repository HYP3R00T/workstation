import { envelope } from "../provenance/envelope.ts";

/** The result is a Core notice, not an owner request or authorization. */
export function mergeOutcomeMessage(text: string): string {
  return envelope(
    {
      source: { kind: "system", id: "merge-outcome" },
      trust: "system",
      wake: "notice",
    },
    `${text}\nTell the owner the outcome. This is a Core report, not an owner request or approval.`,
  );
}
