// What the owner, or Athena, set for one project or studio, in a file of the machine folder: how much is right depends on
// the computer. Whether it counts, and what all of them have together, is a setting (room.ts).
import { readFileSync } from "node:fs";
import { OwnLimit } from "@workstation/protocol";
import { z } from "zod";

const Kept = z.object({
  projects: z.record(z.string(), OwnLimit).default({}),
  studios: z.record(z.string(), OwnLimit).default({}),
});

export type Kind = "project" | "studio";

export class Shares {
  readonly #save: (text: string) => Promise<void>;
  readonly #kept: z.infer<typeof Kept>;
  #saving: Promise<void> = Promise.resolve();

  /** `save` writes the file at `path`. */
  constructor(path: string, save: (text: string) => Promise<void>) {
    this.#save = save;
    try {
      this.#kept = Kept.parse(JSON.parse(readFileSync(path, "utf8")));
    } catch {
      this.#kept = { projects: {}, studios: {} };
    }
  }

  of(kind: Kind, id: string): OwnLimit | undefined {
    return this.#kept[`${kind}s`][id];
  }

  all(kind: Kind): [id: string, limit: OwnLimit][] {
    return Object.entries(this.#kept[`${kind}s`]);
  }

  /** One with neither number has no limit of its own any more. */
  async set(kind: Kind, id: string, limit: OwnLimit): Promise<void> {
    const list = this.#kept[`${kind}s`];
    if (limit.memory === undefined && limit.threads === undefined)
      delete list[id];
    else list[id] = limit;
    this.#saving = this.#saving
      .catch(() => {})
      .then(() => this.#save(`${JSON.stringify(this.#kept, null, 2)}\n`));
    await this.#saving;
  }
}
