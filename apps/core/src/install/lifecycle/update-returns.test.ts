// An update to a version that does not run returns by itself. Cut off anywhere on the way, it still comes back.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, test } from "vitest";
import { readJson } from "../../base/storage/app.ts";
import { openFence } from "../../safety/fence/fence.ts";
import { everyCut } from "../../testing/cut-off.ts";
import { copyFolder, standIn } from "../../testing/stand-in-app.ts";
import { point, startApp } from "./app.ts";
import { finishSwitch } from "./left.ts";
import { goBack, update } from "./update.ts";

const state = await openFence();

const {
  base,
  home,
  app,
  current,
  earlier,
  lefts,
  commit,
  moving,
  stop,
  beginInstalled,
  end,
} = standIn("ws-app-");
let one = "";

describe("the app", { skip: !state.on }, () => {
  beforeAll(async () => {
    one = await beginInstalled();
  });
  afterAll(end);

  // It is cut off 40 times, each with up to four starts of Core, so a busy computer needs longer than usual.
  test("an update that returns by itself, cut off anywhere, comes back to what ran", {
    timeout: 300_000,
  }, async () => {
    const older = commit("two");
    assert.equal((await update(home)).ok, true);
    assert.equal((await goBack(home)).ok, true);
    assert.equal(earlier(), older);
    // Going back, as is checked after most cuts, leaves two others, so this one is put back for the next.
    const olderAt = join(app.versions, older.slice(0, 12));
    const aside = join(base, "older");
    copyFolder(olderAt, aside);
    commit("no-start");
    const was = lefts();
    await everyCut(
      moving("await update(home);"),
      "links.json",
      async (at, { said }) => {
        const where = `cut ${at}: ${said}`;
        // On its way back already, or still there: only what never left has nothing to go back from.
        const links = readJson<{ back: boolean }>(join(app.root, "links.json"));
        if (current() === one && (links?.back !== true || earlier() === older))
          await finishSwitch(app);
        else {
          const back = await goBack(home);
          assert.equal(back.ok, true, `${where} ${back.detail}`);
        }
        assert.equal(current(), one, where);
      },
      "kill",
      async () => {
        await stop();
        if (!existsSync(olderAt)) copyFolder(aside, olderAt);
        await finishSwitch(app);
        await point(app, join(app.versions, one.slice(0, 12)), olderAt);
        assert.equal(await startApp(home), undefined);
      },
    );
    assert.equal(earlier(), older);
    assert.deepEqual(lefts(), was);
  });
});
