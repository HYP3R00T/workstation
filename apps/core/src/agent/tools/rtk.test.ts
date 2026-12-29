// rtk inside the fence: what it leaves out of a command's output has to be there again when an agent asks for it.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, test } from "vitest";

const { home, removeHome } = await import("../../testing/throwaway-home.ts");
const { fenced, openFence } = await import("../../safety/fence/fence.ts");
const { Rtk } = await import("./rtk.ts");

const fence = await openFence();
let on = true;
const rtk = new Rtk(() => on);
const before = rtk.note();
const { found } = await rtk.status();
const many = join(home, "Documents/many");
mkdirSync(many);
for (let at = 100; at < 200; at++) writeFileSync(join(many, `${at}.txt`), "");

afterAll(removeHome);

const run = (command: string) => {
  const [program, args] = fenced("bash", ["-c", command]);
  return execFileSync(program, args, { encoding: "utf8" });
};

test.skipIf(!fence.on || !found)(
  "an agent gets back what rtk left out",
  async () => {
    const command = await rtk.rewrite(`ls ${many}`);
    assert.equal(command, `rtk ls ${many}`);
    const short = run(command);
    assert.doesNotMatch(short, /199\.txt/);
    const [, hash = ""] = /rtk recall (\w+)/.exec(short) ?? [];
    assert.notEqual(hash, "", `no way back in: ${short}`);
    assert.match(run(`rtk recall ${hash}`), /199\.txt/);
  },
);

test("agents are told of rtk only while it is there and switched on", async () => {
  assert.equal(before, undefined);
  assert.equal(rtk.note() !== undefined, found);
  on = false;
  assert.equal(rtk.note(), undefined);
  assert.equal(await rtk.rewrite("git status"), undefined);
  on = true;
});
