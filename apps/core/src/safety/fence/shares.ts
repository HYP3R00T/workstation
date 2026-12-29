// What the owner, or Athena, set for one project or studio, in a file of the machine folder: how much is right depends on
// the computer. Whether it counts, and what all of them have together, is a setting (room.ts).
import { OwnLimit } from "@workstation/protocol";
import { z } from "zod";
import type { Logger } from "../../base/logging/logger.ts";
import { writePrivateFile } from "../../base/storage/home.ts";
import { readOrSetAside } from "../../base/storage/json-file.ts";

const Kept = z.object({
  projects: z.record(z.string(), OwnLimit).default({}),
  studios: z.record(z.string(), OwnLimit).default({}),
});

export type Kind = "project" | "studio";

export class Shares {
  readonly #path: string;
  readonly #kept: z.infer<typeof Kept>;
  #saving: Promise<void> = Promise.resolve();

  constructor(path: string, log: Logger) {
    this.#path = path;
    this.#kept = readOrSetAside(path, (value) => Kept.parse(value), log) ?? {
      projects: {},
      studios: {},
    };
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
      .then(() =>
        writePrivateFile(
          this.#path,
          `${JSON.stringify(this.#kept, null, 2)}\n`,
        ),
      );
    await this.#saving;
  }
}
