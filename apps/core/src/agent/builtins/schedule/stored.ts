// The schedules on disk: how one is kept, and what everyone else sees of it.
import { Schedule } from "@workstation/protocol";
import { z } from "zod";
import type { Logger } from "../../../base/logging/logger.ts";
import { writePrivateFile } from "../../../base/storage/home.ts";
import { readOrSetAside } from "../../../base/storage/json-file.ts";
import { isEvent } from "./events.ts";

/** A schedule as it is kept: with what an event rule has seen. */
export const Stored = Schedule.extend({ seen: z.array(z.string()).optional() });

export type Stored = z.infer<typeof Stored>;

/** What everyone else sees of it. */
export function shown({ seen: _seen, ...item }: Stored): Schedule {
  // An event has no time of its own; the next look is Core's business.
  if (isEvent(item.when)) delete item.nextAt;
  return item;
}

const File = z.object({ schedules: z.array(z.unknown()) });

export class ScheduleFile {
  readonly #path: string;
  readonly #log: Logger;
  /** Of a newer version: kept as they are, for when it is back. */
  #unread: unknown[] = [];
  #saving: Promise<void> = Promise.resolve();

  constructor(path: string, log: Logger) {
    this.#path = path;
    this.#log = log;
  }

  read(): Stored[] {
    const file = readOrSetAside(
      this.#path,
      (value) => File.parse(value),
      this.#log,
    );
    const items: Stored[] = [];
    // A record that does not read here is left alone.
    for (const raw of file?.schedules ?? []) {
      const parsed = Stored.safeParse(raw);
      if (parsed.success) items.push(parsed.data);
      else {
        this.#unread.push(raw);
        this.#log.warn("left a schedule alone that could not be read");
      }
    }
    return items;
  }

  /**
   * Writes the file, one write at a time: a change and a timer's run can both save at once, and two writes through the
   * same temporary file would trip over each other. Each write takes the schedules as they are when its turn comes.
   */
  save(items: () => readonly Stored[]): Promise<void> {
    const write = this.#saving
      .catch(() => {})
      .then(() =>
        writePrivateFile(
          this.#path,
          `${JSON.stringify({ schedules: [...items(), ...this.#unread] }, null, 2)}\n`,
        ),
      );
    this.#saving = write;
    return write;
  }
}
