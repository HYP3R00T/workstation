// What the owner set about studios, kept in their folder: which are switched on, the extra folders to look in, and which
// conversation each one an agent made came from.

import { copyFile, readFile, stat } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { z } from "zod";
import { RequestError } from "../shared/errors.ts";
import { given } from "../shared/given.ts";
import { writePrivateFile } from "../storage/home.ts";
import type { Source } from "./link.ts";

/** What a newer version keeps there stays, for when it is back. */
const Stored = z.looseObject({
  enabled: z.record(z.string(), z.boolean()).default({}),
  folders: z.array(z.string()).default([]),
  /** The folders of studios they took off the list, which stay where they are. */
  removed: z.array(z.string()).default([]),
  madeIn: z.record(z.string(), z.number()).default({}),
  settings: z
    .record(
      z.string(),
      z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])),
    )
    .default({}),
  /** Those that came from a link: where from, and what it was then. */
  installed: z
    .record(
      z.string(),
      z.looseObject({
        url: z.string(),
        ref: z.string().optional(),
        path: z.string().optional(),
        signIn: z.literal(true).optional(),
        commit: z.string(),
        tree: z.string(),
      }),
    )
    .default({}),
  /** The repositories with add-ons they keep a list of, each a link as they gave it. */
  repositories: z.array(z.string()).default([]),
});

type Installed = Source & { commit: string; tree: string };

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
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT")
        await copyFile(path, `${path}.unread`);
      return new StudioConfig(path, Stored.parse({}));
    }
  }

  get folders(): string[] {
    return this.#stored.folders;
  }

  get removed(): string[] {
    return this.#stored.removed;
  }

  /** Takes the studio in `folder` off the list, and off. What was set of it stays, for when it is back. */
  async takeOff(id: string, folder: string): Promise<void> {
    const { [id]: _was, ...madeIn } = this.#stored.madeIn;
    await this.#save({
      ...this.#stored,
      enabled: { ...this.#stored.enabled, [id]: false },
      madeIn,
      removed: [...new Set([...this.#stored.removed, folder])],
    });
  }

  async putBack(folder: string): Promise<void> {
    if (!this.#stored.removed.includes(folder)) return;
    await this.#save({
      ...this.#stored,
      removed: this.#stored.removed.filter((one) => one !== folder),
    });
  }

  isOn(id: string): boolean {
    return this.#stored.enabled[id] === true;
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

  installed(id: string): Installed | undefined {
    const from = this.#stored.installed[id];
    return from === undefined
      ? undefined
      : ({
          ...from,
          ...given({ ref: from.ref, path: from.path, signIn: from.signIn }),
        } as Installed);
  }

  async setInstalled(id: string, from: Installed): Promise<void> {
    await this.#save({
      ...this.#stored,
      installed: { ...this.#stored.installed, [id]: from },
    });
  }

  /** Everything set about a studio that is gone. */
  async forget(id: string): Promise<void> {
    const without = <T>({ [id]: _gone, ...others }: Record<string, T>) =>
      others;
    await this.#save({
      ...this.#stored,
      enabled: without(this.#stored.enabled),
      madeIn: without(this.#stored.madeIn),
      settings: without(this.#stored.settings),
      installed: without(this.#stored.installed),
    });
  }

  get repositories(): readonly string[] {
    return this.#stored.repositories;
  }

  async setRepositories(repositories: string[]): Promise<void> {
    await this.#save({ ...this.#stored, repositories });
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

  /** A studio that was removed is back when its own folder is added, or the one round it. */
  async setFolders(folders: readonly string[]): Promise<void> {
    const paths = [...new Set(folders.map((folder) => resolve(folder)))];
    const fresh = paths.filter((path) => !this.#stored.folders.includes(path));
    for (const path of fresh)
      if (!(await stat(path).catch(() => undefined))?.isDirectory())
        throw new RequestError(400, `${path} is not a folder on this machine.`);
    await this.#save({
      ...this.#stored,
      folders: paths,
      removed: this.#stored.removed.filter(
        (path) => !fresh.includes(path) && !fresh.includes(dirname(path)),
      ),
    });
  }

  async #save(stored: z.infer<typeof Stored>): Promise<void> {
    this.#stored = stored;
    await writePrivateFile(this.#path, `${JSON.stringify(stored, null, 2)}\n`);
  }
}
