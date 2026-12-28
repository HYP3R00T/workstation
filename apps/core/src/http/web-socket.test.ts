import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ServerEvent } from "@workstation/protocol";
import { afterAll, beforeAll, test } from "vitest";
import { silentLogger } from "../base/logging/logger.ts";
import { type RunningCore, startCore } from "../core.ts";
import { signIn, until } from "../testing/helpers.ts";
import { frame } from "./web-socket.ts";

let home: string;
let core: RunningCore;
let cookie: string;
const start = () =>
  startCore({ scripted: true, home, port: 0, log: silentLogger });

beforeAll(async () => {
  home = await mkdtemp(join(tmpdir(), "ws-socket-test-"));
  core = await start();
  cookie = await signIn(core.url, core.home.token);
});

afterAll(async () => {
  await core.close();
  await rm(home, { recursive: true, force: true });
});

/** A page's live line, as a browser opens it. */
function line(path: string, headers: Record<string, string>) {
  const events: ServerEvent[] = [];
  let state = "opening";
  // Node's own WebSocket takes headers, which a browser sets by itself.
  const socket = new WebSocket(`${core.url.replace("http", "ws")}${path}`, {
    headers,
  } as never);
  socket.onopen = () => {
    state = "open";
  };
  socket.onmessage = ({ data }) => events.push(JSON.parse(data as string));
  socket.onclose = () => {
    state = state === "open" ? "ended" : "refused";
  };
  const reaches = (wanted: string) =>
    until(() => state === wanted || undefined, 5_000, `it to be ${wanted}`);
  const first = (type: ServerEvent["type"]) =>
    until(() => events.find((event) => event.type === type), 5_000, type);
  return { socket, reaches, first };
}

test("a page hears of the workspace and its conversation, and may leave", async () => {
  const page = line("/api/events", { cookie, origin: core.url });
  await page.first("snapshot");
  await page.first("workspace");
  await page.first("providers");
  page.socket.close();
  await page.reaches("ended");
});

test("without a sign-in, or from another site, there is no line", async () => {
  await line("/api/events", { origin: core.url }).reaches("refused");
  for (const origin of ["https://example.com", "null"])
    await line("/api/events", { cookie, origin }).reaches("refused");
  // An address that has no line answers as it always does, which a WebSocket takes for a no.
  await line("/api/tools", { cookie, origin: core.url }).reaches("refused");
});

test("a line that fails once it is open ends", async () => {
  await line("/api/terminals/none/stream", {
    cookie,
    origin: core.url,
  }).reaches("ended");
});

test("signing out ends that browser's lines", async () => {
  const other = await signIn(core.url, core.home.token);
  const [mine, theirs] = [cookie, other].map((cookie) =>
    line("/api/events?conversation=none", { cookie, origin: core.url }),
  );
  assert.ok(mine && theirs);
  await Promise.all([mine.first("workspace"), theirs.first("workspace")]);
  await fetch(`${core.url}/api/logout`, {
    method: "POST",
    headers: { cookie: other, origin: core.url },
  });
  await theirs.reaches("ended");
  assert.equal(mine.socket.readyState, WebSocket.OPEN);
  mine.socket.close();
});

test("Core's stop ends every line, and waits for none", async () => {
  const page = line("/api/events", { cookie, origin: core.url });
  await page.first("workspace");
  const began = performance.now();
  await core.close();
  await page.reaches("ended");
  assert.ok(performance.now() - began < 5_000);
  core = await start();
});

test("a frame says its length in the three ways there are", () => {
  for (const [length, head] of [
    [125, 2],
    [126, 4],
    [65_535, 4],
    [65_536, 10],
  ] as const) {
    const made = frame("x".repeat(length));
    assert.equal(made.length, length + head);
    const said =
      head === 2
        ? made[1]
        : head === 4
          ? made.readUInt16BE(2)
          : Number(made.readBigUInt64BE(2));
    assert.equal(said, length);
  }
  assert.equal(frame("é")[1], 2, "counted in bytes");
});
