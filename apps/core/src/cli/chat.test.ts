// `workstation chat` in a real terminal: a card can be answered there once the owner allowed it in the app, not before.
import assert from "node:assert/strict";
import { execFile, spawn, spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { promisify } from "node:util";
import type { QuestionInfo, SessionList } from "@workstation/protocol";
import { test } from "vitest";
import { until } from "../testing/helpers.ts";
import { scriptedCore } from "../testing/scripted-core.ts";

/** There is no `script` to make a terminal. */
const noTerminal = spawnSync("script", ["--version"]).error !== undefined;

test("a card in the terminal waits for the owner's Allow, then takes the next line", {
  skip: noTerminal,
}, async () => {
  const s = await scriptedCore();
  const chat = spawn(
    "script",
    [
      "-qefc",
      `${process.execPath} ${join(import.meta.dirname, "chat.ts")}`,
      "/dev/null",
    ],
    {
      env: {
        ...process.env,
        WORKSTATION_HOME: dirname(dirname(s.core.home.token)),
      },
    },
  );
  let shown = "";
  chat.stdout.on("data", (chunk) => {
    shown += String(chunk);
  });
  const see = (text: string) =>
    until(() => shown.includes(text) || undefined, 15_000, `"${text}"`).catch(
      (error) => {
        throw new Error(`${error.message} in:\n${shown}`);
      },
    );
  const question = async (state: QuestionInfo["state"]) =>
    (await s.workspace()).questions?.find((item) => item.state === state);
  try {
    await see("/quit to leave");
    chat.stdin.write("ask me confirm\r");
    await see("allow this terminal there");
    chat.stdin.write("y\r");
    await see("Allow this terminal in Workstation first");
    assert.ok((await question("pending")) !== undefined);
    const { sessions } = (await s.request<SessionList>("GET", "/api/sessions"))
      .body;
    const terminal = sessions.find((one) => one.program === true);
    assert.equal(terminal?.waits, true);
    await s.request("POST", `/api/sessions/${terminal?.id}/allow`);
    await see("(y or n; empty answers later)");
    chat.stdin.write("y\r");
    const answered = await until(() => question("resolved"));
    assert.equal(answered.resolution?.label, "Yes");
    assert.equal(answered.resolution?.by?.client, "terminal");
    chat.stdin.write("/quit\r");
    await until(() => (chat.exitCode === null ? undefined : true));
  } finally {
    chat.kill();
    await s.close();
  }
});

test("one message prints its answer and leaves", async () => {
  const s = await scriptedCore();
  try {
    const { stdout } = await promisify(execFile)(
      process.execPath,
      [join(import.meta.dirname, "chat.ts"), "hello"],
      {
        env: {
          ...process.env,
          WORKSTATION_HOME: dirname(dirname(s.core.home.token)),
        },
        timeout: 30_000,
      },
    );
    assert.notEqual(stdout.trim(), "");
    assert.doesNotMatch(stdout, /quit to leave/);
  } finally {
    await s.close();
  }
});
