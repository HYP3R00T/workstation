// What the scheduler needs of Core: where a prompt goes, where an event rule looks, and what the owner is told.
import type { Provenance, Schedule, ScheduleRun } from "@workstation/protocol";
import type { Look } from "./events.ts";

/** What a schedule needs of Core to run: kept small so tests can stand in for the host. */
export type ScheduleRunner = {
  /** Whether a run that has waited since then may start now, by the memory that is left. */
  admits?(since: number, where: Schedule["where"]): boolean;
  /** Whether a run still works in its conversation, or what it handed out there does. */
  works?(conversationId: number, run: ScheduleRun): boolean;
  /** Whether a run whose answer ended waits for work that it handed out. */
  waits?(conversationId: number, run: ScheduleRun): boolean;
  /**
   * Sends the prompt to a conversation as a follow-up, `from` the schedule: it waits if a run is going. Throws if there
   * is none. The owner hears of the start, unless it is `quiet`.
   */
  send(
    conversationId: number,
    text: string,
    from: Provenance,
    quiet: boolean,
  ): Promise<{ queued: boolean }>;
  /** Starts a fresh conversation, in a section or on its own, with the prompt as its first message, `from` the schedule. */
  start(
    sectionId: string | undefined,
    text: string,
    title: string | undefined,
    from: Provenance,
    quiet: boolean,
  ): Promise<{ conversationId: number }>;
  /** Puts what a quiet run found in the owner's Inbox. */
  found(item: Schedule, conversationId: number, text: string): Promise<void>;
  /** Looks for what an event rule waits for. */
  look: Look;
  /** Tells the owner, once, that a schedule keeps failing. */
  failing(item: Schedule): Promise<void>;
  /** Tells the owner that a schedule came to its end and is off. */
  over(item: Schedule): Promise<void>;
};
