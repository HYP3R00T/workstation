// The `studios` tool through a running Core: making a studio, reading its errors, and asking before starting another's.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import {
  cp,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type {
  ConversationInfo,
  ConversationSetup,
  Project,
  StudioInfo,
  Workspace,
} from "@workstation/protocol";
import { afterAll, beforeAll, test } from "vitest";
import { studioId } from "../../../apps/studios/folders/create.ts";
import { silentLogger } from "../../../base/logging/logger.ts";
import { type RunningCore, startCore } from "../../../core.ts";
import { allItems, client, signIn, until } from "../../../testing/helpers.ts";

let base: string;
let core: RunningCore;
let cookie: string;
const request = client(() => ({ url: core.url, cookie }));

const start = async () => {
  core = await startCore({
    scripted: true,
    home: join(base, "data"),
    port: 0,
    stubTokensPerSecond: 0,
    log: silentLogger,
    picker: null,
    userHome: join(base, "home"),
    studios: { watch: false },
  });
  cookie = await signIn(core.url, core.home.token);
};

const chat = async () =>
  (await request<ConversationInfo>("POST", "/api/conversations", {})).body.id;

/** Has the scripted model call the tool; `answer` answers the question the call waits on. */
const studios = async (
  id: number,
  args: Record<string, unknown>,
  answer?: boolean,
) => {
  const results = async () =>
    (await allItems(core.url, cookie, 100, id)).flatMap((item) =>
      item.kind === "toolResult" && item.name === "studios" ? [item] : [],
    );
  const before = (await results()).length;
  await request("POST", `/api/conversations/${id}/messages`, {
    clientId: randomUUID(),
    text: `call the tool studios ${JSON.stringify(args)}`,
  });
  let question: string | undefined;
  if (answer !== undefined) {
    const waiting = await until(async () =>
      (await request<Workspace>("GET", "/api/workspace")).body.questions?.find(
        (item) => item.conversationId === id && item.resolution === undefined,
      ),
    );
    question = waiting.question.title;
    await request("POST", `/api/conversations/${id}/answer`, {
      callId: waiting.callId,
      answer: { outcome: "answered", value: answer },
    });
  }
  const result = await until(async () => (await results())[before]);
  return {
    text: result.output.text,
    isError: result.isError === true,
    question,
  };
};

beforeAll(async () => {
  base = await mkdtemp(join(tmpdir(), "ws-studios-tool-"));
  await cp(
    fileURLToPath(
      new URL("../../../apps/studios/fixtures/hello", import.meta.url),
    ),
    join(base, "data", "studios", "hello"),
    { recursive: true },
  );
  await start();
});

afterAll(async () => {
  await core.close();
  await rm(base, { recursive: true, force: true });
});

test("an id comes from the name", () => {
  assert.equal(studioId("Video Editor!"), "video-editor");
  assert.equal(studioId("  3D prints"), "studio-3d-prints");
  assert.equal(studioId("Café"), "cafe");
  assert.equal(studioId("写真"), "studio");
});

test("an agent makes a studio, reads its errors and switches it without asking, also after a restart", async () => {
  const here = await chat();
  const made = await studios(here, {
    action: "create",
    name: "Video editor",
    description: "Cut clips",
  });
  assert.equal(made.isError, false, made.text);
  assert.match(made.text, /video-editor {2}"Video editor" {2}running/);
  const folder = join(core.data.studioCode, "video-editor");
  assert.deepEqual((await readdir(folder)).sort(), [
    ".gitignore",
    "AGENTS.md",
    "core",
    "studio.json",
    "web",
    "widgets",
  ]);
  assert.match(made.text, new RegExp(folder));
  const again = await studios(here, { action: "create", name: "Video editor" });
  assert.equal(again.isError, true);
  assert.match(again.text, /already a studio video-editor/);

  const file = join(folder, "core", "items.ts");
  const good = await readFile(file, "utf8");
  await writeFile(file, `${good}\nconst broken = ;\n`);
  assert.match(
    (await studios(here, { action: "reload", id: "video-editor" })).text,
    /Error: .*did not load/,
  );
  assert.match(
    (await studios(here, { action: "errors", id: "video-editor" })).text,
    /build: [\s\S]*items\.ts/,
  );
  await writeFile(file, good);

  assert.match(
    (await studios(here, { action: "off", id: "video-editor" })).text,
    / off /,
  );
  await core.close();
  await start();
  assert.match(
    (await studios(here, { action: "on", id: "video-editor" })).text,
    / running /,
  );
});

