// A folder an agent wants in a project waits for the person's yes on a card that names it.
import "../../../testing/throwaway-home.ts";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, renameSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import type {
  AskQuestion,
  FolderListing,
  Workspace,
} from "@workstation/protocol";
import { afterAll, beforeAll, test } from "vitest";
import { allItems, until } from "../../../testing/helpers.ts";
import {
  type ScriptedCore,
  scriptedCore,
} from "../../../testing/scripted-core.ts";
import { home, removeHome } from "../../../testing/throwaway-home.ts";

let s: ScriptedCore;
let athena: number;
const at = (name: string) => {
  mkdirSync(join(home, name), { recursive: true });
  return join(home, name);
};
const projects = async () => (await s.workspace()).projects;

beforeAll(async () => {
  s = await scriptedCore({ adminMode: "full" });
  athena = (await s.workspace()).coordinator;
});
afterAll(async () => {
  await s.close();
  removeHome();
});

/** Calls an admin tool, and answers the card when one is to come. */
async function call(
  name: string,
  args: object,
  answer?: (question: AskQuestion) => boolean,
) {
  const results = async () =>
    (await allItems(s.core.url, s.cookie, 100, athena)).flatMap((item) =>
      item.kind === "toolResult" && item.name === name ? [item] : [],
    );
  const count = (await results()).length;
  await s.request("POST", `/api/conversations/${athena}/messages`, {
    clientId: randomUUID(),
    text: `admin ${name} ${JSON.stringify(args)}`,
  });
  if (answer !== undefined) {
    const waiting = await until(async () =>
      (
        await s.request<Workspace>("GET", "/api/workspace")
      ).body.questions?.find((item) => item.state === "pending"),
    );
    await s.request("POST", `/api/conversations/${athena}/answer`, {
      callId: waiting.callId,
      answer: { outcome: "answered", value: answer(waiting.question) },
    });
  }
  const result = await until(async () => (await results())[count]);
  return { text: result.output.text, isError: result.isError === true };
}

test("a new project's folder, and one more, each wait for a yes", async () => {
  const site = at("site");
  const make = {
    action: "create",
    kind: "project",
    name: "Site",
    folder: site,
  };
  const no = await call("admin_organize", make, (question) => {
    assert.equal(question.title, "Add ~/site to the project Site?");
    assert.match(question.message ?? "", /change everything in this folder/);
    assert.equal(question.cardOnly, true);
    return false;
  });
  assert.equal(no.isError, true);
  assert.equal((await projects()).length, 0);
  assert.equal((await call("admin_organize", make, () => true)).isError, false);
  assert.deepEqual((await projects())[0]?.folders, [site]);

  const more = at("more");
  const add = { action: "update", project: "Site", addFolder: more };
  await call("admin_organize", add, () => false);
  assert.deepEqual((await projects())[0]?.folders, [site]);
  await call("admin_organize", add, () => true);
  assert.deepEqual((await projects())[0]?.folders, [site, more]);
});

test("the switch for the whole home folder gives no such yes", async () => {
  const { body } = await s.request<{ revision: string }>(
    "GET",
    "/api/preferences",
  );
  await s.request("PATCH", "/api/preferences", {
    revision: body.revision,
    set: { "agents.wholeHome": true },
  });
  const count = (await projects()).length;
  await call(
    "admin_organize",
    { action: "create", kind: "project", name: "Open", folder: at("open") },
    () => false,
  );
  assert.equal((await projects()).length, count);
});

test("a folder that is open for good already needs none", async () => {
  const said = await call("admin_organize", {
    action: "create",
    kind: "project",
    name: "Part",
    folder: at("site/part"),
  });
  assert.equal(said.isError, false, said.text);
});

test("a folder that starts programs is named as one, and what stays closed is refused", async () => {
  await call(
    "admin_organize",
    {
      action: "create",
      kind: "project",
      name: "Desk",
      folder: at(".config/hypr"),
    },
    (question) => {
      assert.match(question.message ?? "", /can start programs outside/);
      return false;
    },
  );
  for (const folder of [home, at(".ssh"), "/etc", "site"]) {
    const said = await call("admin_organize", {
      action: "create",
      kind: "project",
      name: "No",
      folder,
    });
    assert.equal(said.isError, true, folder);
  }
});

test("a yes does not follow a link put in the folder's way", async () => {
  const swapped = at("swapped");
  const said = await call(
    "admin_organize",
    { action: "create", kind: "project", name: "Swapped", folder: swapped },
    () => {
      renameSync(swapped, join(home, "aside"));
      symlinkSync(at("Documents"), swapped);
      return true;
    },
  );
  assert.equal(said.isError, true);
  assert.match(said.text, /not what it was/);
  assert.equal(
    (await projects()).some((project) => project.name === "Swapped"),
    false,
  );
});

test("a folder to be made is made only after the yes", async () => {
  await s.request("PUT", "/api/workspace-folders", { add: at("work") });
  const make = {
    ...{ action: "create", kind: "project", name: "New", makeFolder: true },
    folder: join(home, "work/new"),
  };
  await call("admin_organize", make, () => false);
  assert.equal(existsSync(make.folder), false);
  assert.equal((await call("admin_organize", make, () => true)).isError, false);
  assert.equal(existsSync(make.folder), true);
});

test("the page is told of such a folder when the owner chooses it themselves", async () => {
  mkdirSync(join(home, ".config/hypr"), { recursive: true });
  mkdirSync(join(home, "plain"), { recursive: true });
  const starts = async (path: string) =>
    (
      await s.request<FolderListing>(
        "GET",
        `/api/folders?${new URLSearchParams({ path: join(home, path) })}`,
      )
    ).body.starts;
  assert.equal(await starts(".config/hypr"), true);
  assert.equal(await starts(".local/bin"), true);
  assert.equal(await starts("plain"), undefined);
});
