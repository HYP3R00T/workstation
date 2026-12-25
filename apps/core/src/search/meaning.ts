// Finding by meaning, on this computer: a small table of word pieces, each with a vector, from which a text's vector is
// the average (a "static" model, as Model2Vec makes them). It needs no package and no graphics card, and reads English.
// The table is not part of Workstation: the owner gets it with a switch in Preferences, Conversations (model.ts).
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

export const TABLE = "model.safetensors";
export const PIECES = "tokenizer.json";

/** How much of a long text one vector stands for: the average of more says little. */
const PART_CHARS = 700;
const MOST_PARTS = 24;

type Model = {
  pieces: ReadonlyMap<string, number>;
  table: Float32Array;
  size: number;
};

/** The one tensor of a safetensors file: rows of 32-bit numbers. */
function tableOf(file: Buffer): { table: Float32Array; size: number } {
  const head = Number(file.readBigUInt64LE(0));
  const tensors = JSON.parse(file.toString("utf8", 8, 8 + head)) as Record<
    string,
    { dtype: string; shape: number[]; data_offsets: [number, number] }
  >;
  const found = tensors.embeddings;
  if (found?.dtype !== "F32" || found.shape.length !== 2)
    throw new Error("The model is not of the kind this reads.");
  const [from, to] = found.data_offsets.map((at) => at + 8 + head) as [
    number,
    number,
  ];
  // A copy, as the numbers must start on a multiple of four.
  const bytes = new Uint8Array(file.subarray(from, to));
  return {
    table: new Float32Array(bytes.buffer),
    size: found.shape[1] as number,
  };
}

/** A text as word pieces, the way BERT's uncased models cut it; what is in no piece is left out. */
export function piecesOf(
  text: string,
  pieces: ReadonlyMap<string, number>,
): number[] {
  const words =
    text
      .toLowerCase()
      .normalize("NFD")
      .replace(/\p{Mn}/gu, "")
      .match(/[\p{P}\p{S}]|\p{Script=Han}|[^\s\p{P}\p{S}\p{Script=Han}]+/gu) ??
    [];
  const found: number[] = [];
  for (const word of words) {
    if (word.length > 100) continue;
    const own: number[] = [];
    for (let at = 0; at < word.length; ) {
      let to = word.length;
      let id: number | undefined;
      for (; to > at; to--) {
        id = pieces.get(`${at === 0 ? "" : "##"}${word.slice(at, to)}`);
        if (id !== undefined) break;
      }
      if (id === undefined) {
        own.length = 0;
        break;
      }
      own.push(id);
      at = to;
    }
    found.push(...own);
  }
  return found;
}

/** A text in parts, cut at paragraphs and lines where that is possible. */
export function partsOf(text: string): string[] {
  const parts: string[] = [];
  let part = "";
  for (const line of text.split(/\n+/)) {
    if (part !== "" && part.length + line.length > PART_CHARS) {
      parts.push(part);
      part = "";
    }
    part += `${line.slice(0, PART_CHARS * 4)}\n`;
    if (parts.length >= MOST_PARTS) return parts;
  }
  return part.trim() === "" ? parts : [...parts, part];
}

export class Meaning {
  readonly #folder: string;
  #model: Promise<Model> | undefined;

  constructor(folder: string) {
    this.#folder = folder;
  }

  /** Whether its table is on this computer. */
  get there(): boolean {
    return [TABLE, PIECES].every((name) =>
      existsSync(join(this.#folder, name)),
    );
  }

  /** Lets go of the table, which was taken away or replaced. */
  forget(): void {
    this.#model = undefined;
  }

  #read(): Promise<Model> {
    this.#model ??= (async () => {
      const { model } = JSON.parse(
        await readFile(join(this.#folder, PIECES), "utf8"),
      ) as { model: { vocab: Record<string, number> } };
      return {
        pieces: new Map(Object.entries(model.vocab)),
        ...tableOf(await readFile(join(this.#folder, TABLE))),
      };
    })();
    this.#model.catch(() => this.forget());
    return this.#model;
  }

  /** What a text is about, as numbers from -127 to 127; undefined for one with no known word. */
  async of(text: string): Promise<Int8Array | undefined> {
    const { pieces, table, size } = await this.#read();
    const sum = new Float64Array(size);
    for (const id of piecesOf(text, pieces))
      for (let at = 0; at < size; at++)
        sum[at] = (sum[at] ?? 0) + (table[id * size + at] ?? 0);
    const length = Math.hypot(...sum);
    return length === 0
      ? undefined
      : Int8Array.from(sum, (value) => Math.round((value / length) * 127));
  }
}

/** How near two texts are, 1 for the same. */
export function nearness(a: Int8Array, b: Int8Array): number {
  let sum = 0;
  for (let at = 0; at < a.length; at++) sum += (a[at] ?? 0) * (b[at] ?? 0);
  return sum / (127 * 127);
}
