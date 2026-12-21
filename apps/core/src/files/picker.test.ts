import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";
import type {
  FolderListing,
  PickedPaths,
  PickerInfo,
} from "@workstation/protocol";
import { type RunningCore, startCore } from "../core.ts";
import { silentLogger } from "../logging/logger.ts";
import { signIn } from "../testing/helpers.ts";
import type { PickRequest } from "./native-picker.ts";

describe("choosing files and folders", () => {
  let home: string;
  let core: RunningCore;
  let cookie: string;
  const asked: PickRequest[] = [];

  const call = async <T>(method: string, path: string, body?: unknown) => {
    const response = await fetch(`${core.url}${path}`, {
      method,
      headers: {
        cookie,
        origin: core.url,
        ...(body === undefined ? {} : { "content-type": "application/json" }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    return { status: response.status, body: (await response.json()) as T };
  };

  before(async () => {
    home = await mkdtemp(join(tmpdir(), "workstation-picker-test-"));
    await mkdir(join(home, "tree", ".config"), { recursive: true });
    await mkdir(join(home, "tree", "src"));
    await writeFile(join(home, "tree", ".env.example"), "");
    await writeFile(join(home, "tree", "readme.md"), "");
    core = await startCore({
      scripted: true,
      home: join(home, "data"),
      port: 0,
      log: silentLogger,
      // A stand-in for the system's dialog, so no window opens.
      picker: {
        name: "test",
        pick: async (request) => {
          asked.push(request);
          return request.kind === "folder"
            ? [join(home, "tree")]
            : [join(home, "tree", "readme.md")];
        },
      },
    });
    cookie = await signIn(core.url, core.home.token);
  });

  after(async () => {
    await core.close();
    await rm(home, { recursive: true, force: true });
  });

  test("hidden files and folders are listed only when asked for", async () => {
    const path = encodeURIComponent(join(home, "tree"));
    const plain = await call<FolderListing>(
      "GET",
      `/api/folders?path=${path}&files=1`,
    );
    assert.deepEqual(
      plain.body.folders.map((item) => item.name),
      ["src"],
    );
    assert.deepEqual(
      plain.body.files?.map((item) => item.name),
      ["readme.md"],
    );
    const all = await call<FolderListing>(
      "GET",
      `/api/folders?path=${path}&files=1&hidden=1`,
    );
    assert.deepEqual(
      all.body.folders.map((item) => item.name),
      [".config", "src"],
    );
    assert.deepEqual(
      all.body.files?.map((item) => item.name),
      [".env.example", "readme.md"],
    );
  });

  test("Core opens the computer's own picker and returns what was chosen", async () => {
    const info = await call<PickerInfo>("GET", "/api/picker");
    assert.equal(info.body.available, true);
    const folder = await call<PickedPaths>("POST", "/api/picker", {
      kind: "folder",
      start: home,
    });
    assert.deepEqual(folder.body.paths, [join(home, "tree")]);
    assert.equal(asked.at(-1)?.kind, "folder");
    assert.equal(asked.at(-1)?.start, home);
    const files = await call<PickedPaths>("POST", "/api/picker", {
      kind: "files",
    });
    assert.deepEqual(files.body.paths, [join(home, "tree", "readme.md")]);
    const wrong = await call("POST", "/api/picker", { kind: "everything" });
    assert.equal(wrong.status, 400);
  });

  test("without a desktop there is no picker to open", async () => {
    const bare = await startCore({
      scripted: true,
      home: join(home, "bare"),
      port: 0,
      log: silentLogger,
      picker: null,
    });
    try {
      const bareCookie = await signIn(bare.url, bare.home.token);
      const headers = { cookie: bareCookie, origin: bare.url };
      const info = (await (
        await fetch(`${bare.url}/api/picker`, { headers })
      ).json()) as PickerInfo;
      assert.equal(info.available, false);
      const opened = await fetch(`${bare.url}/api/picker`, {
        method: "POST",
        headers: { ...headers, "content-type": "application/json" },
        body: JSON.stringify({ kind: "folder" }),
      });
      assert.equal(opened.status, 501);
    } finally {
      await bare.close();
    }
  });
});
