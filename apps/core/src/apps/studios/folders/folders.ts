// Where Core looks for studios, and which of those there the owner took off the list. Adding, forgetting and removing
// one never touches its files: only an add-on from a link goes aside when it is removed (add-ons.ts).

import { dirname, resolve } from "node:path";
import type { StudioAsks, StudioInfo } from "@workstation/protocol";
import { RequestError } from "../../../base/shared/errors.ts";
import type { Yeses } from "../../../base/storage/yeses.ts";
import type { AddOns } from "../add-ons/add-ons.ts";
import type { StudioConfig } from "../config.ts";
import { askedBy } from "../exchange/asks.ts";
import { readStudio } from "../manifest.ts";
import type { StudioSettings } from "../settings.ts";
import type { Look } from "./find.ts";

type Port = {
  /** The owner's studio folder, and the one used before, always looked in. */
  always: readonly string[];
  config: StudioConfig;
  settings: StudioSettings;
  yeses: Yeses;
  addOns: AddOns;
  /** What the last look found. */
  look: () => Look;
  /** Where a studio's code is; undefined when there is none of that id. */
  folderOf: (id: string) => string | undefined;
  enable: (id: string, on: boolean, agreed?: string) => Promise<StudioInfo>;
  scan: () => Promise<void>;
};

export class StudioFolders {
  readonly #port: Port;

  constructor(port: Port) {
    this.#port = port;
  }

  /** Every folder that is looked in, the first of them first. */
  get all(): string[] {
    return [...this.#port.always, ...this.#port.config.folders];
  }

  /** Sets the extra folders. A new one brings back what was removed from it. */
  async set(folders: readonly string[]): Promise<void> {
    const { always, config } = this.#port;
    const paths = folders.map((folder) => resolve(folder));
    const looked = [...always, ...paths];
    // A removed studio's own folder needs no place in the list when the one round it is looked in.
    const needless = paths.filter(
      (path) =>
        config.removed.includes(path) &&
        !config.folders.includes(path) &&
        looked.includes(dirname(path)),
    );
    await config.setFolders(paths);
    if (needless.length > 0)
      await config.setFolders(paths.filter((path) => !needless.includes(path)));
    await this.#port.scan();
  }

  /** What a folder kept elsewhere holds, which `add` would bring here. */
  async at(
    folder: string,
  ): Promise<{ id: string; name: string; asks?: StudioAsks | undefined }> {
    const found = await readStudio(folder);
    if (found?.manifest === undefined)
      throw new RequestError(
        400,
        found?.error ?? `${folder} is not a studio: it has no studio.json.`,
      );
    const { id, name } = found.manifest;
    this.#free(id);
    return { id, name, asks: askedBy(found.manifest, this.#port) };
  }

  /** Runs a studio from where it is: its folder stays there, a repository of its own if it is one. */
  async add(folder: string, agreed?: string): Promise<StudioInfo> {
    const { config } = this.#port;
    const { id } = await this.at(folder);
    await this.set([...config.folders, folder]);
    return this.#port.enable(id, true, agreed);
  }

  /** Forgets a studio kept elsewhere. Its folder and its data stay. */
  async forget(id: string): Promise<void> {
    const { config } = this.#port;
    const folder = this.#folderOf(id);
    if (!config.folders.includes(folder))
      throw new RequestError(
        400,
        `${id} is not kept elsewhere: it is in ${folder}. Switch it off instead, or the person removes it in Preferences, Studios & widgets.`,
      );
    await this.#port.enable(id, false);
    await this.set(config.folders.filter((one) => one !== folder));
  }

  /**
   * The owner takes a studio off the list. Its files, data, settings, project and their yes stay, and adding its folder
   * again brings it back. One from a link goes aside instead; gives where.
   */
  async remove(id: string): Promise<{ aside: string[] }> {
    const { addOns, config, enable, look } = this.#port;
    const folder = this.#folderOf(id);
    if (addOns.has(id)) return addOns.remove(id);
    await enable(id, false);
    await config.takeOff(id, folder);
    // Its own folder in the list would hold nothing now.
    const alone =
      (look().places.find((place) => place.folder === folder)?.studios ?? 0) <=
      1;
    await this.set(config.folders.filter((one) => one !== folder || !alone));
    return { aside: [] };
  }

  /** Throws when a studio of this id is listed. */
  #free(id: string): void {
    const there = this.#port.folderOf(id);
    if (there !== undefined)
      throw new RequestError(
        409,
        `There is already a studio ${id}, in ${there}.`,
      );
  }

  #folderOf(id: string): string {
    const folder = this.#port.folderOf(id);
    if (folder === undefined)
      throw new RequestError(404, `There is no studio ${id}.`);
    return folder;
  }
}
