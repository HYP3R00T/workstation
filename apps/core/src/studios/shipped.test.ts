// The studios that come with Workstation: found in the repository, and off until the owner switches them on.
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import type { StudioInfo, StudioList } from "@workstation/protocol";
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
  assert.deepEqual(studios.map(({ id }) => id).sort(), [
    "board",
    "scratch-pad",
    "video",
  ]);
  assert.deepEqual(
    studios.filter(({ enabled }) => enabled),
    [],
  );
});

test("the board and the scratch pad ask for nothing and run at once", async () => {
  for (const [id, action, args, route, found] of [
    [
      "board",
      "add_card",
      { title: "Call", start: "2026-12-23" },
      "/board",
      '"start":"2026-12-23"',
    ],
    ["scratch-pad", "add_notes", { texts: ["Idea"] }, "/items", '"Idea"'],
  ] as const) {
    const path = `/api/studios/${id}`;
    const on = (await request<StudioInfo>("PUT", path, { enabled: true })).body;
    assert.deepEqual(
      [on.running, on.error, on.webVersion],
      [true, undefined, 1],
    );
    await request("POST", `${path}/actions/${action}`, { args });
    const { body } = await request("GET", `${path}/api${route}`);
    assert.ok(JSON.stringify(body).includes(found), JSON.stringify(body));
  }
});
