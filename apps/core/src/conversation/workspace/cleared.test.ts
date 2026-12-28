// What the owner clears stays cleared after a restart: the stored document drops a field that was unset.
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ToolCatalog, Workspace } from "@workstation/protocol";
import { onTestFinished, test } from "vitest";
import { silentLogger } from "../../base/logging/logger.ts";
import { type RunningCore, startCore } from "../../core.ts";
import { client, signIn } from "../../testing/helpers.ts";

test("a cleared name and switches stay cleared after a restart", async () => {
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
    const call = client(() => ({ url: core.url, cookie }));
    return { core, call };
  };

  const cores: RunningCore[] = [];
  onTestFinished(async () => {
    for (const core of cores) await core.close();
    await rm(home, { recursive: true, force: true });
  });

  const first = await open();
  await first.call("PATCH", "/api/personalization", { nickname: "Raj" });
  await first.call("PUT", "/api/tools", { tools: { codemode: true } });
  await first.call("PATCH", "/api/personalization", { nickname: "" });
  await first.call("PUT", "/api/tools", { tools: { codemode: null } });
  await first.core.close();

  const second = await open();
  assert.equal(
    (await second.call<Workspace>("GET", "/api/workspace")).body
      .personalization,
    undefined,
  );
  assert.deepEqual(
    (await second.call<ToolCatalog>("GET", "/api/tools")).body.defaults,
    {},
  );
});
