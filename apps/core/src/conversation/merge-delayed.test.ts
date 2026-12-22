import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { chmod, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import type { Workspace } from "@workstation/protocol";
import { allItems, signIn, until } from "../testing/helpers.ts";
import { scriptedCore } from "../testing/scripted-core.ts";

test("a delayed merge script cannot overwrite a row reopened after journal recovery", async () => {
  const s = await scriptedCore({ adminMode: "full" });
  let child: ReturnType<typeof spawn> | undefined;
  try {
    const athena = (await s.workspace()).coordinator;
    const added = await s.tool(athena, "admin_work", {
      action: "add",
      title: "Delayed merge",
    });
    const id = /\[work:([^\]]+)\]/.exec(added.text)?.[1];
    assert.ok(id);
    const bin = join(s.base, "bin");
    await mkdir(bin);
    await writeFile(join(bin, "git"), "#!/bin/sh\nexit 1\n");
    await chmod(join(bin, "git"), 0o700);
    const paused = join(s.base, "paused");
    const release = join(s.base, "release");
    const hook = join(s.base, "pause.mjs");
    // Pause the child immediately after its terminal journal append, before any script-side settlement.
    await writeFile(
      hook,
      `
import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
const original = fs.appendFileSync;
fs.appendFileSync = function(path, data, ...args) {
  const result = original.call(this, path, data, ...args);
  if (String(path).endsWith('/merges.jsonl') && String(data).includes('"ok":')) {
    fs.writeFileSync(${JSON.stringify(paused)}, 'paused');
    const until = Date.now() + 30000;
    while (!fs.existsSync(${JSON.stringify(release)})) {
      if (Date.now() > until) process.exit(99);
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20);
    }
  }
  return result;
};
syncBuiltinESMExports();
`,
    );
    const home = join(s.base, "data");
    child = spawn(
      process.execPath,
      [
        fileURLToPath(
          new URL("../../../../scripts/merge-dev.ts", import.meta.url),
        ),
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
          NODE_OPTIONS: `--import=${hook}`,
          WORKSTATION_HOME: home,
          WORKSTATION_DATA: join(s.base, "data-folder"),
        },
        stdio: "ignore",
      },
    );
    const exited = new Promise<number | null>((resolve, reject) => {
      child?.once("error", reject);
      child?.once("exit", resolve);
    });
    await until(
      async () => (await readFile(paused, "utf8").catch(() => "")) === "paused",
      10_000,
      "merge paused after terminal append",
    );
    const cookie = await signIn(s.core.url, s.core.home.token);
    const workspace = async () =>
      (await (
        await fetch(`${s.core.url}/api/workspace`, { headers: { cookie } })
      ).json()) as Workspace;
    await until(
      async () =>
        (await workspace()).work?.find((row) => row.id === id)?.state ===
        "failed",
      12_000,
      "journal settlement",
    );
    await until(
      async () =>
        (await allItems(s.core.url, cookie, 100, athena)).some(
          (item) =>
            item.kind === "note" &&
            item.text.includes(`Managed merge failed [work:${id}]`),
        ),
      12_000,
      "outcome notification",
    );
    const reopened = await fetch(`${s.core.url}/api/work/${id}`, {
      method: "PATCH",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ state: "running", result: "Investigating again" }),
    });
    assert.equal(reopened.status, 200);
    await writeFile(release, "go");
    assert.equal(await exited, 1); // the fake git failed; the script must not submit another ledger update
    const row = (await workspace()).work?.find((item) => item.id === id);
    assert.equal(row?.state, "running");
    assert.equal(row?.result, "Investigating again");
  } finally {
    child?.kill("SIGKILL");
    await s.close();
    await rm(s.base, { recursive: true, force: true });
  }
});
