// The studios that come with Workstation: found in the repository, and off until the owner switches them on.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import type {
  ConversationInfo,
  StudioInfo,
  StudioList,
  Workspace,
} from "@workstation/protocol";
import { type RunningCore, startCore } from "../core.ts";
import { silentLogger } from "../logging/logger.ts";
import { client, signIn, until } from "../testing/helpers.ts";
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

test("the video studio says who made a version from a cut", async () => {
  const folder = join(base, "videos");
  await mkdir(folder);
  const file = join(folder, "talk.mp4");
  try {
    execFileSync("ffmpeg", [
      ...["-v", "error", "-f", "lavfi", "-i", "testsrc=s=64x64:r=5:d=4"],
      ...["-pix_fmt", "yuv420p", file],
    ]);
  } catch {
    return; // No ffmpeg here.
  }
  const path = "/api/studios/video";
  const wants = (await request<StudioList>("GET", "/api/studios")).body.studios;
  const { projectId } = (
    await request<StudioInfo>("PUT", path, {
      enabled: true,
      agreed: wants.find(({ id }) => id === "video")?.asks?.mark,
    })
  ).body;
  await request("PATCH", `/api/projects/${projectId}`, { folders: [folder] });
  const made = await until(async () => {
    const { status, body } = await request<{ id: string }>(
      "POST",
      `${path}/api/videos`,
      { title: "Talk", path: file },
    );
    return status === 200 ? body : undefined;
  });
  const cut = (to: number) =>
    request("POST", `${path}/actions/cut`, {
      args: { video: made.id, pieces: [{ from: 0, to }] },
    });
  const versions = (count: number) =>
    until(async () => {
      const { body } = await request<{
        videos: { versions: { by: string }[] }[];
      }>("GET", `${path}/api/library`);
      const found = body.videos[0]?.versions ?? [];
      return found.length === count ? found.map(({ by }) => by) : undefined;
    });
  await cut(3);
  await request("POST", `${path}/actions/render`, { args: { video: made.id } });
  assert.deepEqual(await versions(2), ["owner", "owner"]);
  await cut(2);
  const { sections } = (await request<Workspace>("GET", "/api/workspace")).body;
  await request<ConversationInfo>("POST", "/api/conversations", {
    sectionId: sections.find((item) => item.projectId === projectId)?.id,
    message: {
      clientId: randomUUID(),
      text: `call the tool video_render ${JSON.stringify({ video: made.id })}`,
    },
  });
  assert.deepEqual(await versions(3), ["owner", "owner", "agent"]);
});
