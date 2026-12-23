// What the owner agreed to on this computer, each with the mark of exactly what they saw (shared/fingerprint.ts). A change in
// the thing asks again, and a folder copied to another computer brings none of these along.
import { mkdir, readFile } from "node:fs/promises";
import { dirname } from "node:path";
import { writePrivateFile } from "./home.ts";

export type Agreed = "on" | "off" | "changed";

export class Yeses {
  readonly #file: string | undefined;
  #marks: Record<string, string> = {};
  #saving: Promise<void> = Promise.resolve();

  private constructor(file: string | undefined) {
    this.#file = file;
  }

  /** Kept in `file`, or in memory only without one. */
  static async open(file: string | undefined): Promise<Yeses> {
    const yeses = new Yeses(file);
    if (file !== undefined)
      yeses.#marks = await readFile(file, "utf8")
        .then((text) => JSON.parse(text) as Record<string, string>)
        .catch(() => ({}));
    return yeses;
  }

  state(key: string, mark: string): Agreed {
    const agreed = this.#marks[key];
    return agreed === undefined ? "off" : agreed === mark ? "on" : "changed";
  }

  /** A yes to `mark`, or the yes taken back. */
  set(key: string, mark: string | undefined): Promise<void> {
    const { [key]: _was, ...others } = this.#marks;
    this.#marks = mark === undefined ? others : { ...others, [key]: mark };
    const file = this.#file;
    if (file === undefined) return Promise.resolve();
    const text = `${JSON.stringify(this.#marks)}\n`;
    this.#saving = this.#saving
      .catch(() => {})
      .then(async () => {
        await mkdir(dirname(file), { recursive: true });
        await writePrivateFile(file, text);
      });
    return this.#saving;
  }
}
