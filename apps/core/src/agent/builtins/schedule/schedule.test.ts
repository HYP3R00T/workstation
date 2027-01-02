// The `schedule` tool and the Schedules routes through a running Core.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type {
  ConversationInfo,
  Item,
  Project,
  Schedule,
  ScheduleList,
  Workspace,
} from "@workstation/protocol";
import { afterAll, beforeAll, describe, test } from "vitest";
import { silentLogger } from "../../../base/logging/logger.ts";
import { type RunningCore, startCore } from "../../../core.ts";
import { allItems, client, signIn, until } from "../../../testing/helpers.ts";

describe("schedules through Core", () => {
  let home: string;
  let core: RunningCore;
  let cookie: string;
  let chat: ConversationInfo;

  const request = client(() => ({ url: core.url, cookie }));
  let calls = 0;
  const tool = async (args: Record<string, unknown>) => {
    calls++;
    await request("POST", `/api/conversations/${chat.id}/messages`, {
      clientId: randomUUID(),
      text: `schedule tool ${JSON.stringify(args)}`,
    });
    const result = await until(
      async () => {
        const found = (await allItems(core.url, cookie, 100, chat.id)).filter(
          (item): item is Extract<Item, { kind: "toolResult" }> =>
            item.kind === "toolResult" && item.name === "schedule",
        );
        return found.length >= calls ? found.at(-1) : undefined;
      },
      30_000,
      "schedule result",
    );
    return {
      text: result.output.text,
      isError: result.isError === true,
    };
  };

  beforeAll(async () => {
    home = await mkdtemp(join(tmpdir(), "ws-schedule-core-"));
    core = await startCore({
      scripted: true,
      home,
      port: 0,
      stubTokensPerSecond: 0,
      stubToolLineDelayMs: 0,
      log: silentLogger,
    });
    cookie = await signIn(core.url, core.home.token);
    chat = (await request<ConversationInfo>("POST", "/api/conversations", {}))
      .body;
  });
  afterAll(async () => {
    await core.close();
    await rm(home, { recursive: true, force: true });
  });

  test("the tool is on by default", async () => {
    const groups = (
      await request<{
        groups: { id: string; tools: { enabledByDefault: boolean }[] }[];
      }>("GET", "/api/tools")
    ).body.groups;
    const group = groups.find((item) => item.id === "schedule");
    assert.ok(group);
    assert.equal(group.tools[0]?.enabledByDefault, true);
  });

  test("an agent makes, lists and cancels; the owner sees the same store", async () => {
    const made = await tool({
      action: "create",
      prompt: "$standup please",
      everyHours: 2,
      title: "Standup",
    });
    assert.equal(made.isError, false, made.text);
    assert.match(made.text, /every 2 hours/);
    assert.match(made.text, /a new conversation/);
    const listed = (await request<ScheduleList>("GET", "/api/schedules")).body;
    assert.equal(listed.schedules.length, 1);
    assert.equal(listed.schedules[0]?.prompt, "$standup please");
    const refused = await tool({
      action: "create",
      prompt: "x",
      cron: "0 9 * * *",
      everyHours: 1,
    });
    assert.equal(refused.isError, true);
    assert.match(refused.text, /exactly one/);
    const id = listed.schedules[0]?.id ?? "";
    const text = await tool({ action: "list" });
    assert.match(text.text, new RegExp(id));
    const cancelled = await tool({ action: "cancel", id });
    assert.match(cancelled.text, /Cancelled/);
    assert.deepEqual(
      (await request<ScheduleList>("GET", "/api/schedules")).body.schedules,
      [],
    );
  });

  test("an agent gives a repeating one an end", async () => {
    const day = await tool({
      action: "create",
      prompt: "look",
      everyHours: 1,
      until: "2099-12-31",
    });
    assert.equal(day.isError, false, day.text);
    const few = await tool({
      action: "create",
      prompt: "look",
      everyHours: 1,
      times: 3,
    });
    assert.match(few.text, /0 of 3 runs/);
    const { schedules } = (await request<ScheduleList>("GET", "/api/schedules"))
      .body;
    // The whole last day, here.
    assert.deepEqual(
      schedules.map((item) => item.ends),
      [
        { kind: "date", at: new Date("2099-12-31T23:59:59").getTime() },
        { kind: "runs", count: 3 },
      ],
    );
    const once = await tool({
      action: "create",
      prompt: "look",
      inMinutes: 5,
      times: 3,
    });
    assert.equal(once.isError, true);
    for (const { id } of schedules)
      await request("DELETE", `/api/schedules/${id}`);
  });

  test("a one-off made by an agent comes back to its own conversation", async () => {
    const soon = new Date(Date.now() + 3_000).toISOString();
    const made = await tool({ action: "create", prompt: "tick", at: soon });
    assert.equal(made.isError, false, made.text);
    assert.match(made.text, new RegExp(`conversation ${chat.id}`));
    await until(
      async () => {
        const items = await allItems(core.url, cookie, 100, chat.id);
        return items.some(
          (item) => item.kind === "user" && item.text.text === "tick",
        )
          ? true
          : undefined;
      },
      30_000,
      "the scheduled prompt",
    );
    const [item] = (await request<ScheduleList>("GET", "/api/schedules")).body
      .schedules;
    assert.equal(item?.done, true);
    assert.equal(item?.nextAt, undefined);
  });

  test("a time from now needs no clock, and a past time says what the time is", async () => {
    const made = await tool({ action: "create", prompt: "soon", inMinutes: 1 });
    assert.equal(made.isError, false, made.text);
    const item = (
      await request<ScheduleList>("GET", "/api/schedules")
    ).body.schedules.find((entry) => entry.prompt === "soon");
    const wait = (item?.nextAt ?? 0) - Date.now();
    assert.ok(wait > 50_000 && wait <= 60_000, String(wait));
    await request("DELETE", `/api/schedules/${item?.id}`);
    const past = await tool({
      action: "create",
      prompt: "x",
      at: "2020-01-01T00:00",
    });
    assert.equal(past.isError, true);
    assert.match(
      past.text,
      /It is now \d{4}-\d\d-\d\dT\d\d:\d\d \S+\..*inMinutes/,
    );
    assert.match(made.text, /Now: \d{4}-/);
  });

  test("a rule can be previewed before it is saved", async () => {
    const good = await request<{ nextAt?: number }>(
      "POST",
      "/api/schedules/preview",
      { when: { kind: "every", amount: 5, unit: "minutes" } },
    );
    assert.equal(good.status, 200);
    assert.ok((good.body.nextAt ?? 0) > Date.now());
    const bad = await request<{ error: string }>(
      "POST",
      "/api/schedules/preview",
      { when: { kind: "cron", expression: "99 * * * *" } },
    );
    assert.equal(bad.status, 400);
    assert.match(bad.body.error, /minute field/);
  });

  test("one on new mail that an agent makes stays off until the person switches it on", async () => {
    const made = await tool({
      action: "create",
      prompt: "Sort it",
      mail: "from:bank",
    });
    assert.equal(made.isError, false, made.text);
    assert.match(made.text, /Made, and off.*on new mail like from:bank/s);
    const { schedules } = (await request<ScheduleList>("GET", "/api/schedules"))
      .body;
    const own = schedules.find(({ when }) => when.kind === "mail");
    assert.equal(own?.enabled, false);
    // Gmail is not connected here, and the switch says so.
    const on = await request<{ error: string }>(
      "PATCH",
      `/api/schedules/${own?.id}`,
      { enabled: true },
    );
    assert.equal(on.status, 400);
    assert.match(on.body.error, /Connect gmail first/);
  });

  test("the owner makes, switches, edits and deletes over REST", async () => {
    const created = await request<Schedule>("POST", "/api/schedules", {
      prompt: "morning",
      when: { kind: "cron", expression: "0 9 * * 1-5", timezone: "UTC" },
      where: { kind: "fresh" },
      missed: "skip",
    });
    assert.equal(created.status, 201);
    assert.ok(created.body.nextAt);
    const id = created.body.id;
    const off = await request<Schedule>("PATCH", `/api/schedules/${id}`, {
      enabled: false,
    });
    assert.equal(off.body.nextAt, undefined);
    const bad = await request<{ error: string }>("POST", "/api/schedules", {
      prompt: "x",
      when: { kind: "cron", expression: "nope" },
      where: { kind: "fresh" },
    });
    assert.equal(bad.status, 400);
    assert.match(bad.body.error, /five fields/);
    const gone = await request("DELETE", `/api/schedules/${id}`);
    assert.equal(gone.status, 200);
    assert.equal((await request("DELETE", `/api/schedules/${id}`)).status, 404);
  });

  test("a deleted project takes its schedules along, and no others", async () => {
    const folder = await mkdtemp(join(home, "project-"));
    const { body: project } = await request<Project>("POST", "/api/projects", {
      name: "Passing",
      folders: [folder],
    });
    const { body: workspace } = await request<Workspace>(
      "GET",
      "/api/workspace",
    );
    const sectionId = workspace.sections.find(
      (item) => item.projectId === project.id,
    )?.id;
    const { body: inside } = await request<ConversationInfo>(
      "POST",
      "/api/conversations",
      { sectionId },
    );
    const add = async (where: Schedule["where"]) =>
      (
        await request<Schedule>("POST", "/api/schedules", {
          prompt: "look",
          when: { kind: "cron", expression: "0 9 1 1 *", timezone: "UTC" },
          where,
        })
      ).body.id;
    const its = [
      await add({ kind: "fresh", ...(sectionId ? { sectionId } : {}) }),
      await add({ kind: "conversation", conversationId: inside.id }),
    ];
    const others = [
      await add({ kind: "fresh" }),
      await add({ kind: "conversation", conversationId: chat.id }),
    ];
    assert.equal(
      (await request("DELETE", `/api/projects/${project.id}`)).status,
      200,
    );
    const { body } = await request<ScheduleList>("GET", "/api/schedules");
    const left = body.schedules.map(({ id }) => id);
    assert.deepEqual(
      [...its, ...others].filter((id) => left.includes(id)),
      others,
    );
    for (const id of others) await request("DELETE", `/api/schedules/${id}`);
  });
});
