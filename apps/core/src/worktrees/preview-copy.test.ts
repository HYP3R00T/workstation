// What a second Workstation gets of the owner's machine folder.
import assert from "node:assert/strict";
import { mkdir, mkdtemp, readdir, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { copyForPreview } from "./preview-copy.ts";

test("a copy gets the sign-ins to models only when it is the owner's own, and no other key", async () => {
  const base = await mkdtemp(join(tmpdir(), "ws-preview-copy-"));
  const live = join(base, "live");
  const data = join(base, "Workstation");
  const files = {
    "core/credentials.json": JSON.stringify({
      version: 1,
      credentials: {
        plan: { type: "oauth", access: "MODEL", refresh: "RENEWS" },
        paid: { type: "api_key", key: "MODEL" },
      },
    }),
    "core/preferences.json": '{"values":{"workstation.folder":"elsewhere"}}',
    ...Object.fromEntries(
      [
        ...["token", "sessions.json", "secrets.json", "secrets.key"],
        ...["media.json", "servers.json", "server-sign-ins.json"],
        ...["computers.json", "yeses.json", "hooks.json", "widgets.json"],
        ...["desktop/Cookies", "made-later.json"],
      ].map((name) => [`core/${name}`, "PRIVATE"]),
    ),
    "studios/add-on/index.ts": "code",
    "studios/add-on/.env": "PRIVATE",
  };
  for (const [name, text] of Object.entries(files)) {
    await mkdir(join(live, name, ".."), { recursive: true });
    await writeFile(join(live, name), text);
  }
  await mkdir(data);
  for (const keys of [true, false]) {
    const to = join(base, keys ? "mine" : "agent");
    await copyForPreview({ live, to, keys, data });
    const names = await readdir(join(to, "core"));
    assert.deepEqual(names.sort(), [
      ...(keys ? ["credentials.json"] : []),
      "preferences.json",
    ]);
    const all = await readdir(to, { recursive: true, withFileTypes: true });
    let text = "";
    for (const one of all)
      if (one.isFile())
        text += await readFile(join(one.parentPath, one.name), "utf8");
    assert.doesNotMatch(text, /PRIVATE|RENEWS|elsewhere/);
    assert.equal(text.includes("MODEL"), keys);
    assert.match(text, /code/);
  }
});
