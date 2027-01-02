// What `/api/work` answers: finished work with its words and commands, and what ran outside every answer.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import type {
  ConversationInfo,
  LiveWork,
  WorkAnswers,
  WorkApart,
  WorkPage,
  WorkSteps,
} from "@workstation/protocol";
import { onTestFinished, test } from "vitest";
import { until } from "../../testing/helpers.ts";
import { scriptedCore } from "../../testing/scripted-core.ts";

test("finished work is filtered, summed and opened down to its commands, and the rest that ran is beside it", async () => {
  const s = await scriptedCore();
  onTestFinished(() => s.close());
  const get = async <T>(path: string) => {
    const { status, body } = await s.request<T>("GET", path);
    assert.equal(status, 200, path);
    return body;
  };
  const { body: made } = await s.request<ConversationInfo>(
    "POST",
    "/api/conversations",
    { title: "Water the beds" },
  );
  const ask = async (text: string, answers: number) => {
    await s.request("POST", `/api/conversations/${made.id}/messages`, {
      clientId: randomUUID(),
      text,
    });
    return until(async () => {
      const page = await get<WorkPage>("/api/work?period=today");
      return page.answers === answers ? page : undefined;
    });
  };
  await ask(
    `call the tool read ${JSON.stringify({ path: "/nowhere/zebra.txt" })}`,
    1,
  );
  const page = await ask("hello", 2);
  assert.ok(page.tokens > 0);
  assert.equal(page.groups[0]?.key, "none");
  assert.equal(page.choices.by[0]?.key, "you");
  assert.equal(page.since?.answers !== undefined, true);
  assert.equal(page.before, undefined);

  const found = await until(async () => {
    const list = await get<WorkAnswers>(
      "/api/work/answers?q=zebra&group=conversation",
    );
    return list.answers[0]?.text === undefined ? undefined : list;
  });
  assert.equal(found.answers.length, 1);
  const [answer] = found.answers;
  assert.equal(answer?.title, "Water the beds");
  assert.equal(answer?.by, "you");
  assert.deepEqual([answer?.steps, answer?.failedSteps], [1, 1]);
  const steps = await get<WorkSteps>(`/api/work/answers/${answer?.id}`);
  assert.deepEqual(
    steps.entries.map(({ tool, outcome }) => [tool, outcome]),
    [["read", "failed"]],
  );
  const { more, answers } = await get<WorkAnswers>("/api/work/answers?count=1");
  assert.equal(more, true);
  assert.ok((answers[0]?.at ?? 0) > (answer?.at ?? 0));
  assert.equal((await get<WorkPage>("/api/work?failed=1")).answers, 0);
  assert.equal((await get<WorkPage>("/api/work?by=schedule")).tokens, 0);

  // What no answer did is there too, and the answers' own steps are not.
  assert.equal(page.apart, false);
  const db = new DatabaseSync(s.core.home.record);
  const write = db.prepare(
    "INSERT INTO record (at, kind, who, text, outcome) VALUES (?, ?, ?, ?, ?)",
  );
  write.run(Date.now(), "ran", "Weather widget", "curl forecast", "failed");
  write.run(Date.now(), "yes", "You", "Set rain to on", null);
  db.close();
  const apart = async (query: string) =>
    (await get<WorkApart>(`/api/work/apart?${query}`)).lines.map((line) =>
      "entry" in line ? line.entry.who : line.event.title,
    );
  assert.deepEqual(await apart(""), ["You", "Weather widget"]);
  assert.deepEqual(await apart("failed=1"), ["Weather widget"]);
  assert.deepEqual(await apart("q=rain"), ["You"]);
  assert.deepEqual(await apart("by=you"), ["You"]);
  assert.deepEqual(await apart("model=a/b"), []);

  assert.deepEqual(await get<LiveWork>("/api/work/live"), {});
  assert.equal((await s.request("GET", "/api/work?period=ever")).status, 400);
  assert.equal((await s.request("GET", "/api/work/answers/99")).status, 404);

  // Deleted, it is still counted under its name.
  await s.request("DELETE", `/api/conversations/${made.id}`);
  const after = await get<WorkAnswers>("/api/work/answers?q=zebra");
  assert.equal(after.answers[0]?.open, false);
  assert.equal(after.answers[0]?.title, "Water the beds");
});
