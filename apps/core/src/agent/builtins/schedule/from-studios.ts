// The schedules studios bring, kept among the owner's own while the studio is on. Each comes in switched off: switching
// it on is the owner's yes to it as it is written, so one whose studio changes it is switched off again.
import { createHash } from "node:crypto";
import type { CreateSchedule } from "@workstation/protocol";
import type { Scheduler } from "./scheduler.ts";

export type StudioScheduleWish = {
  studio: { id: string; name: string };
  /** Its id in the studio. */
  key: string;
  input: CreateSchedule;
};

/** Makes the studios' schedules match `wishes`: adds, changes and removes only those that came from a studio. */
export async function followStudios(
  scheduler: Scheduler,
  wishes: readonly StudioScheduleWish[],
  problem: (studio: string, key: string, error: unknown) => void,
): Promise<void> {
  const kept = new Set<string>();
  const there = scheduler.list().filter((item) => item.studio !== undefined);
  for (const { studio, key, input } of wishes) {
    const hash = createHash("sha256")
      .update(JSON.stringify([input.title, input.prompt, input.when]))
      .digest("hex")
      .slice(0, 16);
    const from = { ...studio, key, hash };
    const old = there.find(
      (item) => item.studio?.id === studio.id && item.studio.key === key,
    );
    if (old !== undefined) kept.add(old.id);
    try {
      if (old === undefined)
        await scheduler.create({ ...input, enabled: false }, from);
      else if (old.studio?.hash !== hash)
        await scheduler.update(old.id, { ...input, enabled: false }, from);
    } catch (error) {
      problem(studio.id, key, error);
    }
  }
  for (const item of there)
    if (!kept.has(item.id)) await scheduler.remove(item.id);
}
