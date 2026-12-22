// The background commands of the conversations: tells each one's task when its process ended, and ends those whose
// conversation is over. The tools and the task are in tools/command/.
import type { TaskId } from "../../engine/durable.ts";
import type { CommandRecord } from "../../tools/command/process.ts";
import { COMMAND_TASK, CommandEnded } from "../../tools/command/task.ts";
import { context, HostPart } from "./part.ts";

export class BackgroundCommands extends HostPart {
  /** Before work resumes: a command the last Core ran ended with it. */
  async start(): Promise<void> {
    const { commands } = this.env.tools;
    commands.onEnd = (record) => void this.#ended(record);
    for (const task of this.host.runs.tasks)
      if (
        task.kind === COMMAND_TASK &&
        task.status === "sleeping" &&
        !commands.isRunning(task.id)
      )
        await this.#ended({ id: task.id, how: "core" });
  }

  async #ended({ id, how }: Pick<CommandRecord, "id" | "how">): Promise<void> {
    await this.env.harness
      .signal(
        id as TaskId,
        CommandEnded,
        "ended",
        { how: how ?? "exited" },
        context,
      )
      .catch((error: unknown) =>
        this.env.log.warn(`could not tell that command ${id} ended`, { error }),
      );
  }

  /** Ends what a conversation has running: it is put away, or it is a helper that is done. */
  stopAll(conversationId: number): void {
    const { commands } = this.env.tools;
    for (const { id } of commands.of(conversationId))
      if (commands.isRunning(id)) void commands.stop(id);
  }
}
