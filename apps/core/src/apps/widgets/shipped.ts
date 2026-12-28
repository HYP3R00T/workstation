// The widgets that come with Workstation. They are put into the owner's `widgets/` folder as files like any other, so an
// agent changes one as it changes its own. A new Workstation brings newer ones: a file nobody changed is brought up to
// date, and a changed one is kept, with word that a newer one came and a way back to it.
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import { sha256 } from "../../base/shared/fingerprint.ts";
import { writePrivateFile } from "../../base/storage/home.ts";
import { readOpen } from "../../safety/fence/guard.ts";

const FROM = fileURLToPath(new URL("shipped", import.meta.url));
/** In the folder: which text of Workstation's each widget's file was last written from. No `.json`, as git would leave it
 * out. */
const RECORD = ".shipped";

/** The mark of one the owner deleted while widgets were HTML files, so that it stays away. Those files stay where they
 * are: the version before this one, which an update can go back to, reads them. */
const deletedBefore = async (
  folder: string,
  name: string,
  written: Readonly<Record<string, string>>,
): Promise<string | undefined> =>
  name in written && (await readdir(folder)).includes(`${name}.html`) === false
    ? written[name]
    : undefined;

export class ShippedWidgets {
  readonly #folder: string;
  readonly #texts: ReadonlyMap<string, string>;
  #written: Record<string, string>;

  private constructor(
    folder: string,
    texts: ReadonlyMap<string, string>,
    written: Record<string, string>,
  ) {
    this.#folder = folder;
    this.#texts = texts;
    this.#written = written;
  }

  /** Puts in what is new and brings up to date what nobody changed. One the owner deleted stays away. */
  static async settle(folder: string, from = FROM): Promise<ShippedWidgets> {
    const texts = new Map<string, string>();
    for (const file of (await readdir(from)).filter((name) =>
      name.endsWith(".astro"),
    ))
      texts.set(file.slice(0, -6), await readFile(join(from, file), "utf8"));
    const written = await readOpen(join(folder, RECORD))
      .then((text) => z.record(z.string(), z.string()).parse(JSON.parse(text)))
      .catch((): Record<string, string> => ({}));
    const shipped = new ShippedWidgets(folder, texts, written);
    for (const [name, text] of texts) {
      const now = await readOpen(shipped.#path(name)).catch(() => undefined);
      const was =
        written[`${name}.astro`] ??
        (await deletedBefore(folder, name, written));
      if (now === undefined ? was === undefined : sha256(now) === was)
        await writePrivateFile(shipped.#path(name), text);
      else if (now !== text) continue;
      shipped.#written = {
        ...shipped.#written,
        [`${name}.astro`]: sha256(text),
      };
    }
    if (JSON.stringify(shipped.#written) !== JSON.stringify(written))
      await shipped.#save();
    return shipped;
  }

  has(name: string): boolean {
    return this.#texts.has(name);
  }

  /** How a widget's file stands to Workstation's own, or undefined for one that is not Workstation's. */
  of(
    name: string,
    text: string,
  ): { changed: boolean; newer: boolean } | undefined {
    const mine = this.#texts.get(name);
    if (mine === undefined) return undefined;
    const changed = text !== mine;
    return {
      changed,
      newer: changed && this.#written[`${name}.astro`] !== sha256(mine),
    };
  }

  /** Puts Workstation's own back. What was there is kept beside it as `<name>.changed.astro`, which is no widget. */
  async original(name: string): Promise<void> {
    const text = this.#texts.get(name);
    if (text === undefined)
      throw new Error("It did not come with Workstation.");
    const path = this.#path(name);
    const now = await readOpen(path).catch(() => undefined);
    if (now !== undefined && now !== text)
      await writePrivateFile(this.#path(`${name}.changed`), now);
    await writePrivateFile(path, text);
    this.#written = { ...this.#written, [`${name}.astro`]: sha256(text) };
    await this.#save();
  }

  #path(name: string): string {
    return join(this.#folder, `${name}.astro`);
  }

  #save(): Promise<void> {
    return writePrivateFile(
      join(this.#folder, RECORD),
      `${JSON.stringify(this.#written, null, 2)}\n`,
    );
  }
}
