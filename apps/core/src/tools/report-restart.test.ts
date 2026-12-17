// A background agent's report survives Core stopping mid-run: after a restart the worker finishes and its answer
// still reaches the conversation that started it, once.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import type { ConversationInfo, Item } from "@workstation/protocol";
import { startCore } from "../core.ts";
import { silentLogger } from "../logging/logger.ts";
import { allItems, signIn, until } from "../testing/helpers.ts";

const options = (home: string) => ({
  scripted: true,
  home,
  port: 0,
  stubTokensPerSecond: 200,
  stubToolLineDelayMs: 0,
  log: silentLogger,
});

const isReport = (item: Item) =>
  item.kind === "user" &&
  /^Background agent \d+ answered:/.test(item.text.text);

test("a background agent's report reaches its parent after Core restarts mid-run", async () => {
  const home = await mkdtemp(join(tmpdir(), "workstation-report-restart-"));
  let core = await startCore(options(home));
  try {
    let cookie = await signIn(core.url, core.home.token);
    const request = (method: string, path: string, body?: unknown) =>
      fetch(`${core.url}${path}`, {
        method,
        headers: {
          cookie,
          origin: core.url,
          "content-type": "application/json",
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
    const id = (
      (await (
        await request("POST", "/api/conversations", {})
      ).json()) as ConversationInfo
    ).id;
    await request("PUT", `/api/conversations/${id}/tools`, {
      tools: { background_agent: true },
    });
    await request("POST", `/api/conversations/${id}/messages`, {
      clientId: randomUUID(),
      text: "in the background write a long essay on rivers",
    });
    // Stop Core once the worker has started and before it has answered.
    await until(
      async () =>
        (await allItems(core.url, cookie, 100, id)).some(
          (item) =>
            item.kind === "toolResult" && item.name === "background_agent",
        )
          ? true
          : undefined,
      30_000,
      "the spawn",
    );
    assert.ok(!(await allItems(core.url, cookie, 100, id)).some(isReport));
    await core.close();

    core = await startCore(options(home));
    cookie = await signIn(core.url, core.home.token);
    const report = await until(
      async () => (await allItems(core.url, cookie, 100, id)).find(isReport),
      60_000,
      "the report after the restart",
    );
    assert.ok(report.kind === "user" && report.text.text.length > 200);
    // Let anything late arrive, then check it came once.
    await new Promise((resolve) => setTimeout(resolve, 1500));
    assert.equal(
      (await allItems(core.url, cookie, 100, id)).filter(isReport).length,
      1,
    );
  } finally {
    await core.close();
    await rm(home, { recursive: true, force: true });
  }
});
