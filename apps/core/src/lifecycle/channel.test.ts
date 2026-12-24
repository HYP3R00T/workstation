// `workstation channel`: which versions the owner gets, changed from a terminal while Core runs, and without it.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, before, test } from "node:test";
import { promisify } from "node:util";
import type { Preferences } from "@workstation/protocol";
import { resolveHome } from "../storage/home.ts";
import { type ScriptedCore, scriptedCore } from "../testing/scripted-core.ts";
import { channelOf, keepChannel } from "./releases.ts";

const run = promisify(execFile);
let s: ScriptedCore;
before(async () => {
  s = await scriptedCore();
});
after(() => s.close());

const command = (home: string, ...args: string[]) =>
  run(
    process.execPath,
    [join(import.meta.dirname, "../cli/workstation.ts"), ...args],
    { env: { ...process.env, WORKSTATION_HOME: home } },
  );
const values = async () =>
  (await s.request<Preferences>("GET", "/api/preferences")).body;

test("a running Core takes the change, and keeps it with the next one", async () => {
  const home = s.core.home;
  await keepChannel(home, "beta");
  const now = await values();
  assert.equal(now.values["updates.channel"], "beta");
  await s.request("PATCH", "/api/preferences", {
    ...{ revision: now.revision, set: { "undo.keep": false } },
  });
  assert.equal(channelOf(home), "beta");
  const { stdout } = await command(dirname(dirname(home.token)), "channel");
  assert.match(stdout, /^Beta/);
});

test("only an app from its source has what is for developing", async () => {
  const folder = await mkdtemp(join(tmpdir(), "ws-channel-"));
  try {
    const said = (await command(folder, "help")).stdout;
    assert.match(said, /workstation channel/);
    assert.doesNotMatch(said, /preview|try|<commit>/);
    for (const args of [["try"], ["keep"], ["preview"], ["update", "dev"]])
      await assert.rejects(command(folder, ...args));
    await assert.rejects(
      command(folder, "channel", "source"),
      /stable or beta/,
    );
    const home = resolveHome(folder);
    await keepChannel(home, "beta");
    assert.equal(channelOf(home), "beta");
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
});
