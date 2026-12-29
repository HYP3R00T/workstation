// A studio runs in a process of its own: what goes wrong in one reaches neither Core nor the others, a crashed one is
// started again a few times, and a stop leaves nothing of it.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import {
  cp,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  readlink,
  rm,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import type {
  ActivityEvent,
  StudioInfo,
  StudioProblems,
  Workspace,
} from "@workstation/protocol";
import { afterAll, beforeAll, test } from "vitest";
import { silentLogger } from "../../../base/logging/logger.ts";
import { type RunningCore, startCore } from "../../../core.ts";
import { isHeld } from "../../../safety/fence/hold.ts";
import { room } from "../../../safety/fence/room.ts";
import { client, signIn, until } from "../../../testing/helpers.ts";

const FIXTURES = fileURLToPath(new URL("../fixtures", import.meta.url));
const MAIN = fileURLToPath(new URL("../../../main.ts", import.meta.url));

type State = { starts: number[]; folders: string[] };

let base: string;
let core: RunningCore;
let cookie: string;
const request = client(() => ({ url: core.url, cookie }));
const info = async () =>
  (await request<StudioInfo>("GET", "/api/studios/rough")).body;
const rough = <T>(method: string, path: string, body?: unknown) =>
  request<T>(method, `/api/studios/rough/api${path}`, body);
const state = async () => (await rough<State>("GET", "/state")).body;
const count = () => request("GET", "/api/studios/hello/api/count");
const running = () =>
  until(async () => ((await info()).running ? true : undefined), 15_000, "it");
/** The programs that run in a studio's data folder: inside, their numbers are others. */
const inside = async (data = core.data.studioData): Promise<string[]> => {
  const found: string[] = [];
  for (const pid of await readdir("/proc")) {
    if (!/^\d+$/.test(pid)) continue;
    const at = await readlink(`/proc/${pid}/cwd`).catch(() => "");
    if (at === join(data, "rough")) found.push(pid);
  }
  return found;
};
/** Waits until none of these run any more. */
const gone = (pids: string[], data?: string) =>
  until(
    async () =>
      (await inside(data)).some((pid) => pids.includes(pid)) ? undefined : true,
    10_000,
    `the end of ${pids.join(", ")}`,
  );

beforeAll(async () => {
  base = await mkdtemp(join(tmpdir(), "ws-studio-process-"));
  const studios = join(base, "data", "studios");
  await mkdir(studios, { recursive: true });
  await cp(FIXTURES, studios, { recursive: true });
  core = await startCore({
    scripted: true,
    home: join(base, "data"),
    port: 0,
    log: silentLogger,
    picker: null,
    userHome: join(base, "home"),
    studios: { watch: false, pauses: [100, 400], stuckMs: 1_500 },
  });
  cookie = await signIn(core.url, core.home.token);
  for (const id of ["hello", "rough"]) {
    const on = await request<StudioInfo>("PUT", `/api/studios/${id}`, {
      enabled: true,
    });
    assert.equal(on.body.running, true, on.body.error);
  }
});

afterAll(async () => {
  await core.close();
  await rm(base, { recursive: true, force: true });
});

test("an error thrown in a studio's timer ends only that studio, which starts again", async () => {
  const before = await state();
  await rough("POST", "/crash", { always: false });
  const down = await until(
    async () => {
      const now = await info();
      return now.error === undefined ? undefined : now;
    },
    5_000,
    "the crash",
  );
  assert.match(down.error ?? "", /crashed.*boom in a timer/);
  assert.equal((await count()).status, 200);
  await running();
  const now = await state();
  assert.equal(now.starts.length, before.starts.length + 1);
  assert.equal((await info()).error, undefined);
});

const jobs = async () => (await info()).jobs ?? [];
const job = (id: number, state: string) =>
  until(
    async () =>
      (await jobs()).find((item) => item.id === id && item.state === state),
    15_000,
    `job ${id} to be ${state}`,
  );
const count4 = async (body: object) =>
  (await rough<number>("POST", "/count", body)).body;