test("a studio made elsewhere is switched on only after the person's yes", async () => {
  const here = await chat();
  assert.match(
    (await studios(here, { action: "list" })).text,
    /hello {2}"Hello studio" {2}off/,
  );
  const no = await studios(here, { action: "on", id: "hello" }, false);
  assert.equal(no.question, "Switch on Hello studio?");
  assert.equal(no.isError, true);
  assert.match(no.text, /did not agree/);
  const yes = await studios(here, { action: "on", id: "hello" }, true);
  assert.match(yes.text, / running /);
  // The one made in the first conversation is another's here too.
  await request("PUT", "/api/studios/video-editor", { enabled: false });
  await studios(here, { action: "on", id: "video-editor" }, false);
  assert.equal(
    (
      await request<{ studios: StudioInfo[] }>("GET", "/api/studios")
    ).body.studios.find((item) => item.id === "video-editor")?.enabled,
    false,
  );
});

test("an agent offers a studio's tools outside its project, Athena among them", async () => {
  const here = await chat();
  const { coordinator } = (await request<Workspace>("GET", "/api/workspace"))
    .body;
  const isOn = async (id: number | undefined) =>
    (
      await request<ConversationSetup>("GET", `/api/conversations/${id}/setup`)
    ).body.groups
      .flatMap((group) => group.tools)
      .find((tool) => tool.name === "hello_greet")?.enabled;
  assert.match(
    (await studios(here, { action: "list" })).text,
    /Tools: hello_greet, hello_add, on in its own project\. To use one from elsewhere, hand the work to/,
  );
  assert.equal(await isOn(coordinator), false);
  const everywhere = { action: "offer", id: "hello", to: "everywhere" };
  const refused = await studios(here, everywhere, false);
  assert.match(refused.question ?? "", /tools of .* everywhere\?/);
  assert.equal(await isOn(coordinator), false);
  const offered = await studios(here, everywhere, true);
  assert.match(offered.text, /on in its own project, everywhere/);
  assert.equal(await isOn(coordinator), true);
  assert.equal(await isOn(here), true);
  await studios(here, { action: "offer", id: "hello", offered: false });
  assert.equal(await isOn(coordinator), false);
  const project = (
    await request<Project>("POST", "/api/projects", {
      name: "Garden",
      folders: [],
    })
  ).body;
  assert.match(
    (await studios(here, { ...everywhere, to: "Garden" }, true)).text,
    /its own project, Garden/,
  );
  const { projects } = (await request<Workspace>("GET", "/api/workspace")).body;
  assert.equal(
    projects.find((item) => item.id === project.id)?.tools?.hello_greet,
    true,
  );
  const none = await studios(here, { action: "offer", id: "hello", to: "Sea" });
  assert.equal(none.isError, true);
});

test("a studio kept elsewhere runs from its own folder after a yes, and is forgotten without a trace on it", async () => {
  const here = await chat();
  const folder = join(base, "repos", "garden");
  await mkdir(join(base, "repos"));
  const make = {
    action: "create",
    name: "Garden",
    description: "Beds",
    folder,
  };
  const refused = await studios(here, make, false);
  assert.equal(refused.isError, true);
  assert.equal(existsSync(folder), false);
  const made = await studios(here, make, true);
  assert.match(made.question ?? "", /Make Garden there\?/);
  assert.match(made.text, new RegExp(`garden .*on|running.*${folder}`));

  const gone = await studios(here, { action: "forget", id: "garden" });
  assert.equal(gone.isError, false, gone.text);
  assert.ok(existsSync(join(folder, "studio.json")));
  assert.doesNotMatch((await studios(here, { action: "list" })).text, /garden/);

  const other = await chat();
  const added = await studios(other, { action: "add", folder }, true);
  assert.match(added.question ?? "", /Add the studio Garden\?/);
  assert.match(added.text, new RegExp(folder));
  for (const wrong of [folder, base, "garden"])
    assert.equal(
      (await studios(other, { action: "add", folder: wrong })).isError,
      true,
      wrong,
    );
  assert.equal(
    (await studios(other, { action: "forget", id: "video-editor" })).isError,
    true,
  );
});

test("where the agent cannot ask, another's studio stays off", async () => {
  const here = await chat();
  await request("PUT", `/api/conversations/${here}/tools`, {
    tools: { ask_human: false },
  });
  const refused = await studios(here, { action: "on", id: "video-editor" });
  assert.equal(refused.isError, true);
  assert.match(refused.text, /cannot ask them/);
});
