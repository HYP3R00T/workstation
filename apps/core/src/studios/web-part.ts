// A studio's web part as Core has it: the bundle the app loads and its styles. A build that fails keeps the last good
// bundle and says why.
import type { StudioManifest } from "@workstation/studio-api";
import type { Logger } from "../logging/logger.ts";
import { messageOf } from "../shared/errors.ts";
import { buildPage, buildWeb, isPage } from "./build.ts";
import type { Problems } from "./problems.ts";
import { studioStyles, webFolder } from "./styles.ts";

export class WebPart {
  code: string | undefined;
  /** The Tailwind classes it uses, and its own CSS. */
  css = "";
  /** The build it is, counted up: the app loads it again when it changes. */
  version: number | undefined;
  error: string | undefined;
  #builds = 0;

  async build(
    { id, web }: StudioManifest,
    folder: string,
    problems: Problems,
    log: Logger,
  ): Promise<void> {
    if (web === undefined) return;
    try {
      if (isPage(web)) {
        const { code, notes } = await buildPage(id, folder, web);
        this.css = "";
        this.code = code;
        for (const note of notes)
          problems.add("build", "Its page may not work whole", new Error(note));
      } else {
        const code = await buildWeb(id, folder, web);
        this.css = await studioStyles(webFolder(folder, web));
        this.code = code;
      }
      this.#builds += 1;
      this.version = this.#builds;
      this.error = undefined;
    } catch (error) {
      this.error = `Its screens did not build: ${messageOf(error)}`;
      problems.add("build", "Its screens did not build", error);
      log.warn(`studio ${id} screens did not build`, { error });
    }
  }

  drop(): void {
    this.code = undefined;
    this.css = "";
    this.version = undefined;
    this.error = undefined;
  }
}
