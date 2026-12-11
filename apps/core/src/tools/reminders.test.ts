// Reminders: a background Durable task sleeps until its time, survives a restart, then sends its message to the
// conversation, which answers it. Stopping the task cancels it.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";
import type {
  ConversationInfo,
  TaskInfo,
  Workspace,
} from "@workstation/protocol";
import { type RunningCore, startCore } from "../core.ts";
import { silentLogger } from "../logging/logger.ts";
import { allItems, assistantText, signIn, until } from "../testing/helpers.ts";
import { nextTime } from "./reminders.ts";

describe("reminders", () => {
  let home: string;
  let core: RunningCore;
  let cookie: string;

  const start = async () => {
    core = await startCore({
      home,
      port: 0,
      stubTokensPerSecond: 0,
      stubToolLineDelayMs: 0,
      log: silentLogger,
    });
    cookie = await signIn(core.url, core.home.token);
  };
  const request = async <T>(
    method: string,
    path: string,
    body?: unknown,
  ): Promise<{ status: number; body: T }> => {
    const response = await fetch(`${core.url}${path}`, {
      method,
      headers: {
        cookie,
        origin: core.url,
        ...(body === undefined ? {} : { "content-type": "application/json" }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    return { status: response.status, body: (await response.json()) as T };
  };
  const withReminders = async (): Promise<number> => {
    const id = (
      await request<ConversationInfo>("POST", "/api/conversations", {})
    ).body.id;
    await request("PUT", `/api/conversations/${id}/tools`, {
      tools: { schedule_reminder: true },
    });
    return id;
  };
  const sendTo = (id: number, text: string) =>
    request("POST", `/api/conversations/${id}/messages`, {
      clientId: randomUUID(),
      text,
    });
  const reminderOf = async (id: number): Promise<TaskInfo> =>
    until(
      async () =>
        (await request<Workspace>("GET", "/api/workspace")).body.tasks?.find(
          (task) =>
            task.conversationId === id && task.kind === "workstation.reminder",
        ),
      30_000,
      "the reminder task",
    );
  const reminded = (id: number, text: string) =>
    until(
      async () => {
        const all = await allItems(core.url, cookie, 100, id);
        const at = all.findIndex(
          (item) =>
            item.kind === "user" &&
            item.text.text === `Reminder you set earlier: ${text}`,
        );
        return at !== -1 && all[at + 1] !== undefined
          ? assistantText(all[at + 1])
          : undefined;
      },
      30_000,
      "the reminder and its answer",
    );

  before(async () => {
    home = await mkdtemp(join(tmpdir(), "workstation-reminder-test-"));
    await start();
  });

  after(async () => {
    await core.close();
    await rm(home, { recursive: true, force: true });
  });

  test("a reminder arrives as a message, and the conversation is idle until then", async () => {
    const id = await withReminders();
    await sendTo(id, "remind me in 2 seconds to give a short status");
    const task = await reminderOf(id);
    assert.equal(task.status, "sleeping");
    assert.equal(task.background, true);
    assert.ok(task.until !== undefined && task.until > Date.now());
    const info = await until(
      async () => {
        const conversation = (
          await request<Workspace>("GET", "/api/workspace")
        ).body.conversations.find((item) => item.id === id);
        return conversation?.busy === false ? conversation : undefined;
      },
      30_000,
      "the conversation idle",
    );
    assert.equal(info.busy, false);
    assert.match(
      await reminded(id, "give a short status"),
      /^Short answer to: Reminder you set earlier: give a short status/,
    );
  });

  test("a reminder waits through a restart of Core", async () => {
    const id = await withReminders();
    await sendTo(id, "remind me in 3 seconds to say a short hello");
    await reminderOf(id);
    await core.close();
    await start();
    assert.match(
      await reminded(id, "say a short hello"),
      /^Short answer to: Reminder you set earlier: say a short hello/,
    );
  });

  test("a repeating reminder comes, sleeps until the next, survives a restart, and stops", async () => {
    const id = await withReminders();
    await sendTo(
      id,
      "remind me every 5 minutes, first in 1 second, to give a short tick",
    );
    assert.match(
      await reminded(id, "give a short tick"),
      /^Short answer to: Reminder you set earlier: give a short tick/,
    );
    const repeating = async () =>
      until(
        async () =>
          (await request<Workspace>("GET", "/api/workspace")).body.tasks?.find(
            (task) =>
              task.conversationId === id &&
              task.kind === "workstation.repeating-reminder" &&
              task.status === "sleeping" &&
              (task.until ?? 0) > Date.now() + 4 * 60_000,
          ),
        30_000,
        "the next repeat",
      );
    const task = await repeating();
    await core.close();
    await start();
    assert.equal((await repeating()).id, task.id);
    const stopped = await request("POST", `/api/tasks/${task.id}/stop`);
    assert.equal(stopped.status, 200);
    await until(
      async () =>
        (await request<Workspace>("GET", "/api/workspace")).body.tasks?.some(
          (item) => item.id === task.id,
        )
          ? undefined
          : true,
      30_000,
      "the repeating reminder gone",
    );
  });

  test("the next repeat: a gap skips missed ones; a daily time is the next one to come", () => {
    const minute = 60_000;
    assert.equal(
      nextTime({ everyMs: 10 * minute }, 0, 5 * minute),
      10 * minute,
    );
    assert.equal(
      nextTime({ everyMs: 10 * minute }, 0, 35 * minute),
      40 * minute,
    );
    const morning = new Date(2026, 11, 11, 8, 0).getTime();
    const nine = nextTime({ dailyAt: "09:00" }, morning, morning);
    assert.equal(new Date(nine).getHours(), 9);
    assert.equal(new Date(nine).getDate(), 11);
    const after = nextTime({ dailyAt: "09:00" }, nine, nine);
    assert.equal(new Date(after).getDate(), 12);
    assert.equal(new Date(after).getHours(), 9);
  });

  test("stopping the task cancels the reminder", async () => {
    const id = await withReminders();
    await sendTo(id, "remind me in 600 seconds to never come");
    const task = await reminderOf(id);
    const stopped = await request("POST", `/api/tasks/${task.id}/stop`);
    assert.equal(stopped.status, 200);
    await until(
      async () =>
        (await request<Workspace>("GET", "/api/workspace")).body.tasks?.some(
          (item) => item.id === task.id,
        )
          ? undefined
          : true,
      30_000,
      "the reminder gone",
    );
  });
});
