// Where the widgets sit, through Core's API as a page uses it.
import assert from "node:assert/strict";
import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { StudioInfo, WidgetState } from "@workstation/protocol";
import { afterAll, beforeAll, test } from "vitest";
import { silentLogger } from "../../base/logging/logger.ts";
import { type RunningCore, startCore } from "../../core.ts";
import { client, EventStream, signIn } from "../../testing/helpers.ts";

let base: string;
let core: RunningCore;
let cookie: string;

const start = async () => {
  core = await startCore({
    scripted: true,
    home: join(base, "machine"),
    port: 0,
    studios: { watch: false },
    picker: null,
    userHome: join(base, "home"),
    log: silentLogger,
  });
  cookie = await signIn(core.url, core.home.token);
};
const request = client(() => ({ url: core.url, cookie }));
const surfaces = async () =>
  (await request<WidgetState>("GET", "/api/widgets")).body.surfaces;
const arrange = (surface: string, layout?: unknown) =>
  request("PUT", "/api/surfaces", { surface, layout });

beforeAll(async () => {
  base = await mkdtemp(join(tmpdir(), "ws-widgets-"));
  await start();
});

afterAll(async () => {
  await core.close();
  await rm(base, { recursive: true, force: true });
});

test("a brand new studio's widget goes on Home and on a project's page, open pages are told, and it stays there", async () => {
  await cp(
    join(import.meta.dirname, "../studios/fixtures/hello"),
    join(core.data.studioCode, "hello"),
    { recursive: true },
  );
  await request("PUT", "/api/studio-folders", { folders: [] });
  const on = await request<StudioInfo>("PUT", "/api/studios/hello", {
    enabled: true,
  });
  const widget = on.body.widgets?.[0];
  assert.deepEqual(widget, {
    id: "hello/count",
    title: "Count",
    icon: "hash",
    size: [3, 2],
    studio: "Hello studio",
  });
  const placed = { widget: widget.id, size: widget.size };
  const stream = await EventStream.open(core.url, cookie);
  assert.equal((await arrange("home", [placed])).status, 200);
  await stream.next(
    "widgets",
    ({ state }) => state.surfaces.home?.[0]?.widget === "hello/count",
  );
  await stream.close();
  await arrange(`project:${on.body.projectId}`, [placed, placed]);
  await core.close();
  await start();
  assert.deepEqual(await surfaces(), {
    home: [placed],
    // On a page once.
    [`project:${on.body.projectId}`]: [placed],
  });
});

test("a surface goes back to how it starts, and a size or a page that cannot be is refused", async () => {
  await arrange("home");
  assert.equal((await surfaces()).home, undefined);
  const widget = "own/usage";
  assert.equal(
    (await arrange("home", [{ widget, size: [13, 1] }])).status,
    400,
  );
  assert.equal((await arrange("kitchen", [])).status, 400);
  assert.equal(
    "home" in JSON.parse(await readFile(core.data.surfaces, "utf8")),
    false,
  );
});

test("a layout from before Workstation's own were files keeps its widgets", async () => {
  await core.close();
  await writeFile(
    core.data.surfaces,
    JSON.stringify({
      home: [
        { widget: "git/pulls", size: [4, 3] },
        { widget: "app/usage", size: [6, 2] },
        { widget: "hello/count", size: [3, 2] },
      ],
    }),
  );
  await start();
  assert.deepEqual(
    (await surfaces()).home?.map(({ widget }) => widget),
    ["own/pull-requests", "own/usage", "hello/count"],
  );
});
