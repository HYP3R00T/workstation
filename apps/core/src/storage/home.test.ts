import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { onTestFinished, test } from "vitest";
import { PreferencesStore } from "../preferences/store.ts";
import {
  dataUserHome,
  noteComputer,
  prepareDataFolder,
  resolveDataFolder,
  resolveHome,
} from "./home.ts";

test("the owner's folder is WORKSTATION_DATA, else the machine's setting, else ~/Workstation", async () => {
  const base = await mkdtemp(join(tmpdir(), "ws-home-"));
  try {
    const home = resolveHome(join(base, "machine"));
    const user = join(base, "user");
    assert.equal(
      (await resolveDataFolder(home, user, undefined)).root,
      join(user, "Workstation"),
    );
    await mkdir(home.core, { recursive: true });
    await writeFile(
      home.localPreferences,
      JSON.stringify({ values: { "workstation.folder": "~/my-brain" } }),
    );
    const chosen = await resolveDataFolder(home, user, undefined);
    assert.equal(chosen.root, join(user, "my-brain"));
    assert.equal(
      chosen.durable,
      join(user, "my-brain", "state", "durable.sqlite"),
    );
    assert.equal(
      (await resolveDataFolder(home, user, join(base, "elsewhere"))).root,
      join(base, "elsewhere"),
    );
    // An empty variable is no override.
    assert.equal(
      (await resolveDataFolder(home, user, "")).root,
      join(user, "my-brain"),
    );
  } finally {
    await rm(base, { recursive: true, force: true });
  }
});

test("naming the default machine home still resolves owner data under the user's home", async () => {
  const user = await mkdtemp(join(tmpdir(), "ws-preview-home-"));
  onTestFinished(() => rm(user, { recursive: true, force: true }));
  const machine = resolveHome(`${user}/.workstation/`);
  const separate = resolveHome(join(user, "test-machine"));
  const locate = async (home: typeof machine, override = "") =>
    (await resolveDataFolder(home, dataUserHome(home, user), override)).root;
  assert.equal(await locate(machine), join(user, "Workstation"));
  assert.equal(
    await locate(separate),
    join(separate.root, "user", "Workstation"),
  );
  for (const home of [machine, separate]) {
    await mkdir(home.core, { recursive: true });
    await writeFile(
      home.localPreferences,
      JSON.stringify({ values: { "workstation.folder": "~/configured" } }),
    );
  }
  assert.equal(await locate(machine), join(user, "configured"));
  assert.equal(
    await locate(separate),
    join(separate.root, "user", "configured"),
  );
  assert.equal(await locate(machine, "~/override"), join(user, "override"));
  assert.equal(
    await locate(separate, "~/override"),
    join(separate.root, "user", "override"),
  );
});

test("local settings stay on this computer, the rest go to the owner's folder", async () => {
  const base = await mkdtemp(join(tmpdir(), "ws-home-"));
  try {
    const shared = join(base, "shared.json");
    const local = join(base, "local.json");
    const store = await PreferencesStore.open(shared, local);
    await store.patch({
      revision: store.get().revision,
      set: {
        "workstation.folder": "~/my-brain",
        "openIn.editor": "zed",
        "logging.level": "debug",
      },
    });
    const sharedValues = JSON.parse(await readFile(shared, "utf8")).values;
    const localValues = JSON.parse(await readFile(local, "utf8")).values;
    assert.deepEqual(sharedValues, { "logging.level": "debug" });
    assert.deepEqual(localValues, {
      "workstation.folder": "~/my-brain",
      "openIn.editor": "zed",
    });
    const again = await PreferencesStore.open(shared, local);
    assert.equal(again.value("openIn.editor"), "zed");
    assert.equal(again.value("logging.level"), "debug");
  } finally {
    await rm(base, { recursive: true, force: true });
  }
});

test("the folder is laid out once, and a computer it has not seen is noticed", async () => {
  const base = await mkdtemp(join(tmpdir(), "ws-home-"));
  try {
    const user = join(base, "user");
    const first = resolveHome(join(base, "first"));
    const second = resolveHome(join(base, "second"));
    await mkdir(first.core, { recursive: true });
    await mkdir(second.core, { recursive: true });
    const data = await resolveDataFolder(first, user, undefined);
    await prepareDataFolder(data);
    await writeFile(join(data.setup, "README.md"), "Mine.\n");
    await prepareDataFolder(data);
    assert.equal(
      await readFile(join(data.setup, "README.md"), "utf8"),
      "Mine.\n",
    );
    assert.match(
      await readFile(join(data.root, ".gitignore"), "utf8"),
      /^state\/$/m,
    );
    // The first computer is not "new": there was none before it.
    assert.equal(await noteComputer(first, data), false);
    assert.equal(await noteComputer(first, data), false);
    assert.equal(await noteComputer(second, data), true);
    assert.equal(await noteComputer(second, data), false);
    const marker = JSON.parse(await readFile(data.marker, "utf8"));
    assert.equal(marker.layout, 2);
    assert.equal(marker.computers.length, 2);
  } finally {
    await rm(base, { recursive: true, force: true });
  }
});
