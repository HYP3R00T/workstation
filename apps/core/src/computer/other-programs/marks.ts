// How far each named reader got in the conversations of other programs. A mark moves only when the reader says that it is
// done with a piece, so one that was cut off gets the same piece again.
import { randomUUID } from "node:crypto";
import type { OtherProgram } from "@workstation/protocol/settings";
import type { Logger } from "../../base/logging/logger.ts";
import { writePrivateFile } from "../../base/storage/home.ts";
import { asRecord, readOrSetAside } from "../../base/storage/json-file.ts";

type Place = {
  /** Where it began: for a program that is added later. */
  from: number;
  marks: Partial<Record<OtherProgram, number>>;
  /** The piece it was given last. */
  given?: { piece: string; programs: OtherProgram[]; upTo: number };
};

/** A reader's place in one folder: apart from the one in all of them, or it would pass over the others' messages. */
export const placeIn = (reader: string, folder: string | undefined): string =>
  folder === undefined ? reader : `${reader} in ${folder}`;

export class Marks {
  readonly #path: string;
  readonly #places: Record<string, Place>;
  #writing: Promise<void> = Promise.resolve();

  constructor(path: string, log: Logger) {
    this.#path = path;
    this.#places = readOrSetAside(path, asRecord<Place>, log) ?? {};
  }

  /** Where a reader stands in each program; a new one starts at `from`. */
  of(
    reader: string,
    programs: readonly OtherProgram[],
    from: number,
  ): { marks: Map<OtherProgram, number>; known: boolean } {
    const place = this.#places[reader];
    return {
      known: place !== undefined,
      marks: new Map(
        programs.map((program) => [
          program,
          place?.marks[program] ?? place?.from ?? from,
        ]),
      ),
    };
  }

  /** Notes the piece a reader was given, and names it. */
  async give(
    reader: string,
    programs: OtherProgram[],
    { from, upTo }: { from: number; upTo: number },
  ): Promise<string> {
    const place = this.#places[reader] ?? { from, marks: {} };
    const piece = randomUUID().slice(0, 8);
    place.given = { piece, programs, upTo };
    this.#places[reader] = place;
    await this.#save();
    return piece;
  }

  /** A reader is done with a piece. False when that is not the one it was given last. */
  async done(reader: string, piece: string): Promise<boolean> {
    const place = Object.entries(this.#places).find(
      ([name, { given }]) =>
        given?.piece === piece &&
        (name === reader || name.startsWith(placeIn(reader, ""))),
    )?.[1];
    if (place?.given === undefined) return false;
    const { programs, upTo } = place.given;
    // One that was read further alone stays there.
    for (const program of programs)
      place.marks[program] = Math.max(place.marks[program] ?? upTo, upTo);
    delete place.given;
    await this.#save();
    return true;
  }

  #save(): Promise<void> {
    const text = `${JSON.stringify(this.#places, null, 2)}\n`;
    this.#writing = this.#writing
      .catch(() => {})
      .then(() => writePrivateFile(this.#path, text));
    return this.#writing;
  }
}
