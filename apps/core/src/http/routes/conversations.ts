// Conversations. Only the owner signs in, so what comes in over HTTP is theirs; no client can name another sender.

import {
  AnswerAsk,
  CARD_TOOL,
  Card,
  CompactRequest,
  CreateConversation,
  ForkConversation,
  ModelRef,
  OWNER_MESSAGE,
  PageQuery,
  PROGRAM_MESSAGE,
  type Provenance,
  ResetRequest,
  RunOverrides,
  SaveQuestion,
  SendMessage,
  SetActiveAgent,
  SetAgents,
  SetSkills,
  SetTools,
  ThinkingChoice,
  TurnQuery,
  UndoChanges,
  UpdateConversation,
} from "@workstation/protocol";
import { z } from "zod";
import { RequestError } from "../../base/shared/errors.ts";
import { changed } from "../../conversation/runs/recording.ts";
import { signedInAs } from "../../safety/auth/auth.ts";
import { cardPage } from "../apart.ts";
import { type Api, type Call, created, ownersYes } from "../router.ts";
import { parse } from "../wire.ts";

/** Which run: the one this entry is part of, or the one going on then. */
const TraceQuery = z.object({
  entry: z.coerce.number().int().positive().optional(),
  at: z.coerce.number().positive().optional(),
});

/** Messages may carry images. */
const MAX_MESSAGE_BYTES = 64 * 1024 * 1024;

/** What a program may say: an answer on a card, a studio's selection and a yes are the owner's. */
const wordsOf = ({ clientId, text, images, files }: SendMessage) => ({
  clientId,
  text,
  images,
  files,
});

/** The owner, and what they write with. */
const ownerWith = ({ session }: Call): Provenance => ({
  ...OWNER_MESSAGE,
  by: signedInAs(session),
});

