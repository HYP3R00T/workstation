// What an engine for sound is to the rest of Core, wherever it runs: a program on this computer, a server at an address,
// a service, or an add-on's. Everything that wants something heard goes through media.ts, which picks the engine, keeps
// the spending limits and counts the cost.

/** Sound as it is in a file. */
export type Sound = {
  data: Uint8Array /** Such as audio/wav. */;
  type: string;
};

/** A stretch of speech; times are in seconds. */
export type Turn = {
  start: number;
  end: number;
  /** Who, as the engine tells them apart. */
  speaker?: string;
  text: string;
};

export type Heard = {
  text: string;
  turns?: Turn[];
  /** How long the sound was, when the engine says. */
  seconds?: number;
  /** Dollars, when the engine says. */
  cost?: number;
};

export type Hearing = {
  /** Such as en or hi; absent, the engine finds out. */
  language?: string | undefined;
  signal: AbortSignal;
};

export type Engine = {
  id: string;
  name: string;
  hears?: {
    /** Dollars for an hour. */
    price?: number | undefined;
    /** It costs nothing: it runs on this computer. */
    free: boolean;
    run(sound: Sound, options: Hearing): Promise<Heard>;
  };
};

const ENDINGS: Record<string, string> = {
  "audio/wav": "wav",
  "audio/mpeg": "mp3",
  "audio/mp4": "m4a",
  "audio/ogg": "ogg",
  "audio/flac": "flac",
  "audio/webm": "webm",
  "video/mp4": "mp4",
  "video/webm": "webm",
  "video/quicktime": "mov",
  "video/x-matroska": "mkv",
};

/** The ending of a file with this type of sound. */
export const endingOf = (type: string): string =>
  ENDINGS[type.split(";")[0]?.trim() ?? ""] ?? "bin";

/** The type of sound a file has, by its ending. */
export function typeOf(path: string): string | undefined {
  const ending = /\.(\w+)$/.exec(path)?.[1]?.toLowerCase();
  if (ending === "oga" || ending === "opus") return "audio/ogg";
  return Object.entries(ENDINGS).find(([, one]) => one === ending)?.[0];
}

/** How long a WAV file plays, in seconds; undefined for anything else. */
export function wavSeconds({ data }: Sound): number | undefined {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const tag = (at: number) =>
    at + 4 <= data.byteLength
      ? String.fromCharCode(...data.subarray(at, at + 4))
      : "";
  if (tag(0) !== "RIFF" || tag(8) !== "WAVE") return undefined;
  let perSecond = 0;
  for (let at = 12; at + 8 <= data.byteLength; ) {
    const size = view.getUint32(at + 4, true);
    if (tag(at) === "fmt " && at + 20 <= data.byteLength)
      perSecond = view.getUint32(at + 16, true);
    if (tag(at) === "data")
      return perSecond === 0
        ? undefined
        : Math.min(size, data.byteLength - at - 8) / perSecond;
    at += 8 + size + (size % 2);
  }
  return undefined;
}

/** Fails with what a service said, without the key should it repeat it. */
export async function refused(
  response: Response,
  key: string | undefined,
): Promise<never> {
  const said = (await response.text().catch(() => "")).slice(0, 400);
  const plain = key === undefined ? said : said.replaceAll(key, "[key]");
  throw new Error(
    `${new URL(response.url).host} answered ${response.status}${plain === "" ? "" : `: ${plain}`}`,
  );
}
