import { z } from "zod";

/** How an engine does one thing: which model, or for a program the command, and what it costs. */
const EngineUse = z.object({
  model: z.string().trim().max(200).optional(),
  /** For a program: a line for bash. */
  command: z.string().trim().max(4000).optional(),
  /** For speaking: a voice, by the engine's own name for it. */
  voice: z.string().trim().max(200).optional(),
  /**
   * Dollars for an hour of sound that is heard, or a million letters that are spoken. Absent, it is not known, or it is
   * free.
   */
  price: z.number().min(0).max(1000).optional(),
});

/**
 * Where an engine is: a program here, an address that speaks OpenAI's audio API, a service Core knows, an add-on, or
 * Workstation itself.
 */
export const EngineKind = z.enum([
  "program",
  "server",
  "elevenlabs",
  "studio",
  "built-in",
]);

export type EngineKind = z.infer<typeof EngineKind>;

export const MediaEngine = z.object({
  id: z.string(),
  name: z.string(),
  kind: EngineKind,
  address: z.string().optional(),
  /** A key is kept for it. */
  key: z.boolean(),
  /** Speech to text. */
  hears: EngineUse.optional(),
  /** Text to speech. */
  speaks: EngineUse.optional(),
  /** Video from a description. */
  films: EngineUse.optional(),
  /** The studio or add-on that brings it, by name. */
  studio: z.string().optional(),
});

export type MediaEngine = z.infer<typeof MediaEngine>;

/** The graphics card of the computer, and whether the speech model runs on it. */
export const SpeechCard = z.object({
  name: z.string(),
  /**
   * `untried` until something was dictated; `trying` while it gets ready and is compared with the processor; `slower` than
   * the processor, or `failed`: then the processor does it.
   */
  state: z.enum(["untried", "trying", "used", "slower", "failed"]),
  /** Why it fell last; gone once it works again. */
  problem: z.string().optional(),
});

export type SpeechCard = z.infer<typeof SpeechCard>;

/** Workstation's own speech to text: a model that is got once, on the owner's word. */
export const BuiltInSpeech = z.object({
  /** The model is there. */
  on: z.boolean(),
  /** How large the model is. */
  bytes: z.number(),
  /** How much of it is there, from 0 to 1, while it is being got. */
  getting: z.number().optional(),
  problem: z.string().optional(),
  /** Null where there is none that can be used; absent while it is being looked for. */
  card: SpeechCard.nullable().optional(),
  /** The last sound it heard since Core started: how long it took, and the card it ran on, or none for the processor. */
  last: z
    .object({ seconds: z.number(), card: z.string().optional() })
    .optional(),
});

export type BuiltInSpeech = z.infer<typeof BuiltInSpeech>;

/** `PUT /api/media/built-in`: gets the model, or takes it away. */
export const SetBuiltInSpeech = z.object({ on: z.boolean() });

export type SetBuiltInSpeech = z.infer<typeof SetBuiltInSpeech>;

/** `GET /api/media`: the engines there are, and the one each job goes to. */
export const MediaInfo = z.object({
  engines: z.array(MediaEngine),
  using: z.object({
    hears: z.string().optional(),
    speaks: z.string().optional(),
    films: z.string().optional(),
  }),
  /** Absent where it does not run on this kind of computer. */
  builtIn: BuiltInSpeech.optional(),
});

export type MediaInfo = z.infer<typeof MediaInfo>;

/** `PUT /api/media/engines/:id`: adds or changes one. A key left out stays as it is. */
export const SaveEngine = z.object({
  name: z.string().trim().min(1).max(60),
  kind: EngineKind.exclude(["studio", "built-in"]),
  address: z.url({ protocol: /^https?$/ }).optional(),
  key: z.string().trim().max(500).optional(),
  hears: EngineUse.optional(),
  speaks: EngineUse.optional(),
});

export type SaveEngine = z.infer<typeof SaveEngine>;

export const MediaJob = z.enum(["hears", "speaks", "films"]);

export type MediaJob = z.infer<typeof MediaJob>;

/** `PUT /api/media/using`: which engine does a job. */
export const UseEngine = z.object({ job: MediaJob, engine: z.string() });

export type UseEngine = z.infer<typeof UseEngine>;

/** `POST /api/media/hear`: what was said in the sound sent. */
export const HeardText = z.object({ text: z.string() });

export type HeardText = z.infer<typeof HeardText>;

/** `POST /api/media/speak`: reads text aloud; the answer is the sound. */
export const SpeakText = z.object({ text: z.string().min(1).max(100_000) });

export type SpeakText = z.infer<typeof SpeakText>;
