// What the owner set about studios, kept in their folder: which are switched on, and the extra folders to look in.

import { readFile, stat } from "node:fs/promises";
import { resolve } from "node:path";
import { z } from "zod";
import { RequestError } from "../shared/errors.ts";
import { writePrivateFile } from "../storage/home.ts";

const Stored = z.object({
  enabled: z.record(z.string(), z.boolean()).default({}),
  folders: z.array(z.string()).default([]),
});

export class StudioConfig {
  readonly #path: string;
  #stored: z.infer<typeof Stored>;

  private constructor(path: string, stored: z.infer<typeof Stored>) {
    this.#path = path;
    this.#stored = stored;
  }

  static async open(path: string): Promise<StudioConfig> {
    try {
      const text = await readFile(path, "utf8");
      return new StudioConfig(path, Stored.parse(JSON.parse(text)));
    } catch {
      return new StudioConfig(path, { enabled: {}, folders: [] });
    }
  }

  get folders(): string[] {
    return this.#stored.folders;
  }

  isOn(id: string): boolean {
    return this.#stored.enabled[id] === true;
  }

  async setOn(id: string, on: boolean): Promise<void> {
    const { [id]: _was, ...others } = this.#stored.enabled;
    await this.#save({
      ...this.#stored,
      enabled: on ? { ...others, [id]: true } : others,
    });
  }

  async setFolders(folders: readonly string[]): Promise<void> {
    const paths = [...new Set(folders.map((folder) => resolve(folder)))];
    for (const path of paths)
      if (!(await stat(path).catch(() => undefined))?.isDirectory())
        throw new RequestError(400, `${path} is not a folder on this machine.`);
    await this.#save({ ...this.#stored, folders: paths });
  }

  async #save(stored: z.infer<typeof Stored>): Promise<void> {
    this.#stored = stored;
    await writePrivateFile(this.#path, `${JSON.stringify(stored, null, 2)}\n`);
  }
}
