// Kill Core with SIGKILL in the middle of an answer, start it again, and check that the conversation continues: the
// answer is written again in full, the retried send does not run twice, and the browser session still works.
import assert from "node:assert/strict";
import { type ChildProcess, spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, test } from "vitest";
import { longAnswer } from "./scripted/answers.ts";
import { resolveHome } from "./storage/home.ts";
import {
  allItems,
  assistantText,
  EventStream,
  send,
  signIn,
  until,
} from "./testing/helpers.ts";

const main = fileURLToPath(new URL("./main.ts", import.meta.url));
const children = new Set<ChildProcess>();

afterAll(() => {
  for (const child of children) child.kill("SIGKILL");
});

type Started = { child: ChildProcess; url: string; output: () => string };

/** Starts Core as its own process and waits for its address, or for it to exit. */
async function startProcess(home: string): Promise<Started> {
  const child = spawn(process.execPath, [main, "--port", "0"], {
    env: {
      ...process.env,
      WORKSTATION_HOME: home,
      WORKSTATION_SCRIPTED: "1",
      WORKSTATION_STUB_TPS: "150",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  children.add(child);
  let output = "";
  child.stdout?.on("data", (chunk) => {
    output += chunk;
  });
  child.stderr?.on("data", (chunk) => {
    output += chunk;
  });
  let exited = false;
  child.once("exit", () => {
    exited = true;
    children.delete(child);
  });
  const url = await until(
    () => {
      if (exited) throw new Error(`Core exited:\n${output}`);
      return /listening on (http:\/\/\S+)/.exec(output)?.[1];
    },
    15_000,
    "Core to listen",
  );
  return { child, url, output: () => output };
}

function exitCode(child: ChildProcess): Promise<number | null> {
  return new Promise((resolve) => child.once("exit", (code) => resolve(code)));
}

test("Core continues a conversation after kill -9", async () => {
  const home = await mkdtemp(join(tmpdir(), "workstation-recovery-test-"));
  try {
    const first = await startProcess(home);
    const cookie = await signIn(first.url, resolveHome(home).token);

    // A second Core on the same data folder refuses to start while the first runs.
    const second = spawn(process.execPath, [main, "--port", "0"], {
      env: {
        ...process.env,
        WORKSTATION_HOME: home,
        WORKSTATION_SCRIPTED: "1",
      },
      stdio: "ignore",
    });
    assert.equal(await exitCode(second), 1);

    const events = await EventStream.open(first.url, cookie);
    const clientId = randomUUID();
    const prompt = "a long answer that a crash will cut off";
    const sent = await send(first.url, cookie, clientId, prompt);
    await events.next("text", (event) => event.text.offset > 300);
    first.child.kill("SIGKILL");
    await exitCode(first.child);
    await events.close();

    const restarted = await startProcess(home);
    // The browser's session survived, and the send the browser retries after reconnecting is the same submission.
    const retried = await send(restarted.url, cookie, clientId, prompt);
    assert.equal(retried.submissionId, sent.submissionId);

    const items = await until(
      async () => {
        const all = await allItems(restarted.url, cookie, 30);
        const last = all.at(-1);
        return last?.kind === "assistant" && last.stopReason === "stop"
          ? all
          : undefined;
      },
      40_000,
      "the answer after the restart",
    );
    const users = items.filter(
      (item) => item.kind === "user" && item.clientId === clientId,
    );
    assert.equal(users.length, 1, "the message ran once");
    assert.equal(assistantText(items.at(-1)), longAnswer(prompt));
    // What the crash cut off stays visible as an aborted answer before the full one.
    const assistants = items.filter((item) => item.kind === "assistant");
    assert.ok(assistants.length <= 2);
    if (assistants.length === 2)
      assert.equal(
        assistants[0]?.kind === "assistant" && assistants[0].stopReason,
        "aborted",
      );

    restarted.child.kill("SIGTERM");
    assert.equal(await exitCode(restarted.child), 0);
  } finally {
    await rm(home, { recursive: true, force: true });
  }
});
