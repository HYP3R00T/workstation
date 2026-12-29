// The studio every new one starts from works as it is: it builds, keeps its list, and its tool adds to it.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { cp, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import type {
  ConversationInfo,
  StudioInfo,
  Workspace,
} from "@workstation/protocol";
import { afterAll, beforeAll, test } from "vitest";
import { silentLogger } from "../../../base/logging/logger.ts";
import { type RunningCore, startCore } from "../../../core.ts";
import { allItems, client, signIn, until } from "../../../testing/helpers.ts";

let base: string;
let core: RunningCore;
let cookie: string;
const request = client(() => ({ url: core.url, cookie }));

beforeAll(async () => {
  base = await mkdtemp(join(tmpdir(), "ws-template-"));
  const home = join(base, "data");
  await cp(
    fileURLToPath(new URL("../template", import.meta.url)),
    join(home, "studios", "my-studio"),
    { recursive: true },
  );
  core = await startCore({
    scripted: true,
    home,
    port: 0,
    log: silentLogger,
    picker: null,
    userHome: join(base, "home"),
    studios: { watch: false },
  });
  cookie = await signIn(core.url, core.home.token);
});

afterAll(async () => {
  await core.close();
  await rm(base, { recursive: true, force: true });
});

test("the template builds, and its screens and an agent share one list", async () => {
  const on = (
    await request<StudioInfo>("PUT", "/api/studios/my-studio", {
      enabled: true,
    })
  ).body;
  assert.equal(on.error, undefined);
  assert.equal(on.running, true);
  assert.equal(on.webVersion, 1);
  assert.equal(on.widgets?.[0]?.id, "my-studio/open");
  assert.equal(typeof on.widgets?.[0]?.page, "number");
  const api = "/api/studios/my-studio/api";
  const add = (text: string) =>
    request("POST", "/api/studios/my-studio/actions/add_item", {
      args: { text },
    });
  await add("From the screen");
  const workspace = (await request<Workspace>("GET", "/api/workspace")).body;
  const sectionId = workspace.sections.find(
    (item) => item.projectId === on.projectId,
  )?.id;
  const { id } = (
    await request<ConversationInfo>("POST", "/api/conversations", {
      sectionId,
      message: {
        clientId: randomUUID(),
        text: 'call the tool my_studio_add_item {"text":"From an agent"}',
      },
    })
  ).body;
  await until(async () =>
    (await allItems(core.url, cookie, 100, id)).find(
      (item) => item.kind === "toolResult",
    ),
  );
  await request("POST", `${api}/done`, { id: 1, done: true });
  assert.deepEqual((await request("GET", `${api}/items`)).body, [
    { id: 1, text: "From the screen", done: true },
    { id: 2, text: "From an agent", done: false },
  ]);

  // What is taken back stays so, also after the next change.
  const undo = (redo = false) =>
    request("POST", "/api/studios/my-studio/undo", { redo });
  await undo();
  await undo();
  await add("Later");
  assert.deepEqual((await request("GET", `${api}/items`)).body, [
    { id: 1, text: "From the screen", done: false },
    { id: 2, text: "Later", done: false },
  ]);
});

test("the tests it comes with pass", async () => {
  const { stdout } = await promisify(execFile)(process.execPath, ["--test"], {
    cwd: fileURLToPath(new URL("../template", import.meta.url)),
  });
  assert.match(stdout, /pass [1-9]/);
});
