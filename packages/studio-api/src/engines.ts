// Models a studio brings, and the files they take and make.

/** Sound as it is in a file; a video or a picture too. */
export type StudioSound = {
  data: Uint8Array;
  /** Such as `audio/wav`. */
  type: string;
};

/**
 * A model the studio brings for everyone: for sound it is behind dictation, reading aloud and the agents' tools, for
 * video behind `make_video`. The person picks it in Preferences, Models & providers, and it does nothing until then. Its key is a
 * secret setting of the studio, and its service a site under `network`. Throw an error that says what is wrong.
 */
export type StudioEngine = {
  /** Lowercase letters, digits and -. */
  id: string;
  name: string;
  /** Speech to text. */
  hears?: {
    /** Dollars for an hour of sound; 0 costs nothing. Left out, nobody knows, and the spending limits still hold it. */
    price?: number;
    run(
      sound: StudioSound,
      options: { language: string | undefined; signal: AbortSignal },
    ): Promise<{
      text: string;
      turns?: { start: number; end: number; speaker?: string; text: string }[];
      /** How long the sound was. */
      seconds?: number;
      /** Dollars, when the service says. */
      cost?: number;
    }>;
  };
  /** Text to speech. */
  speaks?: {
    /** Dollars for a million letters; 0 costs nothing. */
    price?: number;
    /** The most letters at once: a longer text comes in parts. */
    most?: number;
    run(
      text: string,
      options: { voice: string | undefined; signal: AbortSignal },
    ): Promise<StudioSound & { cost?: number }>;
  };
  /** Video. It is started, then looked at every few seconds until it is there, also after a restart. */
  films?: {
    /**
     * Dollars for this one, which the person sees before they say yes; undefined when nobody can say. Throw when it
     * cannot be made as asked.
     */
    price(film: StudioFilm): Promise<number | undefined> | number | undefined;
    /** Answers with the service's name for the job. Give the service `key`, so that it never makes a second one. */
    start(film: StudioFilm, key: string): Promise<string>;
    look(job: string): Promise<
      | { state: "working" /** From 0 to 1. */; share?: number }
      | {
          state: "done";
          film: StudioSound /** Dollars, when the service says. */;
          cost?: number;
        }
      | { state: "failed"; why: string; cost?: number }
    >;
    /** Stops it at the service; true when nothing is paid for it. */
    stop?(job: string): Promise<boolean>;
  };
};

export type StudioFilm = {
  prompt: string;
  seconds?: number;
  /** Such as `16:9`. */
  shape?: string;
  /** Such as `720p`. */
  size?: string;
  /** The picture it begins with. */
  from?: StudioSound;
};
