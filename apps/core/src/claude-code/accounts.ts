// The Claude accounts the owner added besides the one their own `claude` has. Each is a configuration folder of Claude
// Code's own, which it signs in to and keeps the sign-in of. Workstation only makes the folder and says which one to use.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { keepKeysIn } from "../fence/guard.ts";

const LIST = "accounts.json";
const NAMES = "names.json";

export class ClaudeAccounts {
  readonly #root: string;
  #ids: string[];
  /** What the owner calls them, their own `claude`'s too, by ID. */
  #names: Record<string, string>;

  constructor(root: string) {
    this.#root = root;
    mkdirSync(root, { recursive: true, mode: 0o700 });
    // As with `~/.claude`: agents read what Claude Code puts down there, and change nothing.
    keepKeysIn(root);
    this.#ids = idsIn(join(root, LIST));
    this.#names = namesIn(join(root, NAMES));
  }

  list(): readonly string[] {
    return this.#ids;
  }

  /** The folder of one that is still there. */
  folder(id: string): string | undefined {
    return this.#ids.includes(id) ? join(this.#root, id) : undefined;
  }

  name(id: string): string | undefined {
    return this.#names[id];
  }

  /** An empty name takes it away. */
  rename(id: string, name: string): void {
    const { [id]: _, ...others } = this.#names;
    const names = name === "" ? others : { ...others, [id]: name };
    writeFileSync(join(this.#root, NAMES), JSON.stringify(names), {
      mode: 0o600,
    });
    this.#names = names;
  }

  /** Makes a folder for one more, which nobody is signed in to yet. */
  add(): string {
    // A removed one's folder stays, so its number is not given again. The owner's own account is the first.
    const taken = readdirSync(this.#root).map(Number).filter(Number.isInteger);
    const id = String(Math.max(1, ...taken) + 1);
    mkdirSync(join(this.#root, id), { mode: 0o700 });
    this.#write([...this.#ids, id]);
    return id;
  }

  /** Takes it off the list. Its folder stays: conversations that began there go on from what is saved in it. */
  remove(id: string): void {
    this.#write(this.#ids.filter((one) => one !== id));
    this.rename(id, "");
  }

  #write(ids: string[]): void {
    writeFileSync(join(this.#root, LIST), JSON.stringify(ids), { mode: 0o600 });
    this.#ids = ids;
  }
}

function idsIn(file: string): string[] {
  try {
    const ids = JSON.parse(readFileSync(file, "utf8")) as unknown;
    return Array.isArray(ids)
      ? ids.filter((id): id is string => /^\d+$/.test(String(id))).map(String)
      : [];
  } catch {
    return [];
  }
}

function namesIn(file: string): Record<string, string> {
  try {
    const names = JSON.parse(readFileSync(file, "utf8")) as object;
    return Object.fromEntries(
      Object.entries(names).filter(([, name]) => typeof name === "string"),
    );
  } catch {
    return {};
  }
}
