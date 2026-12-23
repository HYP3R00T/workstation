// ElevenLabs, whose API is its own. It tells speakers apart and says when each word was said, which a call needs.
// Read from its API reference on 2026-12-23.
import { type Engine, endingOf, refused, type Turn } from "./engine.ts";

export const ELEVENLABS = "https://api.elevenlabs.io";
export const ELEVENLABS_HEARS = { model: "scribe_v3", price: 0.2 };

type Word = {
  text: string;
  start?: number | null;
  end?: number | null;
  speaker_id?: string | null;
};

/** The words as turns: a new one where the speaker changes. */
export function turnsOf(words: readonly Word[]): Turn[] {
  const turns: Turn[] = [];
  let id: string | undefined;
  const names = new Map<string, string>();
  for (const { text, start, end, speaker_id } of words) {
    const speaker = speaker_id ?? id;
    const last = turns.at(-1);
    if (last !== undefined && speaker === id) {
      last.text += text;
      last.end = end ?? last.end;
      continue;
    }
    // Space between two speakers belongs to neither.
    if (text.trim() === "") continue;
    id = speaker;
    if (speaker !== undefined && !names.has(speaker))
      names.set(speaker, `Speaker ${names.size + 1}`);
    const name = speaker === undefined ? undefined : names.get(speaker);
    turns.push({
      start: start ?? last?.end ?? 0,
      end: end ?? start ?? 0,
      text,
      ...(name === undefined ? {} : { speaker: name }),
    });
  }
  return turns.map((turn) => ({ ...turn, text: turn.text.trim() }));
}

export const elevenLabsHears = (
  key: string,
  model: string,
  address = ELEVENLABS,
): NonNullable<Engine["hears"]>["run"] => {
  return async ({ data, type }, { language, signal }) => {
    const form = new FormData();
    form.set(
      "file",
      new Blob([Buffer.from(data)], { type }),
      `sound.${endingOf(type)}`,
    );
    form.set("model_id", model);
    form.set("diarize", "true");
    form.set("tag_audio_events", "false");
    if (language !== undefined) form.set("language_code", language);
    const response = await fetch(`${address}/v1/speech-to-text`, {
      method: "POST",
      headers: { "xi-api-key": key },
      body: form,
      redirect: "error",
      signal,
    });
    if (!response.ok) return refused(response, key);
    const said = (await response.json()) as { text?: string; words?: Word[] };
    const turns = turnsOf(said.words ?? []);
    const seconds = turns.at(-1)?.end;
    return {
      text: (said.text ?? "").trim(),
      turns,
      ...(seconds === undefined ? {} : { seconds }),
    };
  };
};
