// The prompts the owner saved, one file each: `settings/prompts/<name>.md` in their folder, the whole file the text. They
// are with the settings because agents only read those: what the owner sends from here is taken as their own word.
import { mkdir, readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import {
  promptName,
  type SavedPrompts,
  type SavePrompt,
} from "@workstation/protocol";
import { RequestError } from "../shared/errors.ts";
import { removeFile, writePrivateFile } from "../storage/home.ts";

export class PromptShelf {
  readonly #folder: string;

  constructor(folder: string) {
    this.#folder = folder;
  }

  async list(): Promise<SavedPrompts> {
    const names = await this.#names();
    const prompts = await Promise.all(
      names.map(async (name) => ({
        name,
        text: (await readFile(this.#path(name), "utf8")).trim(),
      })),
    );
    return { prompts };
  }

  async save({ name, text, was }: SavePrompt): Promise<SavedPrompts> {
    const wanted = promptName(name);
    if (wanted === "")
      throw new RequestError(400, "A name needs letters or digits.");
    const names = await this.#names();
    if (was !== undefined && !names.includes(was))
      throw new RequestError(404, `There is no prompt "${was}".`);
    if (wanted !== was && names.includes(wanted))
      throw new RequestError(409, `There is already a prompt "${wanted}".`);
    await mkdir(this.#folder, { recursive: true, mode: 0o700 });
    await writePrivateFile(this.#path(wanted), `${text}\n`);
    if (was !== undefined && was !== wanted) await removeFile(this.#path(was));
    return this.list();
  }

  async remove(name: string): Promise<SavedPrompts> {
    if (!(await this.#names()).includes(name))
      throw new RequestError(404, `There is no prompt "${name}".`);
    await removeFile(this.#path(name));
    return this.list();
  }

  #path(name: string): string {
    return join(this.#folder, `${name}.md`);
  }

  /** Only names that can be typed after `/`, so no other file is read, changed or removed. */
  async #names(): Promise<string[]> {
    const entries = await readdir(this.#folder, { withFileTypes: true }).catch(
      () => [],
    );
    return entries
      .filter((entry) => entry.isFile() && entry.name.endsWith(".md"))
      .map((entry) => entry.name.slice(0, -3))
      .filter((name) => name !== "" && name === promptName(name))
      .sort();
  }
}
