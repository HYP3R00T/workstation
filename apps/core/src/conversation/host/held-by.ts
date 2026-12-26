// What held a step back, told from what Workstation itself says then: each of its guards has words of its own.

/** Notes a guard adds to what a command printed, each on a line of its own at its end. */
const NOTES: readonly [RegExp, string][] = [
  [/^\[Workstation keeps Docker, sudo/m, "the fence"],
  [
    /^\[A place this command writes to is for agents to read only/m,
    "the fence: read only",
  ],
  [/^\[The network of this project is/m, "the project's network"],
  [/^\[Workstation runs this project's work in a sandbox/m, "the sandbox"],
];
/** What a call is told that a guard turned down. */
const REFUSALS: readonly [RegExp, string][] = [
  [/The person said no|did not switch Admin mode/, "the person's no"],
  [/Admin mode question expired/, "no answer from the person"],
  [
    /This needs the person's yes, and a helper cannot ask/,
    "a yes a helper cannot ask for",
  ],
  [
    /Only the (?:owner's own current message|person's own click)/,
    "only the person may",
  ],
  [
    /is out of reach\. |holds Workstation's own keys and records|is Workstation's own: its settings/,
    "the fence",
  ],
  [/is switched off for (?:you|helpers)/, "a switch"],
  [/A helper cannot use Workstation's own tools/, "not for helpers"],
  [/not in your project/, "another project's"],
];
/** How far from the end of the output a guard's note can be: what is after it says how the command ended. */
const END = 2000;

export function heldBy(
  said: string,
  outcome: "done" | "failed" | "stopped" | "refused",
): string | undefined {
  const end = said.slice(-END);
  const note = NOTES.find(([words]) => words.test(end))?.[1];
  if (note !== undefined || outcome === "done") return note;
  const by = REFUSALS.find(([words]) => words.test(said))?.[1];
  return by ?? (outcome === "refused" ? "a hook or a rule" : undefined);
}
