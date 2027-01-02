// What a project's row on Home says: what it asks, what goes on in it now, or what last came of it.
import type { Workspace } from "@workstation/protocol";
import { markState } from "@/state/conversations/run-state.ts";
import { questionFor } from "./questions.ts";
import { type SpaceState, spaceWords } from "./space-state.ts";
import { talksIn } from "./spaces.ts";

const DAY = 24 * 60 * 60_000;
/** After these days without a word, how long it is quiet says more than what was last said. */
const QUIET_DAYS = 3;

export type SpaceNow =
  | { kind: "asks"; text: string }
  | { kind: "failed"; text: string }
  /** `id` is the conversation that works, to say what it does; none when only something behind it goes on. */
  | { kind: "works"; text: string; id: number | undefined }
  | { kind: "last"; text: string };

export function spaceNow(
  workspace: Workspace,
  key: string,
  state: SpaceState,
  now: number,
): SpaceNow | undefined {
  const talks = talksIn(workspace, key);
  const words = spaceWords(state) ?? "";
  if (state.status === "waiting") {
    const asked = talks
      .map(({ id }) => questionFor(workspace, id)?.title)
      .find((title) => title !== undefined);
    return { kind: "asks", text: asked ?? words };
  }
  if (state.status === "failed") return { kind: "failed", text: words };
  const working = talks
    .filter((item) => markState(workspace, item, NONE).kind === "working")
    // What was started last says most, and a helper more than the Lead that waits for it.
    .sort(
      (a, b) =>
        Number(a.coordinatorOf !== undefined) -
          Number(b.coordinatorOf !== undefined) ||
        (b.busySince ?? 0) - (a.busySince ?? 0),
    )[0];
  if (working !== undefined)
    return working.busy
      ? { kind: "works", text: "Working", id: working.id }
      : {
          kind: "works",
          text: working.helpers?.at(-1)?.title ?? "Working",
          id: undefined,
        };
  const quiet = Math.floor((now - (state.usedAt ?? now)) / DAY);
  if (quiet >= QUIET_DAYS)
    return { kind: "last", text: `Quiet for ${quiet} days` };
  const said = talks
    .flatMap(({ lastAnswer }) =>
      lastAnswer === undefined || lastAnswer.nothing === true
        ? []
        : [lastAnswer],
    )
    .sort((a, b) => b.at - a.at)[0];
  // Core knows answers only since it started: until then, the name of what was last talked about.
  const text =
    said?.text ??
    talks
      .filter((item) => item.coordinatorOf === undefined)
      .sort((a, b) => b.updatedAt - a.updatedAt)[0]?.title;
  return text === undefined ? undefined : { kind: "last", text };
}

const NONE: ReadonlySet<number> = new Set();
