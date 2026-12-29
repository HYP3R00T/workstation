/** Where a failure is written: a Logger, or what stands in for one. */
type Log = {
  warn(message: string, fields?: Record<string, unknown>): void;
};

/**
 * Lets work go on that nobody waits for. A promise that fails unheard would end the whole process, so a failure is
 * logged. `what` is what could not be done, as in "save the jobs".
 */
export function inBackground(
  work: PromiseLike<unknown>,
  log: Log,
  what: string,
): void {
  work.then(undefined, (error: unknown) =>
    log.warn(`could not ${what}`, { error }),
  );
}
