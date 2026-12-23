// A trial of the installed Workstation, seen from a whole copy of it: the copy shows none and can end none, neither its
// own way nor with the owner's sign-in at the installed one.
import assert from "node:assert/strict";
import {
  mkdir,
  readFile,
  readlink,
  symlink,
  writeFile,
} from "node:fs/promises";
import { join } from "node:path";
import { after, before, test } from "node:test";
import type { UpdateCheck } from "@workstation/protocol";
import { trialOf } from "../lifecycle/left.ts";
import { appAt } from "../storage/app.ts";
import { type ScriptedCore, scriptedCore } from "../testing/scripted-core.ts";
import { copyForPreview } from "../worktrees/preview-copy.ts";

const TRIAL = "b".repeat(40);
const ENDS = [
  ["GET", "/api/trial/back"],
  ["POST", "/api/trial/keep"],
  ["POST", "/api/trial/back"],
] as const;

let installed: ScriptedCore;
let copy: ScriptedCore;

before(async () => {
  installed = await scriptedCore();
  const app = appAt(installed.core.home.app);
  for (const commit of ["a".repeat(40), TRIAL]) {
    const folder = join(app.versions, commit.slice(0, 12));
    await mkdir(folder, { recursive: true });
    await writeFile(
      join(folder, "package.json"),
      JSON.stringify({ format: 1, version: "1.0.0", commit }),
    );
  }
  await symlink(`versions/${TRIAL.slice(0, 12)}`, app.current);
  await symlink(`versions/${"a".repeat(12)}`, app.previous);
  await writeFile(
    join(app.root, "left.json"),
    JSON.stringify({
      commit: "a".repeat(40),
      backup: "none",
      trial: {
        ...{ commit: TRIAL, startedAt: new Date().toISOString() },
        ...{ marks: {}, newest: 0 },
      },
    }),
  );
  const to = join(installed.base, "copy");
  await copyForPreview({ live: installed.core.home.root, to, keys: true });
  copy = await scriptedCore({ home: to });
});
after(async () => {
  await copy?.close();
  await installed?.close();
});

test("a whole copy shows no trial, and can end none", async () => {
  const app = appAt(installed.core.home.app);
  assert.equal(trialOf(app)?.commit, TRIAL);
  const was = await readFile(join(app.root, "left.json"), "utf8");
  const { body } = await copy.request<UpdateCheck>("GET", "/api/about/updates");
  assert.equal(body.trial, undefined);
  for (const [method, path] of ENDS) {
    assert.equal((await copy.request(method, path)).status, 409, path);
    if (method === "GET") continue;
    // Its page is at another port of the same computer, so the browser sends the owner's sign-in along.
    const across = await fetch(`${installed.core.url}${path}`, {
      method,
      headers: { cookie: installed.cookie, origin: copy.core.url },
    });
    assert.equal(across.status, 403, path);
    // The copy's own sign-in is none there.
    const own = await fetch(`${installed.core.url}${path}`, {
      method,
      headers: { cookie: copy.cookie, origin: installed.core.url },
    });
    assert.equal(own.status, 401, path);
  }
  assert.equal(await readFile(join(app.root, "left.json"), "utf8"), was);
  assert.equal(await readlink(app.current), `versions/${TRIAL.slice(0, 12)}`);
});
