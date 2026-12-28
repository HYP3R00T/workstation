import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { chmod, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Workspace } from "@workstation/protocol";
import { test } from "vitest";
import { silentLogger } from "../../base/logging/logger.ts";
import { startCore } from "../../core.ts";
import { allItems, signIn, until } from "../../testing/helpers.ts";
import { scriptedCore } from "../../testing/scripted-core.ts";

// Core looks at the journals more often than every five seconds.
process.env.WORKSTATION_LOOK_MS = "200";
/** Some looks at the journals. */
const LOOKS_MS = 1000;

test("a killed merge with a started record recovers as unknown, without rerunning it", async () => {
  const s = await scriptedCore({ adminMode: "full" });
  let core = s.core;
  let child: ReturnType<typeof spawn> | undefined;
  try {
    const athena = (await s.workspace()).coordinator;
    const added = await s.tool(athena, "admin_work", {
      action: "add",
      title: "Merge interrupted",
    });
    const id = /\[work:([^\]]+)\]/.exec(added.text)?.[1];
    assert.ok(id);
    const bin = join(s.base, "bin");
    await mkdir(bin);
    const git = join(bin, "git");
    await writeFile(git, "#!/bin/sh\nexec sleep 7\n");
    await chmod(git, 0o700);
    const home = join(s.base, "data");
    child = spawn(
      process.execPath,
      [
        fileURLToPath(new URL("../../cli/merge-dev.ts", import.meta.url)),
        "--repo",
        s.base,
        "--home",
        home,
        "--work",
        id,
      ],
      {
        env: {
          ...process.env,
          PATH: `${bin}:${process.env.PATH ?? ""}`,
          WORKSTATION_HOME: home,
          WORKSTATION_DATA: join(s.base, "data-folder"),
        },
        stdio: "ignore",
      },
    );
    const journal = join(home, "core", "merges.jsonl");
    await until(
      async () =>
        (await readFile(journal, "utf8").catch(() => "")).includes(
          '"event":"started"',
        ),
      10_000,
      "started record",
    );
    assert.equal(child.exitCode, null);
    // A live merge must not be declared interrupted even after a recovery scan.
    await new Promise((done) => setTimeout(done, LOOKS_MS));
    const liveCookie = await signIn(core.url, core.home.token);
    assert.equal(
      (await allItems(core.url, liveCookie, 100, athena)).filter(
        (item) =>
          item.kind === "note" &&
          item.text.includes(`outcome unknown [work:${id}]`),
      ).length,
      0,
    );
    assert.equal(child.exitCode, null);
    child.kill("SIGKILL");
    await new Promise<void>((done) => child?.once("exit", () => done()));
    await core.close();
    core = await startCore({
      scripted: true,
      home,
      port: 0,
      stubTokensPerSecond: 0,
      stubToolLineDelayMs: 0,
      log: silentLogger,
      picker: null,
      opener: null,
    });
    let cookie = await signIn(core.url, core.home.token);
    const notes = async () =>
      (await allItems(core.url, cookie, 100, athena)).filter(
        (item) =>
          item.kind === "note" &&
          item.text.includes(`outcome unknown [work:${id}]`),
      );
    await until(
      async () => (await notes()).length === 1,
      15_000,
      "interrupted merge notice",
    );
    const workspace = async () =>
      (await (
        await fetch(`${core.url}/api/workspace`, { headers: { cookie } })
      ).json()) as Workspace;
    await until(
      async () =>
        (await workspace()).work?.find((item) => item.id === id)?.state ===
        "blocked",
      15_000,
      "interrupted merge ledger",
    );
    const reopened = await fetch(`${core.url}/api/work/${id}`, {
      method: "PATCH",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ state: "running", result: "Checking manually" }),
    });
    assert.equal(reopened.status, 200);
    const record = await readFile(journal, "utf8");
    assert.equal(record.includes('"ok":'), false);
    await core.close();
    core = await startCore({
      scripted: true,
      home,
      port: 0,
      stubTokensPerSecond: 0,
      stubToolLineDelayMs: 0,
      log: silentLogger,
      picker: null,
      opener: null,
    });
    cookie = await signIn(core.url, core.home.token);
    await new Promise((done) => setTimeout(done, LOOKS_MS));
    assert.equal((await notes()).length, 1);
    const row = (await workspace()).work?.find((item) => item.id === id);
    assert.equal(row?.state, "running");
    assert.equal(row?.result, "Checking manually");
    assert.equal(
      (await readFile(journal, "utf8")).trim().split("\n").filter(Boolean)
        .length,
      1,
    );
  } finally {
    child?.kill("SIGKILL");
    await core.close();
    await rm(s.base, { recursive: true, force: true });
  }
});
