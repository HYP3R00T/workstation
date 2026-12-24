// A frame with an origin of its own has no storage, and reading it throws. What is kept here is gone with the frame: a
// studio keeps what matters in its database.
class Kept implements Storage {
  readonly #items = new Map<string, string>();
  get length(): number {
    return this.#items.size;
  }
  clear(): void {
    this.#items.clear();
  }
  getItem(key: string): string | null {
    return this.#items.get(key) ?? null;
  }
  key(index: number): string | null {
    return [...this.#items.keys()][index] ?? null;
  }
  removeItem(key: string): void {
    this.#items.delete(key);
  }
  setItem(key: string, value: string): void {
    this.#items.set(key, String(value));
  }
}

for (const name of ["localStorage", "sessionStorage"])
  Object.defineProperty(window, name, { value: new Kept() });
