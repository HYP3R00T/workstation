// The background commands and the waiting calls of the conversations: tells each command's task when its process ended,
// wakes the calls that wait for it, and ends the commands whose conversation is over. The tools are in agent/tools/command/
// and agent/tools/wait/.
import type { CommandRecord } from "../../agent/tools/command/process.ts";
import { COMMAND_TASK, CommandEnded } from "../../agent/tools/command/task.ts";
import { WAIT_SIGNAL, WakeUp } from "../../agent/tools/wait/tool.ts";
import { inBackground } from "../../base/shared/in-background.ts";
import {
  type ConversationId,
  InboxDoc,
  type SignalToken,
  type TaskId,
} from "../../models/engine/durable.ts";
import { context, HostPart } from "../host/part.ts";

export class BackgroundCommands extends HostPart {
  /** Before work resumes: a command the last Core ran ended with it. */
  async start(): Promise<void> {
    const { commands, waits } = this.env.tools;
    commands.log = this.env.log;
    waits.log = this.env.log;
    waits.wake = (id, key) => void this.#signal(id, WakeUp, key, {});
    waits.message = async (id) => {
      const inbox = await this.env.harness.snapshot(
        InboxDoc,
        id as ConversationId,
        context,
      );
      const modes = inbox?.items.map((item) => item.mode) ?? [];
      if (modes.includes("steer")) return "next";
      return modes.includes("followUp") ? "after" : undefined;
    };
    waits.onMessage = (id) => this.env.claude?.code.makeWay(id);
    commands.isAwaited = waits.isAwaited;
    commands.onEnd = (record) => {
      void this.#ended(record);
      waits.commandEnded(record.id);
    };
    for (const task of this.host.runs.tasks)
      if (
        task.kind === COMMAND_TASK &&
        task.status === "sleeping" &&
        !commands.isRunning(task.id)
      )
        await this.#ended({ id: task.id, how: "core" });
    // What a call waits for may have happened while Core was off, and nothing watches for it yet: it looks again.
    for (const { id, state } of Object.values(
      this.host.runs.graph?.value.tasks ?? {},
    ))
      if (state.status === "sleeping")
        for (const { signal, key } of state.signals ?? [])
          if (signal === WAIT_SIGNAL)
            await this.#signal(Number(id), WakeUp, key, {});
  }

  #ended({ id, how }: Pick<CommandRecord, "id" | "how">): Promise<void> {
    return this.#signal(id, CommandEnded, "ended", { how: how ?? "exited" });
  }

  async #signal<T>(
    id: number,
    token: SignalToken<T>,
    key: string,
    value: T,
  ): Promise<void> {
    await this.env.harness
      .signal(id as TaskId, token, key, value, context)
      .catch((error: unknown) =>
        this.env.log.warn(`could not wake task ${id}`, { error }),
      );
  }

  /** Ends what a conversation has running: it is put away, or it is a helper that is done. */
  stopAll(conversationId: number): void {
    const { commands } = this.env.tools;
    for (const { id } of commands.of(conversationId))
      if (commands.isRunning(id))
        inBackground(commands.stop(id), this.env.log, `stop command ${id}`);
  }
}
