// The person's models for a studio's Core part, as Core asks them for itself. What they spend counts under its name.
import type { ConversationHost } from "../../../conversation/host.ts";
import type { Media } from "../../../models/media/media.ts";
import type { CoreSide } from "./wire.ts";

const MOST_TOKENS = 16_000;
const MOST_TEXT = 400_000;
const ASK_MS = 5 * 60_000;

const fits = (text: string): string => {
  if (text.length > MOST_TEXT)
    throw new Error(`That is too much text at once: ${MOST_TEXT} letters fit.`);
  return text;
};

export const studioModels = (
  conversations: ConversationHost,
  media: Media,
  name: string,
): Pick<CoreSide, "ask" | "decide" | "hear" | "speak"> => ({
  ask: ({ prompt, system = "", maxTokens = 2000 }) =>
    conversations.background.askBackground(
      { studio: name },
      undefined,
      system,
      fits(prompt),
      { maxTokens: Math.min(maxTokens, MOST_TOKENS), timeout: ASK_MS },
    ),
  decide: async ({ about, questions }) => {
    const said = await conversations.background.decide(
      undefined,
      { about: fits(about), questions, signal: AbortSignal.timeout(ASK_MS) },
      { studio: name },
    );
    if ("error" in said) throw new Error(said.error);
    return said.answers;
  },
  hear: async ({ sound, type, language }) => {
    const { text, turns } = await media.hear(
      { data: Buffer.from(sound, "base64"), type },
      { language, by: { studio: name } },
    );
    return { text, ...(turns === undefined ? {} : { turns }) };
  },
  speak: async ({ text, voice }) => {
    const { data, type } = await media.speak(fits(text), {
      voice,
      by: { studio: name },
    });
    return { sound: Buffer.from(data).toString("base64"), type };
  },
});
