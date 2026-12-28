// The newest errors of one studio, for the person or agent working on it. Kept while Core runs.

import type { StudioProblem } from "@workstation/protocol";
import { failureOf } from "./process/wire.ts";

const KEEP = 20;
/** Enough of a stack to find the place; the rest is Node's. */
const STACK_LINES = 8;

export class Problems {
  #list: StudioProblem[] = [];

  /** Newest first. */
  get list(): readonly StudioProblem[] {
    return this.#list;
  }

  /** Records an error; the same one again only counts up. */
  add(kind: StudioProblem["kind"], what: string, error: unknown): void {
    const { message, stack } = failureOf(error);
    const said = `${what}: ${message}`;
    const same = this.#list.find(
      (item) => item.kind === kind && item.message === said,
    );
    this.#list = [
      {
        kind,
        message: said,
        at: Date.now(),
        times: (same?.times ?? 0) + 1,
        ...(stack === undefined
          ? {}
          : { stack: stack.split("\n").slice(0, STACK_LINES).join("\n") }),
      },
      ...this.#list.filter((item) => item !== same),
    ].slice(0, KEEP);
  }
}
