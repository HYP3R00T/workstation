import { setTimeout as sleep } from "node:timers/promises";
import { given } from "../../../base/shared/given.ts";
import { beganAt, type Saved } from "./saved.ts";

/** How long a process that Core left behind may take to finish its command. */
const LEFT_BEHIND_MS = 2 * 60 * 60_000;

/** Waits for a process an earlier Core left to finish its command. */
export async function leftBehind(
  { process: last }: Saved,
  signal?: AbortSignal | undefined,
): Promise<void> {
  if (last === undefined) return;
  const since = Date.now();
  while (beganAt(last.pid) === last.began) {
    signal?.throwIfAborted();
    if (Date.now() - since > LEFT_BEHIND_MS)
      throw new Error(
        `An earlier Claude Code of this conversation still runs (process ${last.pid}). End it, then try again.`,
      );
    await sleep(250, undefined, given({ signal }));
  }
}
