// The connections that were ready at some time, by name. One of them that asks for a sign-in again has lost the one it
// had, and stays in the lists; one that was never ready is only on offer. No key is kept.
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

export class OnceReady {
  readonly #file: string;
  readonly #names: Set<string>;

  constructor(file: string) {
    this.#file = file;
    let names: string[] = [];
    try {
      names = JSON.parse(readFileSync(file, "utf8")) as string[];
    } catch {
      // None yet.
    }
    this.#names = new Set(names);
  }

  get names(): string[] {
    return [...this.#names];
  }

  has(name: string): boolean {
    return this.#names.has(name);
  }

  add(names: readonly string[]): void {
    const before = this.#names.size;
    for (const name of names) this.#names.add(name);
    if (this.#names.size !== before) this.#write();
  }

  forget(name: string): void {
    if (this.#names.delete(name)) this.#write();
  }

  #write(): void {
    mkdirSync(dirname(this.#file), { recursive: true, mode: 0o700 });
    writeFileSync(`${this.#file}.new`, JSON.stringify([...this.#names]), {
      mode: 0o600,
    });
    renameSync(`${this.#file}.new`, this.#file);
  }
}
