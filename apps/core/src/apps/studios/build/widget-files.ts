// The widgets a studio brings as files: one with a `file` in studio.json is an Astro component, made and shown like the
// owner's own (apps/widgets/compiled.ts, apps/widgets/page.ts). It needs no web part, and does not keep the studio awake.
import { realpath } from "node:fs/promises";
import { join, normalize } from "node:path";
import type { StudioManifest } from "@workstation/studio-api";
import { messageOf, RequestError } from "../../../base/shared/errors.ts";
import { readOpen, within } from "../../../safety/fence/guard.ts";
import { CompiledWidgets } from "../../widgets/compiled.ts";
import { widgetPage } from "../../widgets/page.ts";
import type { Problems } from "../problems.ts";

type Of = {
  readonly manifest: StudioManifest;
  readonly folder: string;
  readonly enabled: boolean;
  readonly problems: Problems;
};

export class WidgetFiles {
  readonly #studio: Of;
  readonly #compiled = new CompiledWidgets();
  /** Another whenever one of the files may have changed: the app then asks for the page again. */
  version = Date.now();

  constructor(studio: Of) {
    this.#studio = studio;
  }

  has(path: string): boolean {
    return (this.#studio.manifest.widgets ?? []).some(
      ({ file }) => file !== undefined && normalize(file) === normalize(path),
    );
  }

  changed(): void {
    this.version = Math.max(Date.now(), this.version + 1);
  }

  /** The page of one; where its code is wrong, a page that says so. */
  async page(id: string, dark: boolean): Promise<string> {
    const { manifest, folder, enabled, problems } = this.#studio;
    const file = manifest.widgets?.find((one) => one.id === id)?.file;
    if (!enabled || file === undefined)
      throw new RequestError(404, "No such widget.");
    try {
      const path = await realpath(join(folder, file));
      if (!within(path, await realpath(folder)))
        throw new Error(`${file} is outside the studio's folder.`);
      const made = await this.#compiled.of(id, await readOpen(path));
      return widgetPage(made, dark);
    } catch (error) {
      problems.add("build", `The widget ${id} is wrong`, error);
      const why = JSON.stringify(`This widget is wrong: ${messageOf(error)}`);
      return widgetPage(
        { code: `document.body.textContent = ${why};`, css: "" },
        dark,
      );
    }
  }
}
