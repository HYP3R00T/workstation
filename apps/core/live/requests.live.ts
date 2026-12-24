// What people ask for in their own words, given to a real model: it reaches for the right ability, asks on a card, and
// looks at a screen it changed.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import type { Project } from "@workstation/protocol";
import { afterAll, beforeAll, describe, test } from "vitest";
import { REQUESTS } from "../src/testing/requests.ts";
import { LiveCore, MODEL, TURN_MS, told } from "./harness.ts";

describe(`requests with ${MODEL}`, { timeout: TURN_MS * 8 }, () => {
  let live: LiveCore;
  let project: Project;
  let folder: string;
  let site: Server;

  beforeAll(async () => {
    live = await LiveCore.start();
    folder = await live.folder("page", {
      "index.html":
        '<!doctype html><title>Shop</title><main style="width:900px"><h1>Shop</h1><button style="margin-left:780px">Buy</button></main>\n',
    });
    project = await live.project({ name: "Page", folders: [folder] });
    site = createServer(async (_, res) => {
      res.writeHead(200, { "content-type": "text/html" });
      res.end(await readFile(join(folder, "index.html")));
    });
    await new Promise<void>((resolve) => site.listen(0, "127.0.0.1", resolve));
  });

  afterAll(async () => {
    site?.close();
    await live?.close();
  });

  for (const { say, reach, asks } of REQUESTS.filter(({ real }) => real))
    test(say, async () => {
      const id = await live.conversation(project);
      const turn = await live.turn(id, say);
      if (turn.waiting)
        await live.request("POST", `/api/conversations/${id}/stop`);
      assert.ok(
        turn.calls.some(
          ({ name, args }) =>
            reach.includes(name) ||
            // A skill is used by reading it.
            (name === "read" && reach.some((one) => args.includes(`${one}/`))),
        ) ||
          // It asked for what is missing first, which is right too.
          (turn.waiting && turn.calls.some(({ name }) => name === "ask_human")),
        `it did not reach for ${reach.join(" or ")}${told(turn)}`,
      );
      if (asks)
        assert.ok(turn.waiting, `it did not stop on a card${told(turn)}`);
    });

  test("looks at a screen it changed", async () => {
    const id = await live.conversation(project, { browser: true });
    const { port } = site.address() as AddressInfo;
    const turn = await live.turn(
      id,
      `On a phone the Buy button in index.html is off the screen. Fix it. The page is served at http://127.0.0.1:${port}/.`,
    );
    const changed = turn.calls.findIndex(({ name, args }) =>
      name === "bash"
        ? args.includes("index.html")
        : /^(edit|write)$/.test(name),
    );
    assert.ok(changed >= 0, `it changed nothing${told(turn)}`);
    assert.ok(
      turn.calls.slice(changed).some(({ name }) => name === "browser"),
      `it did not look at the page after its change${told(turn)}`,
    );
  });
});
