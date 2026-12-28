// Widgets' files compiled, in a program of its own (compiler.ts) that ends when it is done: a page asks for one when it
// shows it. Those asked for together, as when Home opens, are compiled together, and each stays known until its file
// changes.
import { type Answer, askProgram } from "../../base/shared/ask-program.ts";

/** A script for the page (page.ts), and its styles. */
export type Compiled = { code: string; css: string };

/** A Home opens with about ten, whose requests come one after another. */
const TOGETHER_MS = 20;

type Waiting = {
  source: string;
  done: (made: Compiled) => void;
  fail: (error: unknown) => void;
};

export class CompiledWidgets {
  /** By the widget's name, for the text it has now. */
  readonly #known = new Map<
    string,
    { source: string; made: Promise<Compiled> }
  >();
  #waiting: Waiting[] = [];

  /** Throws with what is wrong with its code. */
  of(name: string, source: string): Promise<Compiled> {
    const known = this.#known.get(name);
    if (known?.source === source) return known.made;
    const made = new Promise<Compiled>((done, fail) => {
      if (this.#waiting.length === 0)
        setTimeout(() => void this.#compile(), TOGETHER_MS);
      this.#waiting.push({ source, done, fail });
    });
    this.#known.set(name, { source, made });
    return made;
  }

  /** Forgets those that are gone. */
  keep(there: ReadonlyMap<string, unknown>): void {
    for (const name of this.#known.keys())
      if (!there.has(name)) this.#known.delete(name);
  }

  async #compile(): Promise<void> {
    const waiting = this.#waiting;
    this.#waiting = [];
    try {
      const all = await askProgram<Answer<Compiled>[]>(
        new URL("./compiler.ts", import.meta.url),
        waiting.map(({ source }) => source),
      );
      for (const [at, { done, fail }] of waiting.entries()) {
        const answer = all[at];
        if (answer !== undefined && "made" in answer) done(answer.made);
        else fail(new Error(answer?.error ?? "It was not compiled."));
      }
    } catch (error) {
      for (const { source, fail } of waiting) {
        // Not its own fault: the next one to ask tries again.
        for (const [name, known] of this.#known)
          if (known.source === source) this.#known.delete(name);
        fail(error);
      }
    }
  }
}
