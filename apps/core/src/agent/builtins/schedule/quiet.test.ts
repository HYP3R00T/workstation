// Quiet schedules through a running Core: the owner hears of a run only when it found something.
import assert from "node:assert/strict";
import type {
  ConversationInfo,
  InboxItem,
  Schedule,
  ScheduleList,
} from "@workstation/protocol";
import { afterAll, beforeAll, describe, test } from "vitest";
import {
  foundNothing,
  SAY_NOTHING_NEW,
} from "../../../base/shared/nothing-new.ts";
import { until } from "../../../testing/helpers.ts";
import {
  type ScriptedCore,
  scriptedCore,
} from "../../../testing/scripted-core.ts";
import { quietPrompt } from "./quiet.ts";

test("only the two words alone say that there is nothing", () => {
  for (const said of ["NOTHING NEW", "Nothing new.", "**Nothing new**\n"])
    assert.equal(foundNothing(said), true, said);
  for (const said of [
    "",
    "Nothing new, but the disk is nearly full.",
    "There is nothing new.",
    "NOTHING",
  ])
    assert.equal(foundNothing(said), false, said);
});

test("the prompt says once how to say that there is nothing", () => {
  const quiet = { quiet: true } as Schedule;
  const asked = quietPrompt(quiet, "Look at the shelf.");
  assert.ok(asked.startsWith("Look at the shelf.\n\n"));
  assert.ok(asked.endsWith(SAY_NOTHING_NEW));
  assert.equal(quietPrompt(quiet, asked), asked);
  assert.equal(quietPrompt({} as Schedule, "Look."), "Look.");
});

describe("quiet schedules", () => {
  let s: ScriptedCore;
  beforeAll(async () => {
    s = await scriptedCore();
  });
  afterAll(() => s.close());

  const make = async (prompt: string, more: object = {}) =>
    (
      await s.request<Schedule>("POST", "/api/schedules", {
        ...{ title: prompt, prompt, quiet: true },
        when: { kind: "every", amount: 1, unit: "hours" },
        where: { kind: "fresh" },
        ...more,
      })
    ).body;
  /** Runs it by hand, until it is known what came of it. */
  const run = async ({ id }: Schedule) => {
    await s.request("POST", `/api/schedules/${id}/run`);
    return until(
      async () => {
        const [newest] =
          (
            await s.request<ScheduleList>("GET", "/api/schedules")
          ).body.schedules.find((item) => item.id === id)?.runs ?? [];
        return newest?.endedAt !== undefined && newest.open === undefined
          ? newest
          : undefined;
      },
      20_000,
      "the run",
    );
  };
  const inbox = async (title: string): Promise<InboxItem[]> =>
    ((await s.workspace()).inbox ?? []).filter((item) => item.title === title);
  const answerIn = async (id: number | undefined) =>
    until(
      async () =>
        (await s.workspace()).conversations.find((item) => item.id === id)
          ?.lastAnswer,
      5000,
      "the answer",
    );

  test("nothing new is noted among its runs, and nowhere else", async () => {
    const quiet = await make("reply with: NOTHING NEW");
    const done = await run(quiet);
    assert.equal(done.nothing, true);
    assert.deepEqual(await inbox("reply with: NOTHING NEW"), []);
    const answer = await answerIn(done.conversationId);
    assert.deepEqual([answer.quiet, answer.nothing], [true, true]);
  });

  test("something reaches the owner, with what it is", async () => {
    const done = await run(await make("reply with: Two bills are due."));
    assert.equal(done.nothing, undefined);
    const [item] = await until(async () => {
      const found = await inbox("reply with: Two bills are due.");
      return found.length > 0 ? found : undefined;
    });
    assert.match(item?.text ?? "", /Two bills are due/);
    assert.equal((await answerIn(done.conversationId)).quiet, undefined);
  });

  test("a failure is not quiet, and says nothing about what is new", async () => {
    const done = await run(await make("fail with an error"));
    assert.equal(done.status, "failed");
    assert.equal(done.nothing, undefined);
    const { conversations } = await s.workspace();
    assert.ok(
      conversations.find((item) => item.id === done.conversationId)?.failure,
    );
  });

  test("one that cannot even start is told of the first time", async () => {
    const lost = await make("look", {
      where: { kind: "conversation", conversationId: 9999 },
    });
    await s.request("POST", `/api/schedules/${lost.id}/run`);
    const [item] = await inbox("look");
    assert.equal(item?.outcome, "stopped");
  });

  test("in a lasting conversation, what the owner asks there is not a run's", async () => {
    const chat = (
      await s.request<ConversationInfo>("POST", "/api/conversations", {})
    ).body;
    const quiet = await make("reply with: NOTHING NEW", {
      title: "Lasting",
      where: { kind: "conversation", conversationId: chat.id },
    });
    assert.equal((await run(quiet)).nothing, true);
    assert.equal((await answerIn(chat.id)).nothing, true);
    const before = (await answerIn(chat.id)).at;
    await s.request("POST", `/api/conversations/${chat.id}/messages`, {
      clientId: crypto.randomUUID(),
      text: "reply with: NOTHING NEW",
    });
    const answer = await until(async () => {
      const last = await answerIn(chat.id);
      return last.at > before ? last : undefined;
    });
    assert.equal(answer.quiet, undefined);
    assert.deepEqual(await inbox("Lasting"), []);
  });

  test("one that is not quiet tells at its start, as before", async () => {
    await run({
      ...(await make("reply with: NOTHING NEW", {
        quiet: false,
        title: "Loud",
      })),
    });
    assert.equal((await inbox("Loud")).length, 1);
  });
});
