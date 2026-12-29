// `message_worker`: a worker tells one that works beside it, started by the same agent, something it needs to know. The
// message goes into the other's running work and shows in both conversations. Only to one that runs: a finished worker's
// answer has been read, and one still waiting its turn has not been given its task yet.

import { provenance } from "@workstation/protocol";
import {
  type ConversationId,
  defineTool,
} from "../../../models/engine/durable.ts";
import { num, obj, opt, str } from "../../../models/engine/schema.ts";
import { workers } from "../../agents/use.ts";
import { agentInput } from "./child.ts";
import { reply } from "./reply.ts";

export const messageWorkerTool = defineTool({
  name: "message_worker",
  description:
    "Tell another worker, started by the same agent and running now, something it needs for its task: a decision, a file you are changing, a result. Without `id`, lists them. It is not told to answer; what it says back comes to you as a message.",
  parameters: obj({ id: opt(num()), text: opt(str()) }),
  // A rerun after a crash sends under the same request ID, which Durable takes once.
  replay: "safe",
  async execute({ id, text }, api, context) {
    const beside = await workers.beside(api.conversationId);
    if (id === undefined)
      return reply(
        beside.length === 0
          ? "No other worker is running."
          : beside.map((item) => `${item.id}: ${item.title}`).join("\n"),
      );
    if (text === undefined || text.trim() === "")
      return reply("Give the text.", true);
    const other = beside.some((item) => item.id === id)
      ? await api.conversation(id as ConversationId, context)
      : undefined;
    if (other === undefined)
      return reply(
        `No worker ${id} is running beside you. If it has finished, its answer is with the agent that started you.`,
        true,
      );
    await other.submit(
      {
        type: "input",
        ...agentInput(
          text,
          provenance(workers.senderOf(api.conversationId), "worker_message"),
        ),
        requestId: `worker-message:${api.taskId}`,
        whenBusy: "steer",
      },
      context,
    );
    workers.told(id);
    return reply(`Sent to worker ${id}.`);
  },
});
