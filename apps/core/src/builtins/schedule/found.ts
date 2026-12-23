// What a look for an event gives, wherever it looks.
/** One thing a look found. */
export type Found = {
  id: string;
  /** How the prompt names it. */
  line: string;
  /** When it happened; what is older than the schedule is not news to it. */
  at?: number;
  /** Still being written: left for the next look. */
  unfinished?: boolean;
};

/** What it looks in could not be reached just now, which says nothing about the schedule. */
export class Offline extends Error {}

/** On one line, and never read as a `$skill`: people Workstation does not know wrote it. */
export const quoted = (text = "") =>
  JSON.stringify(text.replace(/\s+/g, " ").replaceAll("$", "$ ").slice(0, 150));
