// What an engine for sound or video is to the rest of Core, wherever it runs: a program on this computer, a server at an address,
// a service, or an add-on's. Everything that wants something heard or made goes through media.ts, which picks the engine, keeps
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

type Hearing = {
  /** Such as en or hi; absent, the engine finds out. */
  language?: string | undefined;
  signal: AbortSignal;
};

type Speaking = {
  /** By the engine's own name for it; absent, its usual one. */
  voice?: string | undefined;
  signal: AbortSignal;
};

/** The video asked for. What an engine cannot do, it refuses before anything is paid. */
export type Film = {
  prompt: string;
  seconds?: number | undefined;
  /** Such as 16:9. */
  shape?: string | undefined;
  /** Such as 720p. */
  size?: string | undefined;
  /** The picture it begins with. */
  from?: Sound | undefined;
};

/** How a video that is being made stands. */
export type Filming =
  | {
      state: "working";
      /** From 0 to 1, when the engine says. */
      share?: number | undefined;
    }
  | { state: "done"; film: Sound; cost?: number | undefined }
  | { state: "failed"; why: string; cost?: number | undefined };

export type Engine = {
  id: string;
  name: string;
  /** The studio or add-on it is from, by name. */
  studio?: string;
  hears?: {
    /** Dollars for an hour. */
    price?: number | undefined;
    /** It costs nothing: it runs on this computer. */
    free: boolean;
    run(sound: Sound, options: Hearing): Promise<Heard>;
  };
  speaks?: {
    /** Dollars for a million letters. */
    price?: number | undefined;
    free: boolean;
    /** The most letters it takes at once: a longer text is read in parts. */
    most?: number;
    run(text: string, options: Speaking): Promise<Sound & { cost?: number }>;
  };
  /** A video takes minutes: it is started, looked at until it is there, and goes on there while Core is away. */
  films?: {
    free: boolean;
    /** Dollars for this one, as near as can be told; undefined when nobody can say. It refuses what it cannot make. */
    price(film: Film): Promise<number | undefined>;
    /** Answers with its own name for the job. The same `key` never makes a second one, where the service allows that. */
    start(film: Film, key: string): Promise<string>;
    look(job: string): Promise<Filming>;
    /** Stops it there; true when nothing is paid for it. Without this a stop only stops the wait. */
    stop?(job: string): Promise<boolean>;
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

/** The samples of a WAV and how they are written; undefined for anything else. */
function samplesOf({ data }: Sound) {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const tag = (at: number) =>
    at + 4 <= data.byteLength
      ? String.fromCharCode(...data.subarray(at, at + 4))
      : "";
  if (tag(0) !== "RIFF" || tag(8) !== "WAVE") return undefined;
  let format: Uint8Array | undefined;
  for (let at = 12; at + 8 <= data.byteLength; ) {
    // One that was written as it was made may not know its size.
    const size = Math.min(
      view.getUint32(at + 4, true),
      data.byteLength - at - 8,
    );
    if (tag(at) === "fmt ") format = data.subarray(at, at + 8 + size);
    if (tag(at) === "data" && format !== undefined && format.length >= 20)
      return {
        format,
        perSecond: new DataView(
          format.buffer,
          format.byteOffset,
          format.byteLength,
        ).getUint32(16, true),
        samples: data.subarray(at + 8, at + 8 + size),
      };
    at += 8 + size + (size % 2);
  }
  return undefined;
}

/** The samples of a WAV of 16 kHz with one channel of 16 bits; undefined for anything else. */
export function speechSamples(sound: Sound): Uint8Array | undefined {
  const found = samplesOf(sound);
  if (found === undefined) return undefined;
  const { format, samples } = found;
  const at = new DataView(format.buffer, format.byteOffset, format.byteLength);
  return at.getUint16(8, true) === 1 &&
    at.getUint16(10, true) === 1 &&
    at.getUint32(12, true) === 16_000 &&
    format.length >= 24 &&
    at.getUint16(22, true) === 16
    ? samples
    : undefined;
}

/** Sounds one after another as one: WAVs of one format, or MP3s, which only follow each other. */
export function joined(sounds: readonly Sound[]): Sound {
  const [first] = sounds;
  if (first === undefined) throw new Error("There is no sound.");
  if (sounds.length === 1) return first;
  const parts = sounds.map(samplesOf);
  const format = parts[0]?.format;
  if (format === undefined) {
    if (first.type !== "audio/mpeg")
      throw new Error(`Sounds of ${first.type} cannot be joined.`);
    return { type: first.type, data: Buffer.concat(sounds.map((s) => s.data)) };
  }
  const samples = Buffer.concat(
    parts.map((part) => {
      if (part === undefined || !Buffer.from(part.format).equals(format))
        throw new Error("The parts are not of one format.");
      return part.samples;
    }),
  );
  const head = Buffer.alloc(12);
  head.write("RIFF", 0);
  head.writeUInt32LE(4 + format.length + 8 + samples.length, 4);
  head.write("WAVE", 8);
  const data = Buffer.alloc(8);
  data.write("data", 0);
  data.writeUInt32LE(samples.length, 4);
  return {
    type: first.type,
    data: Buffer.concat([head, format, data, samples]),
  };
}

/** A text in parts of at most `most` letters, cut after a paragraph, a sentence or a word. */
export function inParts(text: string, most: number): string[] {
  const parts: string[] = [];
  let rest = text.trim();
  while (rest.length > most) {
    const piece = rest.slice(0, most);
    const cut = [
      /\n\s*\n(?!.*\n\s*\n)/s,
      /[.!?।]\s(?!.*[.!?।]\s)/s,
      /\s(?!.*\s)/s,
    ]
      .map((mark) => mark.exec(piece))
      .find((found) => found !== null && found.index > most / 4);
    const at = cut ? cut.index + 1 : most;
    parts.push(rest.slice(0, at).trim());
    rest = rest.slice(at).trim();
  }
  return rest === "" ? parts : [...parts, rest];
}

/** What a file of sound is, by how it starts; undefined when it is none of these. */
export function soundType(data: Uint8Array): string | undefined {
  const start = Buffer.from(data.subarray(0, 12)).toString("latin1");
  if (start.startsWith("RIFF") && start.endsWith("WAVE")) return "audio/wav";
  if (start.startsWith("OggS")) return "audio/ogg";
  if (start.startsWith("fLaC")) return "audio/flac";
  if (
    start.startsWith("ID3") ||
    (data[0] === 0xff && ((data[1] ?? 0) & 0xe0) === 0xe0)
  )
    return "audio/mpeg";
  return undefined;
}

/** How long a WAV file plays, in seconds; undefined for anything else. */
export function wavSeconds(sound: Sound): number | undefined {
  const found = samplesOf(sound);
  return found === undefined || found.perSecond === 0
    ? undefined
    : found.samples.length / found.perSecond;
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

/** The most sound one answer may hold. */
const MOST_SOUND = 500 * 1024 * 1024;

/** The sound a service answers with. */
export async function soundIn(response: Response): Promise<Uint8Array> {
  const parts: Uint8Array[] = [];
  let size = 0;
  for await (const part of response.body ?? []) {
    size += part.length;
    if (size > MOST_SOUND) throw new Error("It sent too much.");
    parts.push(part);
  }
  return Buffer.concat(parts);
}
