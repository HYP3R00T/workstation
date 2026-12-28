// Going back to the version from before, cut off at every change it makes to the disk.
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

const { home, notes, current, earlier, commit, moving, beginInstalled, end } =
  standIn("ws-app-");
let one = "";

describe("the app", { skip: !state.on }, () => {
  beforeAll(async () => {
    one = await beginInstalled();
  });
  afterAll(end);

  test("going forth and back, cut off anywhere, leads to the one asked for", async () => {
    const two = commit("two for forth and back");
    assert.equal((await update(home)).ok, true);
    for (const [to, other] of [
      [one, two],
      [two, one],
    ])
      await everyCut(
        moving("await goBack(home);"),
        "links.json",
        async (at, { said, signal }) => {
          const where = `to ${to === one ? "one" : "two"}, cut ${at}: ${said}`;
          // Not there yet: asked once more, it gets there.
          if (current() !== to || earlier() !== other) {
            assert.notEqual(signal, null, where);
            const again = await goBack(home);
            assert.equal(again.ok, true, `${where} ${again.detail}`);
          }
          assert.equal(current(), to, where);
          assert.equal(earlier(), other, where);
        },
        "kill",
        async () => {
          if (current() === to) assert.equal((await goBack(home)).ok, true);
          assert.equal(current(), other);
        },
      );
    if (current() !== one) assert.equal((await goBack(home)).ok, true);
  });

  test("a plain way back, cut off anywhere, takes nothing from the data", async () => {
    commit("two for a plain way back");
    let was = "";
    const seen = new Set<boolean>();
    const cuts = await everyCut(
      moving("await goBack(home);"),
      "links.json",
      async (at, { said }) => {
        const where = `cut ${at}: ${said}`;
        seen.add(current() === one);
        if (current() !== one) {
          const back = await goBack(home);
          assert.equal(back.ok, true, `${where} ${back.detail}`);
        } else if (runningCore(home) === undefined)
          assert.equal(await startApp(home), undefined, where);
        assert.equal(current(), one, where);
        // It only went on: a start each, and nothing taken away.
        assert.match(
          readFileSync(notes, "utf8").slice(was.length),
          /^(one\n)+$/,
          where,
        );
        assert.ok(readFileSync(notes, "utf8").startsWith(was), where);
      },
      "kill",
      async () => {
        const moved = await update(home);
        assert.equal(moved.ok, true, moved.detail);
        was = readFileSync(notes, "utf8");
      },
    );
    assert.ok(cuts > 5, `${cuts} cuts`);
    assert.equal(seen.size, 2);
  });
});
