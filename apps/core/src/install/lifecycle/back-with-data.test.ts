// Going back with the data from then, cut off at every change it makes to the disk.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, test } from "vitest";
import { openFence } from "../../safety/fence/fence.ts";
import { everyCut } from "../../testing/cut-off.ts";
import { standIn } from "../../testing/stand-in-app.ts";
import { startApp } from "./app.ts";
import { runningCore } from "./swap.ts";
import { goBack, update } from "./update.ts";

const state = await openFence();

const { home, notes, current, commit, beginInstalled, end } =
  standIn("ws-app-");
let one = "";

describe("the app", { skip: !state.on }, () => {
  beforeAll(async () => {
    one = await beginInstalled();
  });
  afterAll(end);

  test("going back with the data, cut off anywhere, can be done again", async () => {
    const two = commit("two for going back");
    let then = "";
    const seen = new Set<string | undefined>();
    const cuts = await everyCut(
      `import { goBack } from ${JSON.stringify(new URL("./update.ts", import.meta.url).href)};
       import { resolveHome } from ${JSON.stringify(new URL("../../base/storage/home.ts", import.meta.url).href)};
       console.log(JSON.stringify(await goBack(resolveHome(${JSON.stringify(home.root)}), true)));`,
      "restoring.json",
      async (at, { said, signal }) => {
        const where = `cut ${at}: ${said}`;
        seen.add(current());
        if (signal !== null && current() === two) {
          const back = await goBack(home, true);
          assert.equal(back.ok, true, `${where} ${back.detail}`);
        } else if (runningCore(home) === undefined)
          assert.equal(await startApp(home), undefined, where);
        assert.equal(current(), one, where);
        assert.equal(readFileSync(notes, "utf8"), `${then}one\n`, where);
      },
      "kill",
      async () => {
        then = readFileSync(notes, "utf8");
        const moved = await update(home);
        assert.equal(moved.ok, true, moved.detail);
      },
    );
    assert.ok(cuts > 6, `${cuts} cuts`);
    assert.deepEqual([...seen].sort(), [one, two].sort());
  });
});