test("a job says how far it is, waits its turn, and is stopped by the person", async () => {
  const first = await count4({ hold: 2 });
  const second = await count4({});
  const held = await until(
    async () => (await jobs()).find(({ progress }) => progress === 0.5),
    5_000,
    "its progress",
  );
  assert.equal(held.text, "At 2");
  assert.equal(held.label, "Count");
  await job(second, "waiting");
  const stop = () =>
    request("POST", `/api/studios/rough/jobs/${first}/stop`, {});
  assert.equal((await stop()).status, 200);
  await job(first, "stopped");
  assert.equal((await job(second, "done")).text, "From 0 to 4");
  assert.equal((await stop()).status, 404);
  const { events } = (
    await request<{ events: ActivityEvent[] }>("GET", "/api/activity")
  ).body;
  assert.deepEqual(
    events
      .filter(({ kind }) => kind === "job")
      .map(({ title, outcome }) => [title, outcome]),
    [
      ["Rough studio: Count", "answered"],
      ["Rough studio: Count", "stopped"],
    ],
  );
});

test("a job that a restart or a crash cut off goes on from what it saved", async () => {
  for (const cut of ["/reload", "/api/crash"]) {
    const id = await count4({ hold: 2 });
    await until(
      async () => (await jobs()).find(({ progress }) => progress === 0.5),
      5_000,
      "its progress",
    );
    await request("POST", `/api/studios/rough${cut}`, { always: false });
    assert.equal((await job(id, "done")).text, "From 2 to 4");
    await running();
  }
});

test("Stop everything stops the jobs too", async () => {
  const id = await count4({ hold: 2 });
  await job(id, "running");
  await request("POST", "/api/stop-everything", {});
  await job(id, "stopped");
});

test("one that keeps crashing waits longer each time, then stays off until it is reloaded", async () => {
  await request("POST", "/api/studios/rough/reload");
  await rough("POST", "/crash", { always: true });
  const off = await until(
    async () => {
      const now = await info();
      return /stays off/.test(now.error ?? "") ? now : undefined;
    },
    10_000,
    "it to stay off",
  );
  assert.match(off.error ?? "", /It crashed 3 times.*boom in a timer/);
  assert.equal(off.running, false);
  const refused = await rough<{ error: string }>("GET", "/state");
  assert.equal(refused.status, 503);
  assert.match(refused.body.error, /boom in a timer/);
  const folder = join(core.data.studioData, "rough");
  const starts = JSON.parse(
    await readFile(join(folder, "starts.json"), "utf8"),
  ) as number[];
  const [a = 0, b = 0, c = 0] = starts.slice(-3);
  assert.ok(b - a >= 100 && c - b >= 400, `${b - a} ms, then ${c - b} ms`);
  await rm(join(folder, "always.json"));
  await request("POST", "/api/studios/rough/reload");
  assert.equal((await info()).running, true);
  assert.equal((await info()).error, undefined);
});

test("its errors are kept, with where in its code they came from", async () => {
  const { problems } = (
    await request<StudioProblems>("GET", "/api/studios/rough/problems")
  ).body;
  const [crash] = problems;
  assert.equal(crash?.kind, "run");
  assert.equal(crash?.message, "It crashed: boom in a timer");
  assert.equal(crash?.times, 5);
  assert.match(crash?.stack ?? "", /rough\/core\/index\.ts:\d+/);
});

test("a job that ends the studio each time is given up", async () => {
  const id = await count4({ crash: true });
  await until(
    async () => /stays off/.test((await info()).error ?? "") || undefined,
    10_000,
    "its last try",
  );
  await request("POST", "/api/studios/rough/reload");
  assert.match((await job(id, "failed")).text ?? "", /cut off 3 times/);
  await running();
});

test("a studio that never pauses holds up nothing else, and is ended", async () => {
  const pids = await inside();
  assert.notEqual(pids.length, 0);
  const looping = rough<{ error: string }>("POST", "/loop");
  await new Promise((done) => setTimeout(done, 100));
  let slowest = 0;
  for (let i = 0; i < 10; i++) {
    const started = performance.now();
    assert.equal((await count()).status, 200);
    slowest = Math.max(slowest, performance.now() - started);
  }
  assert.ok(slowest < 500, `the slowest answer took ${slowest} ms`);
  const answer = await looping;
  assert.equal(answer.status, 500);
  assert.match(answer.body.error, /runs without a pause/);
  await gone(pids);
  await running();
});

test("a studio that ends its own process is started again too", async () => {
  await request("POST", "/api/studios/rough/reload");
  const answer = await rough<{ error: string }>("GET", "/leave");
  assert.match(answer.body.error, /exit code 3/);
  await running();
});

