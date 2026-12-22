// What the owner clears stays cleared after a restart: the stored document drops a field that was unset.
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import type { PromptList, ToolCatalog } from "@workstation/protocol";
import { type RunningCore, startCore } from "../core.ts";
import { silentLogger } from "../logging/logger.ts";
import { signIn } from "../testing/helpers.ts";

test("cleared instructions and switches stay cleared after a restart", async (t) => {
  const home = await mkdtemp(join(tmpdir(), "workstation-cleared-test-"));
  const open = async () => {
    const core = await startCore({
      scripted: true,
      home: join(home, "data"),
      port: 0,
      log: silentLogger,
    });
    cores.push(core);
    const cookie = await signIn(core.url, core.home.token);
    const call = async <T>(
      method: string,
      path: string,
      body?: unknown,
    ): Promise<T> => {
      const response = await fetch(`${core.url}${path}`, {
        method,
        headers: {
          cookie,
          origin: core.url,
          "content-type": "application/json",
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
      assert.ok(response.ok, `${method} ${path}: ${response.status}`);
      return (await response.json()) as T;
    };
    return { core, call };
  };

  const cores: RunningCore[] = [];
  t.after(async () => {
    for (const core of cores) await core.close();
    await rm(home, { recursive: true, force: true });
  });

  const first = await open();
  await first.call("PUT", "/api/instructions", {
    instructions: "Answer in Hindi.",
  });
  await first.call("PUT", "/api/tools", { tools: { web_search: true } });
  await first.call("PUT", "/api/instructions", { instructions: "" });
  await first.call("PUT", "/api/tools", { tools: { web_search: null } });
  await first.core.close();

  const second = await open();
  assert.equal(
    (await second.call<PromptList>("GET", "/api/prompts")).everyone,
    "",
  );
  assert.deepEqual(
    (await second.call<ToolCatalog>("GET", "/api/tools")).defaults,
    {},
  );
});
