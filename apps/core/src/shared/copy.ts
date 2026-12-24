/**
 * Whose try this Workstation is, when scripts/preview.ts runs it on a copy of the owner's data to try a change: the
 * owner's own, or one that an agent started. Such a one does nothing by itself: no schedules, no backups, nothing a
 * studio does now and then. Undefined for the Workstation the owner uses.
 */
export const COPY = (["mine", "agent"] as const).find(
  (whose) => whose === process.env.WORKSTATION_COPY,
);

/** The name a copy is opened by. A browser sends what it keeps for a name to every port, and this one is no one else's. */
export const COPY_NAME = "preview.localhost";
