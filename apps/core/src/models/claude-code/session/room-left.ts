// How full the model's context was at the newest answer. Claude Code asks before it sums up by itself, and not why: when
// the next request would not fit, no hook may hold that up.
import type { Said } from "./said.ts";

/** Below this share there is clearly room to go on without a summary, also after a round of long results. */
const CLEAR = 0.75;

type Usage = Record<string, unknown>;

const sum = (usage: Usage, names: readonly string[]): number =>
  names.reduce((all, name) => all + (Number(usage[name]) || 0), 0);

export class RoomLeft {
  #asked: number | undefined;
  #answered = 0;

  hear({ event }: Said): void {
    if (event?.type === "message_start") {
      const { usage } = (event.message ?? {}) as { usage?: Usage };
      const asked = sum(usage ?? {}, [
        "input_tokens",
        "cache_read_input_tokens",
        "cache_creation_input_tokens",
      ]);
      this.#asked = asked > 0 ? asked : undefined;
      this.#answered = 0;
    }
    if (event?.type === "message_delta")
      this.#answered = sum((event.usage ?? {}) as Usage, ["output_tokens"]);
  }

  /** False also where nothing is known. */
  isClear(window: number): boolean {
    return (
      this.#asked !== undefined && this.#asked + this.#answered < window * CLEAR
    );
  }
}
