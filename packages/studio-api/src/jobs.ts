// The long work a studio does.

/** Long work that Activity shows with Stop, and that goes on after a restart. */
export type StudioJob<Args = Record<string, unknown>, Saved = unknown> = {
  name: string;
  /** What the person reads, such as "Render". `start` can give a better one for each. */
  label?: string;
  /** How many of it run side by side; the others wait. 1 if absent. */
  atOnce?: number;
  /**
   * Does it, and gives a few words on what came of it. Pass `signal` on to whatever takes long, and end soon once it is
   * aborted. After a restart it is run again from the start with the same arguments: use `saved` to skip what is done.
   */
  run: StudioJobWork<Args, Saved>[keyof StudioJobWork<Args, Saved>];
};

/** The ways to write `run`. As methods, so that jobs with different arguments fit in one list. */
type StudioJobWork<Args, Saved> = {
  quiet(args: Args, job: StudioJobRun<Saved>): void;
  quietLater(args: Args, job: StudioJobRun<Saved>): Promise<void>;
  says(
    args: Args,
    job: StudioJobRun<Saved>,
  ): string | undefined | Promise<string | undefined>;
};

/** One run of a job. */
export type StudioJobRun<Saved = unknown> = {
  id: number;
  signal: AbortSignal;
  /** What `save` was last given, before it was cut off. */
  saved: Saved | undefined;
  /** Keeps how far it is, as JSON. */
  save(value: Saved): Promise<void>;
  /** `share` from 0 to 1, or undefined when nobody can say; `text` is what it is at. */
  progress(share: number | undefined, text?: string): void;
};

/** How a job stands. The newest twenty that ended are kept. */
export type StudioJobState = {
  id: number;
  name: string;
  label: string;
  state: "waiting" | "running" | "done" | "failed" | "stopped";
  /** When it was asked for, first ran, and ended, in milliseconds since the epoch. */
  at: number;
  startedAt?: number | undefined;
  endedAt?: number | undefined;
  progress?: number | undefined;
  /** What it is at; once it ended, what came of it. */
  text?: string | undefined;
};
