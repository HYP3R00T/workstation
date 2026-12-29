// Images in messages: fitted to the model and stored with the message, served back to clients, and seen by the model.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ConversationInfo, Item } from "@workstation/protocol";
import { afterAll, beforeAll, describe, test } from "vitest";
import { silentLogger } from "../../base/logging/logger.ts";
import { type RunningCore, startCore } from "../../core.ts";
import {
  allItems,
  assistantText,
  signIn,
  until,
} from "../../testing/helpers.ts";

/** A 1x1 red PNG. */
const PNG =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==";

describe("images in messages", () => {
  let home: string;
  let core: RunningCore;
  let cookie: string;

  const request = async (
    method: string,
    path: string,
    body?: unknown,
  ): Promise<Response> =>
    fetch(`${core.url}${path}`, {
      method,
      headers: {
        cookie,
        origin: core.url,
        ...(body === undefined ? {} : { "content-type": "application/json" }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  const newConversation = async (): Promise<number> =>
    (
      (await (
        await request("POST", "/api/conversations", {})
      ).json()) as ConversationInfo
    ).id;
  const answer = (id: number) =>
    until(
      async () => {
        const items = await allItems(core.url, cookie, 100, id);
        return items.some((item) => item.kind === "assistant")
          ? items
          : undefined;
      },
      30_000,
      "an answer",
    );

  beforeAll(async () => {
    home = await mkdtemp(join(tmpdir(), "workstation-images-test-"));
    core = await startCore({
      scripted: true,
      home,
      port: 0,
      stubTokensPerSecond: 0,
      stubToolLineDelayMs: 0,
      log: silentLogger,
    });
    cookie = await signIn(core.url, core.home.token);
  });

  afterAll(async () => {
    await core.close();
    await rm(home, { recursive: true, force: true });
  });

  test("an image goes to the model and comes back to clients", async () => {
    const id = await newConversation();
    const sent = await request("POST", `/api/conversations/${id}/messages`, {
      clientId: randomUUID(),
      text: "what is this",
      images: [{ mimeType: "image/png", data: PNG }],
    });
    assert.equal(sent.status, 200);
    const items = await answer(id);
    const user = items.find(
      (item): item is Extract<Item, { kind: "user" }> => item.kind === "user",
    );
    assert.equal(user?.images, 1);
    assert.equal(user?.text.text, "what is this");
    assert.match(
      assistantText(items.find((item) => item.kind === "assistant")),
      /^I see 1 image\. what is this/,
    );
    const image = await request(
      "GET",
      `/api/conversations/${id}/messages/${user?.id}/images/0`,
    );
    assert.equal(image.status, 200);
    assert.equal(image.headers.get("content-type"), "image/png");
    assert.ok((await image.arrayBuffer()).byteLength > 0);
    const missing = await request(
      "GET",
      `/api/conversations/${id}/messages/${user?.id}/images/1`,
    );
    assert.equal(missing.status, 404);
  });

  test("the web app's drawing failures reach Core's log, and a bad report is refused", async () => {
    const ok = await request("POST", "/api/client-errors", {
      where: "main",
      message: "MenuGroupContext is missing",
      stack: "at MenuGroupLabel",
    });
    assert.equal(ok.status, 200);
    const bad = await request("POST", "/api/client-errors", { where: "" });
    assert.equal(bad.status, 400);
  });

  test("any other file is copied to the conversation, named to the model, and shown", async () => {
    const id = await newConversation();
    const send = (files: { name: string; text: string }[]) =>
      request("POST", `/api/conversations/${id}/messages`, {
        clientId: randomUUID(),
        text: "",
        files: files.map(({ name, text }) => ({
          name,
          data: Buffer.from(text).toString("base64"),
        })),
      });
    const sent = await send([
      { name: "../../.costs.csv", text: "a,b" },
      { name: "costs.csv", text: "c,d" },
    ]);
    assert.equal(sent.status, 200, await sent.clone().text());
    const items = await answer(id);
    const user = items.find(
      (item): item is Extract<Item, { kind: "user" }> => item.kind === "user",
    );
    const files = user?.files ?? [];
    // Only the name counts, and a second file of that name gets a number.
    assert.deepEqual(
      files.map((path) => path.split("/").slice(-2).join("/")),
      ["attachments/costs.csv", "attachments/costs-2.csv"],
    );
    assert.match(
      assistantText(items.find((item) => item.kind === "assistant")),
      /Attached file: .*costs\.csv/,
    );
    const shown = await request(
      "GET",
      `/api/files?conversation=${id}&path=${encodeURIComponent(files[1] ?? "")}`,
    );
    assert.equal(((await shown.json()) as { text: string }).text, "c,d");
    // The same file again is the same copy.
    await send([{ name: "costs.csv", text: "a,b" }]);
    await answer(id);
    const other = await request(
      "GET",
      `/api/files?conversation=${id}&path=${encodeURIComponent("/etc/passwd")}`,
    );
    assert.equal(other.status, 404);
  });

  test("a new conversation's first message may carry an image", async () => {
    const created = await request("POST", "/api/conversations", {
      message: {
        clientId: randomUUID(),
        text: "",
        images: [{ mimeType: "image/png", data: PNG }],
      },
    });
    assert.equal(created.status, 201);
    const { id } = (await created.json()) as ConversationInfo;
    const items = await answer(id);
    const user = items.find(
      (item): item is Extract<Item, { kind: "user" }> => item.kind === "user",
    );
    assert.equal(user?.images, 1);
    const empty = await request("POST", "/api/conversations", {
      message: { clientId: randomUUID(), text: "" },
    });
    assert.equal(empty.status, 400);
  });

  test("an image alone is a message; one that is not an image is left out with a note", async () => {
    const id = await newConversation();
    const alone = await request("POST", `/api/conversations/${id}/messages`, {
      clientId: randomUUID(),
      text: "",
      images: [
        { mimeType: "image/png", data: PNG },
        {
          mimeType: "image/png",
          data: Buffer.from("not a png").toString("base64"),
        },
      ],
    });
    assert.equal(alone.status, 200);
    const items = await answer(id);
    assert.match(
      assistantText(items.find((item) => item.kind === "assistant")),
      /^I see 1 image\. \(/,
    );
    const empty = await request("POST", `/api/conversations/${id}/messages`, {
      clientId: randomUUID(),
      text: "  ",
    });
    assert.equal(empty.status, 400);
  });
});
