// What the speech model really ran on the last time, in words.
import type { BuiltInSpeech } from "@workstation/protocol";

export function ranOn({ card, last }: BuiltInSpeech): string {
  const name = card?.name;
  if (last === undefined)
    return name === undefined
      ? "Not run since Workstation started."
      : `Not run since Workstation started. ${name} is there to try.`;
  const took = `${last.seconds < 0.1 ? "less than 0.1" : last.seconds.toFixed(1)} s`;
  if (last.card !== undefined)
    return `Last ran on the graphics card, ${last.card}, in ${took}.`;
  const ran = `Last ran on the processor in ${took}`;
  if (card?.problem !== undefined)
    return `${ran}, as the graphics card failed: ${card.problem}`;
  if (card?.state === "slower")
    return `${ran}, which is quicker here than ${name}.`;
  if (card?.state === "trying")
    return `${ran}. ${name} is getting ready for the next ones.`;
  if (card?.state === "used") return `${ran}. ${name} does the next ones.`;
  return card === null ? `${ran}. No graphics card can be used.` : `${ran}.`;
}
