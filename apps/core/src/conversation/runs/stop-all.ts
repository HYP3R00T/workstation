// Stop everything: every answer, worker, background command, wait and open question ends, and nothing is told or asked
// about it. Work set for a time stays set.
import type { StoppedAll } from "@workstation/protocol";
import type { ConversationId } from "../../models/engine/durable.ts";
import { context, HostPart } from "../host/part.ts";

/** How long it goes on; what is left then is named in the answer. */
const LIMIT_MS = 20_000;
/** Nothing may run for this long: a message that outlives a stop starts its run just after it. */
const QUIET_MS = 300;

const pause = (ms: number) =>
  new Promise<void>((resolve) => {
    setTimeout(resolve, ms).unref();
  });

export class StopAll extends HostPart {
  #running: Promise<StoppedAll> | undefined;

  stopEverything(): Promise<StoppedAll> {
    this.#running ??= this.#stop().finally(() => {
      this.#running = undefined;
    });
    return this.#running;
  }

  async #stop(): Promise<StoppedAll> {
    const { runs, questions, work } = this.host;
    const stopped = new Set<number>();
    const until = Date.now() + LIMIT_MS;
    runs.quiet = true;
    try {
      // Before the runs end: whoever handed out this work is then not woken to hear that it stopped.
      await work.park("The owner stopped everything.");
      for (const id of this.env.claude?.code.stopAllBehind() ?? [])
        stopped.add(id);
      let quietSince = Date.now();
      while (Date.now() < until) {
        const live = new Set(
          Object.values(runs.graph?.value.tasks ?? {}).map((task) =>
            Number(task.conversationId),
          ),
        );
        if (live.size > 0) {
          for (const id of live) stopped.add(id);
          await Promise.race([
            Promise.all([...live].map((id) => this.#abort(id))),
            pause(until - Date.now()),
          ]);
          quietSince = Date.now();
        } else if (Date.now() - quietSince >= QUIET_MS) break;
        await pause(50);
      }
      const asked = await questions.expireAll();
      const left = new Set(runs.tasks.map((task) => task.conversationId)).size;
      this.env.log.info(
        `stopped everything: ${stopped.size} conversations, ${asked} questions${left === 0 ? "" : `; ${left} still stopping`}`,
      );
      return { conversations: stopped.size, left };
    } finally {
      runs.quiet = false;
    }
  }

  async #abort(id: number): Promise<void> {
    try {
      const conversation = await this.env.harness.conversation(
        id as ConversationId,
        context,
      );
      await conversation?.abort(context, { background: true });
    } catch (error) {
      this.env.log.warn(`could not stop conversation ${id}`, { error });
    }
  }
}
