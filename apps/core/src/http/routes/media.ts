// The engines for sound, and dictation: sound in the body, and what was said back.
import { SaveEngine, UseEngine } from "@workstation/protocol";
import { RequestError } from "../../shared/errors.ts";
import type { Api } from "../router.ts";

/** Half an hour of what the message box records. */
const MOST_SOUND = 64 * 1024 * 1024;

export function mediaRoutes({ on, options: { media } }: Api): void {
  on("GET", "/api/media", () => media.info());
  on("PUT", "/api/media/using", async (c) => {
    const { job, engine } = await c.body(UseEngine);
    await media.use(job, engine);
    return media.info();
  });
  on("PUT", "/api/media/engines/:id", async (c, id) => {
    await media.save(id, await c.body(SaveEngine));
    return media.info();
  });
  on("DELETE", "/api/media/engines/:id", async (_, id) => {
    await media.remove(id);
    return media.info();
  });
  on("POST", "/api/media/hear", async (c) => {
    const type = c.req.headers["content-type"] ?? "";
    if (!type.startsWith("audio/"))
      throw new RequestError(415, "Send sound, such as audio/wav.");
    const data = await c.bytes(MOST_SOUND);
    const gone = new AbortController();
    c.res.once("close", () => gone.abort());
    const { text } = await media.hear(
      { data, type },
      { signal: gone.signal, by: undefined },
    );
    return { text };
  });
}
