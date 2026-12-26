// The ways through the studios (trail.ts), joined to the app: its screens, and the pages in their frames.
import { openStudio } from "./runtime.ts";
import { trailsWith } from "./trail.ts";

const turns = new Map<string, (inner: number) => void>();

export const trails = trailsWith(openStudio, (studio, inner) =>
  turns.get(studio)?.(inner),
);

/** A studio's page opened: `turn` has it go to a place of its own. Returns what forgets it. */
export function onTurn(
  studio: string,
  turn: (inner: number) => void,
): () => void {
  turns.set(studio, turn);
  trails.renew(studio);
  return () => {
    if (turns.get(studio) === turn) turns.delete(studio);
  };
}

/** Back or forward where the person is: in the studio they use, or else through the places of the app. */
export function goBackOrForward(by: -1 | 1): void {
  if (!trails.go(by)) history.go(by);
}