export function conversationsRoutes({ on, options }: Api): void {
  const { conversation, providers, log } = options;
  on(
    "POST",
    "/api/conversations",
    async (c) => {
      const asked = await c.body(CreateConversation, MAX_MESSAGE_BYTES);
      return conversation.conversations.createConversation(asked, ownerWith(c));
    },
    created,
  );
  on("PATCH", "/api/conversations/:n", async (c, id) =>
    conversation.conversations.updateConversation(
      id,
      await c.body(UpdateConversation),
    ),
  );
  on("DELETE", "/api/conversations/:n", async (c, id) => {
    await conversation.conversations.deleteConversation(id, c.flag("files"));
  });
  on("GET", "/api/conversations/:n/messages", (c, id) => {
    const { before, limit } = parse(
      PageQuery,
      Object.fromEntries(c.url.searchParams),
    );
    return conversation.channels.page(id, before, limit);
  });
  on("POST", "/api/conversations/:n/messages", async (c, id) => {
    const message = await c.body(SendMessage, MAX_MESSAGE_BYTES);
    // An answer on a card is one, however it comes.
    if (message.card !== undefined) ownersYes(c);
    if (!c.waits) return conversation.messages.send(id, message, ownerWith(c));
    return conversation.messages.send(
      id,
      { ...wordsOf(message), mode: message.mode },
      { ...PROGRAM_MESSAGE, by: signedInAs(c.session) },
    );
  });
  on("GET", "/api/conversations/:n/messages/:n", async (_, id, entry) => {
    const item = await conversation.channels.item(id, entry);
    if (item === undefined) throw new RequestError(404, "No such message.");
    return item;
  });
  on(
    "GET",
    "/api/conversations/:n/messages/:n/images/:n",
    async (c, id, entry, index) => {
      const found = await conversation.channels.image(id, entry, index);
      if (found === undefined) throw new RequestError(404, "No such image.");
      return c.send(found.mimeType, found.bytes, {
        "cache-control": "private, max-age=31536000, immutable",
      });
    },
  );
  on("GET", "/api/conversations/:n/export", (_, id) =>
    conversation.channels.exported(id),
  );
  // The page of an HTML card, for its frame in the chat.
  on(
    "GET",
    "/api/conversations/:n/messages/:n/cards/:call",
    async (c, id, entry, call) => {
      const item = await conversation.channels.item(id, entry);
      const block =
        item?.kind !== "assistant"
          ? undefined
          : item.blocks.find(
              (block) =>
                block.type === "toolCall" &&
                block.name === CARD_TOOL &&
                block.callId === decodeURIComponent(call),
            );
      const card = Card.safeParse(
        block?.type === "toolCall" ? JSON.parse(block.arguments.text) : {},
      );
      if (!card.success || card.data.kind !== "html")
        throw new RequestError(404, "No such card.");
      return c.sendApart(cardPage(card.data.html, c.flag("dark")));
    },
  );
  on("GET", "/api/conversations/:n/trace", (c, id) =>
    conversation.traces.run(
      id,
      parse(TraceQuery, Object.fromEntries(c.url.searchParams)),
    ),
  );
  on("GET", "/api/conversations/:n/changes", (_, id) =>
    conversation.changes.list(id),
  );
  on("GET", "/api/conversations/:n/changes/turn", (c, id) =>
    conversation.changes.turn(
      id,
      parse(TurnQuery, Object.fromEntries(c.url.searchParams)),
    ),
  );
  on("GET", "/api/conversations/:n/changes/diff", (c, id) =>
    conversation.changes.diff(
      id,
      parse(TurnQuery, Object.fromEntries(c.url.searchParams)),
      c.url.searchParams.get("path") ?? "",
    ),
  );
  on("POST", "/api/conversations/:n/changes/undo", async (c, id) =>
    conversation.changes.undo(id, await c.body(UndoChanges)),
  );
  on("GET", "/api/conversations/:n/prompt", (_, id) =>
    conversation.prompt.finalPrompt(id),
  );
  on("GET", "/api/conversations/:n/setup", (_, id) =>
    conversation.prompt.setup(id),
  );
  // A yes to a file or folder, taken back.
  on("DELETE", "/api/conversations/:n/places", async (c, id) => {
    const path = c.query("path") ?? "";
    await conversation.places.takeBack(id, path);
    changed(
      conversation.env.record,
      `${path} in the conversation ${conversation.store.senderOf(id).name ?? id}`,
      "read only",
      signedInAs(c.session),
    );
  });
  // What it used that only its own program has: said before a provider's model that another answers with is taken.
  on("GET", "/api/conversations/:n/only-here", (c, id) =>
    conversation.extras.onlyHere(id, c.query("provider") ?? ""),
  );
  on("PUT", "/api/conversations/:n/model", async (c, id) => {
    const model = await c.body(ModelRef);
    await providers.checkModel(model);
    return conversation.models.setConversationModel(id, model);
  });
  on("PUT", "/api/conversations/:n/thinking", async (c, id) =>
    conversation.models.setConversationThinking(
      id,
      (await c.body(ThinkingChoice)).level,
    ),
  );
  on("PUT", "/api/conversations/:n/tools", async (c, id) => {
    await conversation.tools.setConversationTools(id, await c.body(SetTools));
    return conversation.prompt.setup(id);
  });
  on("PUT", "/api/conversations/:n/skills", async (c, id) => {
    await conversation.skills.setConversationSkills(
      id,
      await c.body(SetSkills),
    );
    return conversation.prompt.setup(id);
  });
  on("PUT", "/api/conversations/:n/agents", async (c, id) => {
    await conversation.agents.setConversationAgents(
      id,
      await c.body(SetAgents),
    );
    return conversation.prompt.setup(id);
  });
  on("GET", "/api/conversations/:n/agent", async (_, id) => ({
    agent: (await conversation.activeAgent.activeAgent(id)) ?? null,
  }));
  on("PUT", "/api/conversations/:n/agent", async (c, id) => ({
    agent:
      (await conversation.activeAgent.setActiveAgent(
        id,
        await c.body(SetActiveAgent),
      )) ?? null,
  }));
  on("POST", "/api/conversations/:n/stop", async (_, id) => {
    await conversation.messages.stop(id);
    log.info(`stopped the answer in conversation ${id}`);
  });
  // What one of Claude Code's helpers did. `whole`: the items to send uncut, as numbers with commas between.
  on("GET", "/api/conversations/:n/helpers/:id", async (c, id, helper) => {
    const whole = (c.url.searchParams.get("whole") ?? "")
      .split(",")
      .map(Number);
    const page = await conversation.env.claude?.code.helper(
      id,
      helper,
      new Set(whole),
    );
    if (page === undefined)
      throw new RequestError(404, "Claude Code kept nothing of this helper.");
    return page;
  });
  on("POST", "/api/conversations/:n/helpers/:id/stop", (_, id, helper) => {
    if (conversation.env.claude?.code.stopBehind(id, helper) !== true)
      throw new RequestError(404, "It has ended.");
    log.info(`stopped a helper of conversation ${id}`);
  });
  on("POST", "/api/conversations/:n/continue", (_, id) =>
    conversation.messages.continue(id),
  );
  on("POST", "/api/conversations/:n/compact", async (c, id) => ({
    compacted: await conversation.messages.compact(
      id,
      await c.body(CompactRequest),
    ),
  }));
  on("POST", "/api/conversations/:n/reset", async (c, id) =>
    conversation.messages.reset(id, await c.body(ResetRequest)),
  );
  on("POST", "/api/conversations/:n/answer", async (c, id) =>
    conversation.questions.answer(
      id,
      await c.body(AnswerAsk),
      signedInAs(ownersYes(c)),
    ),
  );
  on("PUT", "/api/conversations/:n/run", async (c, id) =>
    conversation.conversations.setRun(id, await c.body(RunOverrides)),
  );
  on(
    "POST",
    "/api/conversations/:n/fork",
    async (c, id) =>
      conversation.conversations.fork(
        id,
        await c.body(ForkConversation),
        ownerWith(c),
      ),
    created,
  );
  on("DELETE", "/api/conversations/:n/queued/:n", async (_, id, queued) => {
    if (!(await conversation.messages.withdraw(id, queued)))
      throw new RequestError(
        409,
        "That message was already sent to the agent.",
      );
  });
  // One question set aside for later, or reopened: nothing reaches the work waiting on it.
  on("POST", "/api/conversations/:n/asks/:call/save", async (c, id, call) => {
    await conversation.questions.saveQuestion(
      id,
      decodeURIComponent(call),
      (await c.body(SaveQuestion)).saved,
    );
  });
  // Subagents: the children a conversation's calls own, and their transcripts, read-only.
  on("GET", "/api/conversations/:n/agents", (_, id) =>
    conversation.subagents.agents(id),
  );
  on("GET", "/api/agents/:n/messages", (c, id) => {
    const { before, limit } = parse(
      PageQuery,
      Object.fromEntries(c.url.searchParams),
    );
    return conversation.subagents.agentPage(id, before, limit);
  });
}
