// The engines for sound, and dictation: sound in the body, and what was said back. Reading aloud is the
// other way round.
import {
  SaveEngine,
  SetBuiltInSpeech,
  SpeakText,
  UseEngine,
} from "@workstation/protocol";
import { RequestError } from "../../base/shared/errors.ts";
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
  on("PUT", "/api/media/built-in", async (c) => {
    await media.setBuiltIn((await c.body(SetBuiltInSpeech)).on);
    return media.info();
  });
  on("POST", "/api/media/built-in/test", async () => {
    await media.testBuiltIn(AbortSignal.timeout(3 * 60_000));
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
  on("POST", "/api/media/speak", async (c) => {
    const { text } = await c.body(SpeakText);
    const gone = new AbortController();
    c.res.once("close", () => gone.abort());
    const { data, type } = await media.speak(text, {
      signal: gone.signal,
      by: undefined,
    });
    return c.send(type, Buffer.from(data));
  });
}