const limit = async (on: boolean) => {
  const { body } = await request<{ revision: string }>(
    "GET",
    "/api/preferences",
  );
  const answer = await request("PATCH", "/api/preferences", {
    revision: body.revision,
    set: { "limits.on": on },
  });
  assert.equal(answer.status, 200);
};

test("a studio that fills its memory ends alone, says why, and starts again", {
  tags: ["fills-memory"],
}, async (context) => {
  // Where Linux holds nothing to a limit, it would fill the computer's.
  if (!isHeld()) context.skip();
  // It runs already: turning limits on reaches it.
  await limit(true);
  await until(
    async () =>
      JSON.stringify(room.ofStudio("rough")) === "{}" ? undefined : true,
    2_000,
    "the limit",
  );
  await room.set();
  const answer = await rough<{ error: string }>("POST", "/fill");
  assert.equal(answer.status, 500);
  assert.match(answer.body.error, /its limit of 512 MB/);
  assert.equal((await count()).status, 200);
  await running();
});

test("a new job waits while memory is short, and says so", async () => {
  await limit(true);
  const { measure } = room;
  room.measure = () => 1024 ** 4;
  let id: number;
  try {
    id = await count4({});
    const waiting = await until(
      async () => (await jobs()).find((item) => item.id === id && item.text),
      5_000,
      "the reason it waits",
    );
    assert.deepEqual(
      [waiting.state, waiting.text],
      ["waiting", "Waiting for memory"],
    );
  } finally {
    room.measure = measure;
  }
  await limit(false);
  assert.equal((await job(id, "done")).text, "From 0 to 4");
});

test("it knows the folders its project has now", async () => {
  const extra = join(base, "extra");
  await mkdir(extra);
  const { projects } = (await request<Workspace>("GET", "/api/workspace")).body;
  const project = projects.find((item) => item.studio === "rough");
  assert.ok(project);
  await request("PATCH", `/api/projects/${project.id}`, {
    folders: [...project.folders, extra],
  });
  assert.deepEqual((await state()).folders, [...project.folders, extra]);
});

test("switching it off runs its onStop, and ends its process and the programs it started", async () => {
  const before = await inside();
  await rough("POST", "/program");
  const pids = await inside();
  assert.ok(pids.length > before.length && before.length > 0);
  await request("PUT", "/api/studios/rough", { enabled: false });
  await gone(pids);
  const stopped = join(core.data.studioData, "rough", "stopped.json");
  assert.equal(await readFile(stopped, "utf8"), "true\n");
  await request("PUT", "/api/studios/rough", { enabled: true });
});

test("Core's stop ends a studio that never pauses, and one is ended even when Core is killed", async () => {
  const home = join(base, "second");
  await mkdir(join(home, "studios"), { recursive: true });
  await cp(join(FIXTURES, "rough"), join(home, "studios", "rough"), {
    recursive: true,
  });
  for (const signal of ["SIGINT", "SIGKILL"] as const) {
    const child = spawn(process.execPath, [MAIN, "--port", "0"], {
      env: {
        ...process.env,
        WORKSTATION_HOME: home,
        WORKSTATION_DATA: join(home, "mine"),
        WORKSTATION_SCRIPTED: "1",
      },
      stdio: "ignore",
    });
    const ended = new Promise((done) => child.once("exit", done));
    const url = await until(
      async () => {
        const text = await readFile(join(home, "core.json"), "utf8").catch(
          () => "{}",
        );
        const found = JSON.parse(text) as { pid?: number; url?: string };
        return found.pid === child.pid ? found.url : undefined;
      },
      20_000,
      "the second Core",
    );
    const own = await signIn(url, join(home, "core", "token"));
    const ask = client(() => ({ url, cookie: own }));
    await ask("PUT", "/api/studios/rough", { enabled: true });
    const path = "/api/studios/rough/api";
    void ask("POST", `${path}/loop`).catch(() => {});
    await new Promise((done) => setTimeout(done, 200));
    const data = join(
      home,
      "mine",
      relative(core.data.root, core.data.studioData),
    );
    const pids = await inside(data);
    assert.notEqual(pids.length, 0);
    child.kill(signal);
    await ended;
    await gone(pids, data);
  }
});
