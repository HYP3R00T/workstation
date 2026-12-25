// Where a studio's pill sits, and what its one line says.
import type { Item } from "@workstation/protocol";
import type { Status } from "@workstation/ui";

/** The middle of the pill as a share of the studio's width, and how far it is from the edge it is nearest to. */
export type PillPlace = { x: number; edge: "top" | "bottom"; off: number };

const START: PillPlace = { x: 0.5, edge: "bottom", off: 18 };
/** The least room between it and the studio's edges. */
const ROOM = 8;
/** This near to the middle, it goes to the middle. */
const NEAR = 16;

export function readPlace(kept: string | null): PillPlace {
  try {
    const { x, edge, off } = JSON.parse(kept ?? "") as PillPlace;
    if (
      Number.isFinite(x) &&
      Number.isFinite(off) &&
      (edge === "top" || edge === "bottom")
    )
      return { x, edge, off };
  } catch {}
  return START;
}

/** The place of a pill dragged to `box` in a studio of this size. From the lower half it grows up, else down. */
export function placeAt(
  box: { x: number; y: number; width: number; height: number },
  studio: { width: number; height: number },
): PillPlace {
  const x = (box.x + box.width / 2) / studio.width;
  const below = studio.height - box.y - box.height;
  const edge = box.y < below ? "top" : "bottom";
  return {
    x:
      Math.abs(x - 0.5) * studio.width <= NEAR
        ? 0.5
        : Math.min(1, Math.max(0, x)),
    edge,
    off: Math.max(ROOM, Math.round(edge === "top" ? box.y : below)),
  };
}

/** The first line of the newest answer, without its Markdown marks. */
function lastWords(items: readonly Item[]): string {
  const answer = items.findLast((item) => item.kind === "assistant");
  const text = (answer?.blocks ?? [])
    .flatMap((block) => (block.type === "text" ? [block.text.text] : []))
    .join("\n");
  const line = text.split("\n").find((one) => /\w/.test(one)) ?? "";
  return line.replace(/^[\s#>*-]+|[*`]/g, "").trim();
}

/** How the agent stands, in one line; undefined when there is nothing to say. */
export function pillState({
  live,
  items,
  answered,
  stopped = false,
  problem,
}: {
  live: {
    busy: boolean;
    asks?:
      | readonly { question: { title: string }; saved?: boolean }[]
      | undefined;
  };
  items: readonly Item[];
  /** An answer came while the person was here. */
  answered: boolean;
  /** The person stopped the last answer. */
  stopped?: boolean;
  problem: string | undefined;
}): { status: Status; text: string } | undefined {
  const ask = live.asks?.[0];
  if (ask?.saved === true)
    return { status: "parked", text: `Saved for later: ${ask.question.title}` };
  if (ask !== undefined)
    return { status: "waiting", text: `Needs you: ${ask.question.title}` };
  if (live.busy) return { status: "working", text: "Working" };
  if (problem !== undefined) return { status: "failed", text: problem };
  if (stopped) return { status: "stopped", text: "Stopped" };
  if (!answered) return undefined;
  const words = lastWords(items);
  return { status: "done", text: words === "" ? "Done" : `Done: ${words}` };
}
