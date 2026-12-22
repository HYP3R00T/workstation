// The studios that come with Workstation: found in the repository, on only where they say so, and off for good once the
// owner switches them off.
import assert from "node:assert/strict";
import { cp, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import type { StudioInfo, StudioList, Workspace } from "@workstation/protocol";
import { type RunningCore, startCore } from "../core.ts";
import { silentLogger } from "../logging/logger.ts";
import { client, signIn } from "../testing/helpers.ts";
import { findStudios, SHIPPED_STUDIOS } from "./manifest.ts";

let base: string;
let core: RunningCore;
let cookie: string;
const request = client(() => ({ url: core.url, cookie }));
const start = async () => {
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
};
const git = async () =>
  (await request<StudioList>("GET", "/api/studios")).body.studios.find(
    (item) => item.id === "git",
  );

before(async () => {
  base = await mkdtemp(join(tmpdir(), "ws-shipped-"));
  await start();
});

after(async () => {
  await core.close();
  await rm(base, { recursive: true, force: true });
});

test("the Git widgets are on at once, with no project and no process", async () => {
  const studio = await git();
  assert.equal(studio?.enabled, true);
  assert.equal(studio?.error, undefined);
  assert.notEqual(studio?.webVersion, undefined);
  assert.deepEqual(studio?.parts, ["widgets"]);
  assert.deepEqual(
    studio?.widgets?.map(({ id, studio: from }) => [id, from]),
    [
      ["git/activity", "Git"],
      ["git/pulls", "Git"],
      ["git/issues", "Git"],
    ],
  );
  const { projects } = (await request<Workspace>("GET", "/api/workspace")).body;
  assert.equal(
    projects.some((project) => project.studio === "git"),
    false,
  );
  // The others wait to be switched on.
  const { studios } = (await request<StudioList>("GET", "/api/studios")).body;
  assert.deepEqual(
    studios.filter((item) => item.enabled).map((item) => item.id),
    ["git"],
  );
});

test("switched off, it stays off after a restart", async () => {
  await request<StudioInfo>("PUT", "/api/studios/git", { enabled: false });
  await core.close();
  await start();
  assert.equal((await git())?.enabled, false);
});

test("a studio from elsewhere cannot say that it is on", async () => {
  const elsewhere = join(base, "elsewhere");
  await cp(join(SHIPPED_STUDIOS, "git"), join(elsewhere, "git"), {
    recursive: true,
  });
  const [found] = await findStudios([elsewhere]);
  assert.equal(found?.manifest?.id, "git");
  assert.equal(found?.manifest?.on, undefined);
});
