// Context keys: a flat set of values describing where the user is (what has focus, which panels are open, which
// studio), set by the parts of the page that own that state. `when` clauses read them.
import type { Context, ContextValue } from "./when.ts";

export class ContextKeys {
  #values: Record<string, ContextValue> = {};
  readonly #listeners = new Set<() => void>();

  set(key: string, value: ContextValue): void {
    if (this.#values[key] === value) return;
    this.#values = { ...this.#values, [key]: value };
    for (const listener of this.#listeners) listener();
  }

  delete(key: string): void {
    if (!(key in this.#values)) return;
    const { [key]: _gone, ...rest } = this.#values;
    this.#values = rest;
    for (const listener of this.#listeners) listener();
  }

  /** The current values; a new object after every change, so it can be compared by identity. */
  snapshot(): Context {
    return this.#values;
  }

  subscribe(listener: () => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }
}
