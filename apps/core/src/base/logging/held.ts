import type { Logger } from "./logger.ts";

/** Keeps what is said before there is a log: how much is logged is a setting, and reading the settings can fail. */
export function heldLog(): Pick<Logger, "warn"> & {
  passTo(log: Logger): void;
} {
  const held: Parameters<Logger["warn"]>[] = [];
  let to: Logger | undefined;
  return {
    warn: (...said) => {
      if (to === undefined) held.push(said);
      else to.warn(...said);
    },
    passTo: (log) => {
      to = log;
      for (const said of held.splice(0)) log.warn(...said);
    },
  };
}
