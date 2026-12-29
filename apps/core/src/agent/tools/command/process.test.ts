// Background commands as processes: their output, their end, and that nothing they started outlives them.
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, test } from "vitest";
import { until } from "../../../testing/helpers.ts";
import { type CommandRecord, Commands } from "./process.ts";

let folder: string;
beforeAll(async () => {
  folder = await mkdtemp(join(tmpdir(), "ws-commands-"));
});
afterAll(() => rm(folder, { recursive: true, force: true }));

const alive = (pid: number) => {
  try {
    process.kill(pid, 0);
    // A zombie is gone for our purpose.
    return !/^\d+ \(.*\) Z/.test(
      execFileSync("cat", [`/proc/${pid}/stat`], { encoding: "utf8" }),
    );
  } catch {
    return false;
  }
};

const run = (
  commands: Commands,
  id: number,
  command: string,
  timeoutMs?: number,
) =>
  commands.start(id, {
    conversationId: 1,
    command,
    cwd: folder,
    env: { GREETING: "hello" },
    timeoutMs,
  });

const pidIn = async (commands: Commands, id: number) =>
  until(async () => {
    const pid = Number((await commands.read(id, 5)).text.trim());
    return pid > 0 ? pid : undefined;
  });

test("a command runs on, is read in parts, and tells when it ended", async () => {
  const commands = new Commands(join(folder, "one"));
  const ended = new Promise<CommandRecord>((resolve) => {
    commands.onEnd = resolve;
  });
  const record = run(
    commands,
    1,
    'echo "$GREETING"; sleep 0.4; echo bye; exit 3',
  );
  assert.equal(record.endedAt, undefined);
  // The same task again does not start it twice.
  assert.equal(run(commands, 1, "echo twice"), record);
  await until(async () =>
    (await commands.read(1, 5)).text === "hello" ? true : undefined,
  );
  const last = await ended;
  assert.deepEqual([last.how, last.code], ["exited", 3]);
  assert.equal((await commands.read(1)).text, "bye\n");
  assert.equal((await commands.read(1)).text, "");
  // Another Core reads what it left.
  assert.equal(new Commands(join(folder, "one")).get(1)?.code, 3);
});

test("stop, a time limit and Core's end take everything it started", async () => {
  const commands = new Commands(join(folder, "two"));
  run(commands, 1, "sleep 60 & echo $!; wait");
  const first = await pidIn(commands, 1);
  await commands.stop(1);
  assert.equal(commands.get(1)?.how, "stopped");
  await until(() => (alive(first) ? undefined : true));

  run(commands, 2, "sleep 60 & echo $!; wait", 300);
  const second = await pidIn(commands, 2);
  await until(() =>
    commands.get(2)?.how === "timeout" && !alive(second) ? true : undefined,
  );

  // One that ends by itself takes along what it left running.
  run(commands, 3, "sleep 60 & echo $!");
  const third = await pidIn(commands, 3);
  await until(() =>
    commands.get(3)?.how === "exited" && !alive(third) ? true : undefined,
  );

  run(commands, 4, "sleep 60 & echo $!; wait");
  const fourth = await pidIn(commands, 4);
  await commands.close();
  assert.equal(commands.get(4)?.how, "core");
  await until(() => (alive(fourth) ? undefined : true));
});

test("a Core that is killed leaves nothing running", async () => {
  const own = join(folder, "three");
  const script = `
    const { Commands } = await import(${JSON.stringify(new URL("./process.ts", import.meta.url).href)});
    const commands = new Commands(${JSON.stringify(own)});
    commands.start(1, { conversationId: 1, command: "trap '' TERM; sleep 60 & echo $!; wait", cwd: ${JSON.stringify(folder)}, env: {} });
    setInterval(() => {}, 1000);
  `;
  const core = spawn(process.execPath, ["--input-type=module", "-e", script], {
    stdio: "ignore",
  });
  const pid = await until(async () => {
    const text = await readFile(join(own, "1.log"), "utf8").catch(() => "");
    return Number(text.trim()) || undefined;
  });
  assert.ok(alive(pid));
  core.kill("SIGKILL");
  await until(() => (alive(pid) ? undefined : true));
  assert.equal(new Commands(own).get(1)?.how, "core");
});
