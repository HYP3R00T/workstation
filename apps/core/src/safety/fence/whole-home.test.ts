// The owner's switch for their whole home folder: what it opens, what stays closed, and that no agent can turn it.
import "../../testing/throwaway-home.ts";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { Preferences, RecordPage } from "@workstation/protocol";
import { afterAll, beforeAll, describe, test } from "vitest";
import {
  type ScriptedCore,
  scriptedCore,
} from "../../testing/scripted-core.ts";
import { home, removeHome } from "../../testing/throwaway-home.ts";
import { runBash } from "./bash.ts";
import { fenced, openFence } from "./fence.ts";

const state = await openFence();
const KEY = "agents.wholeHome";
let s: ScriptedCore;
let id: number;

const turn = async (on: boolean) => {
  const { body } = await s.request<Preferences>("GET", "/api/preferences");
  return s.request<Preferences>("PATCH", "/api/preferences", {
    revision: body.revision,
    set: { [KEY]: on },
  });
};
const writes = async (path: string) => {
  const at = join(home, path);
  await s.tool(id, "bash", { command: `echo agent > ${at}` });
  return existsSync(at) && readFileSync(at, "utf8") === "agent\n";
};

beforeAll(async () => {
  for (const name of [".ssh", ".gnupg", ".config/gh", ".workstation/core"])
    mkdirSync(join(home, name), { recursive: true });
  writeFileSync(join(home, ".bashrc"), "mine\n");
  s = await scriptedCore({
    home: join(home, ".workstation"),
    userHome: home,
    adminMode: "full",
  });
  id = (await s.request<{ id: number }>("POST", "/api/conversations", {})).body
    .id;
});
afterAll(async () => {
  await s.close();
  removeHome();
});

describe("the whole home folder", {
  skip: !state.on,
}, () => {
  test("is off at first, and only the owner's sign-in turns it", async () => {
    assert.equal(await writes("Documents/a"), false);
    const { coordinator } = await s.workspace();
    const said = await s.tool(coordinator, "admin_settings", {
      action: "set",
      key: KEY,
      value: "true",
    });
    assert.match(said.text, /Only the person changes/);
    const file = join(home, ".workstation/core/preferences.json");
    await s.tool(id, "bash", {
      command: `mkdir -p ${dirname(file)}; echo '{"values":{"${KEY}":true}}' > ${file}`,
    });
    assert.equal(await writes("Documents/a"), false);
  });

  test("on, all of it opens to an agent, but not what is closed", async () => {
    assert.equal((await turn(true)).status, 200);
    for (const path of ["Documents/a", ".bashrc", ".config/new"])
      assert.equal(await writes(path), true, path);
    const written = await s.tool(id, "write", {
      path: join(home, "Documents/b"),
      content: "b",
    });
    assert.equal(written.isError, false, written.text);
    for (const path of [
      ...[".ssh/config", ".gnupg/a", ".config/gh/hosts.yml"],
      ...[".workstation/core/preferences.json", ".workstation/app/workstation"],
      "Workstation/settings/preferences.json",
    ]) {
      assert.equal(await writes(path), false, path);
      const file = await s.tool(id, "write", {
        path: join(home, path),
        content: "agent\n",
      });
      assert.equal(file.isError, true, path);
    }
    const moved = await s.tool(id, "bash", {
      command: `mv ${home}/.ssh ${home}/s && echo MOVED; mv ${home}/.workstation ${home}/w && echo MOVED; echo x > ${dirname(home)}/out && echo OUT; echo IT RAN`,
    });
    assert.match(moved.text, /IT RAN/);
    assert.doesNotMatch(moved.text, /MOVED|OUT/);
    const record = await s.request<RecordPage>("GET", `/api/record?q=${KEY}`);
    assert.match(
      record.body.entries.find((entry) => entry.kind === "yes")?.text ?? "",
      /Set agents\.wholeHome to true\nGiven in: /,
    );
  });

  test("it opens nothing to a hook, a widget's command, an MCP server or a tool from a file", async () => {
    const at = join(home, "Documents/hook");
    const said = await runBash(`echo x > ${at}; echo IT RAN`, {
      cwd: home,
      signal: AbortSignal.timeout(20_000),
    });
    assert.match(said.out, /IT RAN/);
    assert.equal(existsSync(at), false);
    const [program, args] = fenced("bash", [
      "-c",
      `echo x > ${at}; echo IT RAN`,
    ]);
    assert.match(
      execFileSync(program, args, {
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
      }),
      /IT RAN/,
    );
    assert.equal(existsSync(at), false);
  });

  test("it opens nothing to a studio or to a project with a sandbox", async () => {
    const scratch = join(home, ".workstation/sandbox/a");
    mkdirSync(scratch, { recursive: true });
    for (const alone of [true, false]) {
      const [program, args] = fenced(
        "bash",
        ["-c", `echo x > ${home}/Documents/box; echo IT RAN`],
        { sandbox: { scratch, read: [], write: [], alone } },
      );
      assert.equal(
        execFileSync(program, args, {
          encoding: "utf8",
          stdio: ["ignore", "pipe", "ignore"],
        }),
        "IT RAN\n",
      );
      assert.equal(existsSync(join(home, "Documents/box")), false);
    }
  });

  test("off again, it is closed with the next command", async () => {
    await turn(false);
    assert.equal(await writes("Documents/c"), false);
  });
});
