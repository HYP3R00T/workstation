// An update that is cut off, as by a power cut, at every change it makes to the disk: the way back is there, and the data.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, test } from "vitest";
import { openFence } from "../../safety/fence/fence.ts";
import { cutAt, everyCut } from "../../testing/cut-off.ts";
import { standIn } from "../../testing/stand-in-app.ts";
import { startApp } from "./app.ts";
import { leftOf } from "./left.ts";
import { goBack, update } from "./update.ts";

const state = await openFence();

const {
  home,
  app,
  notes,
  current,
  lefts,
  commit,
  moving,
  beginInstalled,
  end,
} = standIn("ws-app-");
let one = "";

describe("the app", { skip: !state.on }, () => {
  beforeAll(async () => {
    one = await beginInstalled();
  });
  afterAll(end);

  test("a switch that is cut off anywhere keeps its way back, and the data", async () => {
    const two = commit("two for cuts");
    assert.equal((await update(home)).ok, true);
    assert.equal((await goBack(home)).ok, true);
    let was = "";
    const cuts = await everyCut(
      `import { update } from ${JSON.stringify(new URL("./update.ts", import.meta.url).href)};
       import { resolveHome } from ${JSON.stringify(new URL("../../base/storage/home.ts", import.meta.url).href)};
       await update(resolveHome(${JSON.stringify(home.root)}));`,
      "left.json",
      async (at, { said }) => {
        const where = `cut ${at}: ${said}`;
        assert.ok(readFileSync(notes, "utf8").startsWith(was), where);
        if (current() === two) {
          const back = await goBack(home, true);
          assert.equal(back.ok, true, `${where} ${back.detail}`);
          // What it was when the switch began.
          assert.equal(readFileSync(notes, "utf8"), `${was}one\n`, where);
        } else assert.equal(await startApp(home), undefined, where);
        assert.equal(current(), one, where);
      },
      "kill",
      async () => {
        was = readFileSync(notes, "utf8");
      },
    );
    assert.ok(cuts > 6, `${cuts} cuts`);
  });

  test("two updates cut off just before the switch forget no backup", async () => {
    const two = commit("two for two cuts");
    assert.equal((await update(home)).ok, true);
    assert.equal(leftOf(app)?.commit, one);
    commit("three for two cuts");
    for (let times = 0; times < 3; times++) {
      const { signal } = await cutAt(
        moving("await update(home);"),
        "links.json",
        0,
      );
      assert.equal(signal, "SIGKILL");
      assert.equal(current(), two);
      assert.deepEqual(lefts(), [two, one]);
    }
    const back = await goBack(home, true);
    assert.equal(back.ok, true, back.detail);
    assert.equal(current(), one);
  });
});
