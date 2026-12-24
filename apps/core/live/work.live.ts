// The longer jobs with a real model. See work.ts for what is asked and how it is judged.
import { after, before, describe, test } from "node:test";
import { LiveCore, MODEL, TURN_MS } from "./harness.ts";
import { buildsStudio, handsOver, learns } from "./work.ts";

describe(`work with ${MODEL}`, { timeout: TURN_MS * 20 }, () => {
  let live: LiveCore;
  before(async () => {
    live = await LiveCore.start();
  });
  after(() => live?.close());

  test("builds a studio that runs, and that another agent can use", () =>
    buildsStudio(live));
  test("hands work to a project, and all that was asked is done", () =>
    handsOver(live));
  test("notes a fact, not small talk, and knows it later", () => learns(live));
});
