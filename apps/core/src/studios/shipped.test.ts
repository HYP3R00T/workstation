// The studios that come with Workstation: found in the repository, and off until the owner switches them on.
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import type { StudioList } from "@workstation/protocol";
import { type RunningCore, startCore } from "../core.ts";
import { silentLogger } from "../logging/logger.ts";
import { client, signIn } from "../testing/helpers.ts";
import { SHIPPED_STUDIOS } from "./manifest.ts";

let base: string;
let core: RunningCore;
let cookie: string;
const request = client(() => ({ url: core.url, cookie }));

before(async () => {
  base = await mkdtemp(join(tmpdir(), "ws-shipped-"));
  core = await startCore({
    scripted: true,
    home: join(base, "data"),
    port: 0,
    log: silentLogger,
    picker: null,
    userHome: join(base, "home"),
    studios: { watch: false, shipped: SHIPPED_STUDIOS },
  });
  cookie = await signIn(core.url, core.home.token);
});

after(async () => {
  await core.close();
  await rm(base, { recursive: true, force: true });
});

test("they are there, and wait to be switched on", async () => {
  const { studios } = (await request<StudioList>("GET", "/api/studios")).body;
  assert.equal(
    studios.some(({ id }) => id === "video"),
    true,
  );
  assert.deepEqual(
    studios.filter(({ enabled }) => enabled),
    [],
  );
});
