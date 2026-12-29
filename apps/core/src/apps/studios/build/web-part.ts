// A studio's web part as Core has it: the bundle the app loads and its styles. A build that fails keeps the last good
// bundle and says why.
import type { StudioManifest } from "@workstation/studio-api";
import type { Logger } from "../../../base/logging/logger.ts";
import { messageOf, RequestError } from "../../../base/shared/errors.ts";
import type { Problems } from "../problems.ts";
import { built } from "./builds.ts";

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
      const { code, css, notes } = await built({
        ...{ what: "web", id, folder },
        input: web,
      });
      this.code = code;
      this.css = css;
      for (const note of notes)
        problems.add("build", "Its page may not work whole", new Error(note));
      this.#builds += 1;
      this.version = this.#builds;
      this.error = undefined;
    } catch (error) {
      this.error = `Its screens did not build: ${messageOf(error)}`;
      problems.add("build", "Its screens did not build", error);
      log.warn(`studio ${id} screens did not build`, { error });
    }
  }

  /** What the app loads. */
  bundle(): { code: string; css: string } {
    const { code, css, error } = this;
    if (code === undefined)
      throw new RequestError(404, error ?? "It has no screens built.");
    return { code, css };
  }

  drop(): void {
    this.code = undefined;
    this.css = "";
    this.version = undefined;
    this.error = undefined;
  }
}
