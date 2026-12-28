// Undo inside a studio's process: every call that may change its data is a step, and what it changed in the database,
// the JSON storage or by a way of its own is kept, newest hundred steps, until the process ends. Taking a step back is
// itself a step, so it can be done again.
import { AsyncLocalStorage } from "node:async_hooks";

const KEPT = 100;

/** Takes back one change; what it returns, if anything, does it again. */
export type Back =
  | (() => void)
  | (() => Promise<void>)
  | (() => Back | undefined | Promise<Back | undefined>);

export type Step = {
  id: number;
  label: string;
  by: "person" | "agent" | "studio";
  /** How to take back what it changed, in the order it was changed. */
  back: Back[];
  /** This step took another back. */
  took?: Step;
  undone?: boolean;
};

export class Steps {
  readonly #now = new AsyncLocalStorage<Step>();
  #kept: Step[] = [];
  #last = 0;

  /** The step the running code is part of; undefined for work the studio does by itself, which is not taken back. */
  get now(): Step | undefined {
    return this.#now.getStore();
  }

  /** Runs `work` as no part of the step it was started in. */
  apart<T>(work: () => T): T {
    return this.#now.exit(work);
  }

  /** When something was last changed that can still be taken back; 0 when never. */
  changedAt = 0;

  /** The oldest step that can still be taken back. */
  get oldest(): number {
    return this.#kept[0]?.id ?? this.#last;
  }

  /** Runs `work` as a step; answers with the step when it changed something. */
  async during<T>(
    about: Pick<Step, "label" | "by" | "took">,
    work: () => T | Promise<T>,
  ): Promise<{ value: T; step?: Step }> {
    const step: Step = { ...about, id: ++this.#last, back: [] };
    try {
      const value = await this.#now.run(step, work);
      return step.back.length === 0 ? { value } : { value, step };
    } finally {
      // Also what it changed before it failed.
      if (step.back.length > 0) {
        this.#kept = [...this.#kept, step].slice(-KEPT);
        this.changedAt = Date.now();
      }
    }
  }

  /**
   * Takes back the step `id`, or the newest one; with `redo`, the newest thing taken back is done again. The answer has
   * no step when there is no way to go the other way again.
   */
  async undo({
    id,
    redo = false,
  }: {
    id?: number;
    redo?: boolean;
  }): Promise<{ step?: Step; label: string } | undefined> {
    const step = this.#kept.findLast((item) =>
      id === undefined
        ? item.undone !== true && (item.took !== undefined) === redo
        : item.id === id,
    );
    if (step === undefined || step.undone === true) return undefined;
    const { took } = step;
    const done = await this.during(
      { label: step.label, by: step.by, ...(took ? {} : { took: step }) },
      async () => {
        for (const back of step.back.toReversed()) {
          const again = await back();
          if (typeof again === "function") this.now?.back.push(again);
        }
      },
    );
    step.undone = true;
    return {
      label: step.label,
      ...(done.step === undefined ? {} : { step: done.step }),
    };
  }
}
