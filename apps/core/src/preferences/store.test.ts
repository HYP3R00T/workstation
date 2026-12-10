import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";
import type { Preferences } from "@workstation/protocol";
import { type RunningCore, startCore } from "../core.ts";
import { silentLogger } from "../logging/logger.ts";
import { EventStream, signIn } from "../testing/helpers.ts";
import { PreferencesStore } from "./store.ts";

describe("Preferences", () => {
  let home: string;
  let core: RunningCore;
  let cookie: string;
  const call = async (method: string, body?: unknown) => {
    const response = await fetch(`${core.url}/api/preferences`, {
      method,
      headers: {
        cookie,
        ...(body === undefined ? {} : { "content-type": "application/json" }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    return {
      status: response.status,
      body: (await response.json()) as Preferences & {
        error?: string;
        current?: Preferences;
      },
    };
  };

  before(async () => {
    home = await mkdtemp(join(tmpdir(), "workstation-preferences-test-"));
    core = await startCore({ home, port: 0, log: silentLogger });
    cookie = await signIn(core.url, core.home.token);
  });

  after(async () => {
    await core.close();
    await rm(home, { recursive: true, force: true });
  });

  test("starts empty, saves a change owner-only, and tells every browser", async () => {
    const events = await EventStream.open(core.url, cookie);
    try {
      const first = await call("GET");
      assert.deepEqual(first.body.values, {});
      assert.equal(first.body.earlierClient, undefined);
      const saved = await call("PATCH", {
        revision: first.body.revision,
        set: { "logging.level": "debug" },
      });
      assert.equal(saved.status, 200);
      assert.deepEqual(saved.body.values, { "logging.level": "debug" });
      assert.notEqual(saved.body.revision, first.body.revision);
      await events.next(
        "preferences",
        (event) => event.preferences.revision === saved.body.revision,
      );
      assert.equal((await stat(core.home.preferences)).mode & 0o777, 0o600);
      assert.match(await readFile(core.home.preferences, "utf8"), /debug/);
    } finally {
      await events.close();
    }
  });

  test("refuses a change based on an old revision, and sends the current one", async () => {
    const stale = await call("PATCH", {
      revision: "old",
      set: { "logging.level": "error" },
    });
    assert.equal(stale.status, 409);
    assert.equal(stale.body.current?.values["logging.level"], "debug");
  });

  test("refuses unknown settings, wrong values and client settings, and null resets", async () => {
    const { revision } = (await call("GET")).body;
    for (const set of [
      { "no.such": 1 },
      { "logging.level": "loud" },
      { "models.enabled": [""] },
      { "models.favorites": ["a/b"] },
    ]) {
      assert.equal((await call("PATCH", { revision, set })).status, 400);
    }
    const client = await call("PATCH", {
      revision,
      set: { "appearance.theme": "dark" },
    });
    assert.equal(client.status, 400);
    assert.match(client.body.error ?? "", /each browser/);
    const reset = await call("PATCH", {
      revision,
      set: { "logging.level": null },
    });
    assert.deepEqual(reset.body.values, {});
  });

  test("an older file's client settings and key rules are kept, read-only, for clients to take", async () => {
    const path = join(home, "old-preferences.json");
    await writeFile(
      path,
      JSON.stringify({
        values: {
          "gone.setting": 1,
          "appearance.theme": "dark",
          "appearance.lightTheme": "",
          "chat.sendOnEnter": false,
          "logging.level": "warn",
        },
        keybindings: [{ key: "Mod+J", command: "chat.focusInput" }],
      }),
    );
    const store = await PreferencesStore.open(path);
    assert.deepEqual(store.get().values, { "logging.level": "warn" });
    assert.deepEqual(store.get().earlierClient, {
      values: { "appearance.theme": "dark", "chat.sendOnEnter": false },
      keybindings: [{ key: "Mod+J", command: "chat.focusInput" }],
    });
    // A write keeps them, so every client can still take them later.
    await store.patch({
      revision: store.get().revision,
      set: { "logging.level": "info" },
    });
    const reopened = await PreferencesStore.open(path);
    assert.equal(reopened.value("logging.level"), "info");
    assert.deepEqual(reopened.get().earlierClient, store.get().earlierClient);
  });

  test("an old file with broken parts still opens", async () => {
    const path = join(home, "broken-preferences.json");
    await writeFile(
      path,
      JSON.stringify({
        values: {
          "logging.level": "loud",
          "models.favorites": ["c/d", "a/b"],
          "models.enabled": ["a/b", "e/f"],
        },
        keybindings: "broken",
      }),
    );
    const store = await PreferencesStore.open(path);
    // Favorites lead the ordered list they became part of.
    assert.deepEqual(store.get().values, {
      "models.enabled": ["c/d", "a/b", "e/f"],
    });
    assert.equal(store.get().earlierClient, undefined);
    assert.equal(store.value("logging.level"), "info");
  });
});
