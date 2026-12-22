// What the owner set about studios, kept in their folder: which are switched on, the extra folders to look in, and which
// conversation each one an agent made came from.

import { readFile, stat } from "node:fs/promises";
import { resolve } from "node:path";
import type { StudioManifest } from "@workstation/studio-api";
import { z } from "zod";
import { RequestError } from "../shared/errors.ts";
import { writePrivateFile } from "../storage/home.ts";

const Stored = z.object({
  enabled: z.record(z.string(), z.boolean()).default({}),
  folders: z.array(z.string()).default([]),
  madeIn: z.record(z.string(), z.number()).default({}),
  settings: z
    .record(
      z.string(),
      z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])),
    )
    .default({}),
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
      return new StudioConfig(path, Stored.parse({}));
    }
  }

  get folders(): string[] {
    return this.#stored.folders;
  }

  isOn({ id, on }: Pick<StudioManifest, "id" | "on">): boolean {
    return this.#stored.enabled[id] ?? on === true;
  }

  async setOn(id: string, on: boolean): Promise<void> {
    await this.#save({
      ...this.#stored,
      enabled: { ...this.#stored.enabled, [id]: on },
    });
  }

  /** The conversation an agent made the studio in, if one did. */
  madeIn(id: string): number | undefined {
    return this.#stored.madeIn[id];
  }

  async setMadeIn(id: string, conversationId: number): Promise<void> {
    await this.#save({
      ...this.#stored,
      madeIn: { ...this.#stored.madeIn, [id]: conversationId },
    });
  }

  /** What was set of a studio's settings, by key; its secrets are not here. */
  settings(id: string): Record<string, string | number | boolean> {
    return this.#stored.settings[id] ?? {};
  }

  async setSettings(
    id: string,
    values: Record<string, string | number | boolean>,
  ): Promise<void> {
    const { [id]: _was, ...others } = this.#stored.settings;
    await this.#save({
      ...this.#stored,
      settings:
        Object.keys(values).length === 0 ? others : { ...others, [id]: values },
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
