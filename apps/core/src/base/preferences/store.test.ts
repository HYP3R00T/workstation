import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Preferences } from "@workstation/protocol";
import { afterAll, beforeAll, describe, test } from "vitest";
import { type RunningCore, startCore } from "../../core.ts";
import { EventStream, signIn } from "../../testing/helpers.ts";
import { silentLogger } from "../logging/logger.ts";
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

  beforeAll(async () => {
    home = await mkdtemp(join(tmpdir(), "workstation-preferences-test-"));
    core = await startCore({
      scripted: true,
      home,
      port: 0,
      log: silentLogger,
    });
    cookie = await signIn(core.url, core.home.token);
  });

  afterAll(async () => {
    await core.close();
    await rm(home, { recursive: true, force: true });
  });

  test("starts empty, saves a change owner-only, and tells every browser", async () => {
    const events = await EventStream.open(core.url, cookie);
    try {
      const first = await call("GET");
      assert.deepEqual(first.body.values, {});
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
      assert.equal((await stat(core.data.preferences)).mode & 0o777, 0o600);
      assert.match(await readFile(core.data.preferences, "utf8"), /debug/);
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

  test("an old file with broken parts still opens", async () => {
    const path = join(home, "broken-preferences.json");
    await writeFile(
      path,
      JSON.stringify({
        values: {
          "logging.level": "loud",
          "gone.setting": 1,
          "appearance.theme": "dark",
          "models.enabled": ["a/b", "e/f"],
        },
      }),
    );
    const store = await PreferencesStore.open(path);
    assert.deepEqual(store.get().values, {
      "models.enabled": ["a/b", "e/f"],
    });
    assert.equal(store.value("logging.level"), "info");
  });
});

test("a setting with a new name keeps the value stored under the old one", async () => {
  const dir = await mkdtemp(join(tmpdir(), "workstation-preferences-test-"));
  const file = join(dir, "preferences.json");
  await writeFile(
    file,
    JSON.stringify({ values: { "chat.titleModel": "stub/stub-1" } }),
  );
  const store = await PreferencesStore.open(file);
  assert.equal(store.value("models.background"), "stub/stub-1");
  await rm(dir, { recursive: true, force: true });
});

test("a setting of a newer version stays in the file", async () => {
  const dir = await mkdtemp(join(tmpdir(), "workstation-preferences-test-"));
  try {
    const path = join(dir, "preferences.json");
    await writeFile(path, JSON.stringify({ values: { "of.later": 1 } }));
    const store = await PreferencesStore.open(path);
    const { revision, values } = store.get();
    assert.deepEqual(values, {});
    await store.patch({ revision, set: { "logging.level": "debug" } });
    assert.deepEqual(JSON.parse(await readFile(path, "utf8")).values, {
      "of.later": 1,
      "logging.level": "debug",
    });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
