// The scheduler on the running conversations: where a due prompt goes, where an event rule looks, and who hears that a
// schedule keeps failing.
import { randomUUID } from "node:crypto";
import {
  createLook,
  Scheduler,
  scheduleItem,
  scheduleProvenance,
} from "../agent/builtins/kernel.ts";
import type { Logger } from "../base/logging/logger.ts";
import type { ConversationHost } from "../conversation/host.ts";
import { isSpecialist } from "../conversation/usage/answer-news.ts";
import { room } from "../safety/fence/room.ts";

export function openScheduler(
  path: string,
  opened: ConversationHost,
  log: Logger,
): Promise<Scheduler> {
  /** Whether Athena hears of a run there, and not the owner. */
  const athenas = (id: number) => {
    const conversation = opened.store.find(id);
    return (
      conversation !== undefined &&
      isSpecialist(conversation, opened.store.coordinatorId)
    );
  };
  const waits = (id: number, { at }: { at: number }) =>
    opened.answerLog.handedOut(id).some((since) => since >= at);
  return Scheduler.open({
    path,
    log,
    runner: {
      admits: (since, where) =>
        room.admits(
          since,
          where.kind === "conversation"
            ? opened.store.projectIdOf(where.conversationId)
            : opened
                .workspace()
                .sections.find(({ id }) => id === where.sectionId)?.projectId,
        ),
      works: (id, run) =>
        run.endedAt === undefined &&
        (opened.runs.busy.has(id) || waits(id, run)),
      waits,
      send: async (id, text, from, quiet) => {
        const result = await opened.messages.send(
          id,
          { clientId: randomUUID(), text, mode: "followUp" },
          from,
        );
        if (!quiet && !athenas(id))
          await opened.inbox.addInbox(scheduleItem(id, text, from));
        return { queued: result.status === "queued" };
      },
      start: async (sectionId, text, title, from, quiet) => {
        const created = await opened.conversations.createConversation(
          {
            ...(sectionId === undefined ? {} : { sectionId }),
            ...(title === undefined ? {} : { title }),
            message: { clientId: randomUUID(), text },
          },
          from,
        );
        if (!quiet)
          await opened.inbox.addInbox(scheduleItem(created.id, text, from));
        return { conversationId: created.id };
      },
      found: async (item, id, text) => {
        if (!athenas(id))
          await opened.inbox.addInbox(
            scheduleItem(id, text, scheduleProvenance(item)),
          );
      },
      look: createLook(
        (id) =>
          opened.workspace().projects.find((item) => item.id === id)?.folders ??
          [],
        (key, tool, args) => opened.env.servers.ask(key, tool, args),
      ),
      failing: (item) =>
        opened.inbox.addInbox({
          kind: "schedule",
          conversationId:
            item.where.kind === "conversation"
              ? item.where.conversationId
              : opened.workspace().coordinator,
          title: item.title ?? "Schedule",
          text: item.lastError ?? "It failed twice in a row.",
          outcome: "stopped",
          scheduleId: item.id,
        }),
      over: (item) =>
        opened.inbox.addInbox({
          kind: "schedule",
          conversationId:
            item.where.kind === "conversation"
              ? item.where.conversationId
              : opened.workspace().coordinator,
          title: item.title ?? "Schedule",
          text: `${item.ended ?? ""} It is off now.`.trim(),
          scheduleId: item.id,
        }),
    },
  });
}
