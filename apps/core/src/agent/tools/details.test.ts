import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ToolCatalog, ToolSourceFile } from "@workstation/protocol";
import { afterAll, beforeAll, describe, test } from "vitest";
import { silentLogger } from "../../base/logging/logger.ts";
import { type RunningCore, startCore } from "../../core.ts";
import { signIn } from "../../testing/helpers.ts";

describe("tool details for Preferences", () => {
  let base: string;
  let core: RunningCore;
  let cookie: string;
  const get = async <T>(path: string) => {
    const response = await fetch(`${core.url}${path}`, { headers: { cookie } });
    return { status: response.status, body: (await response.json()) as T };
  };

  beforeAll(async () => {
    base = await mkdtemp(join(tmpdir(), "workstation-tool-details-"));
    core = await startCore({
      scripted: true,
      home: join(base, "data"),
      port: 0,
      stubTokensPerSecond: 0,
      log: silentLogger,
      picker: null,
      userHome: join(base, "home"),
    });
    cookie = await signIn(core.url, core.home.token);
  });

  afterAll(async () => {
    await core.close();
    await rm(base, { recursive: true, force: true });
  });

  test("each tool has its schema and origin, and its code can be read", async () => {
    const catalog = (await get<ToolCatalog>("/api/tools")).body;
    const tools = catalog.groups.flatMap((group) => group.tools);
    const read = tools.find((tool) => tool.name === "read");
    assert.match(read?.origin?.source ?? "", /^@earendil-works\/pi-durable@/);
    assert.ok(read?.parameters !== undefined);
    const ask = tools.find((tool) => tool.name === "ask_human");
    assert.equal(ask?.origin?.source, "Core");
    const source = await get<ToolSourceFile>("/api/tools/source?name=read");
    assert.equal(source.status, 200);
    assert.ok(source.body.text.length > 0);
    const own = await get<ToolSourceFile>("/api/tools/source?name=ask_human");
    assert.match(own.body.text, /ask_human/);
    const missing = await get("/api/tools/source?name=nothing");
    assert.equal(missing.status, 404);
  });
});
