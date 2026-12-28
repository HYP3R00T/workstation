// The `show_artifact` tool, from a file an agent wrote to the page the person sees: its versions, going back, what is
// kept apart from the project, and what goes away by itself.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type {
  Artifact,
  ConversationInfo,
  Project,
} from "@workstation/protocol";
import { artifactIn } from "@workstation/protocol";
import { afterAll, beforeAll, test } from "vitest";
import { Artifacts } from "../../../apps/artifacts/artifacts.ts";
import { silentLogger } from "../../../base/logging/logger.ts";
import { allItems, assistantText } from "../../../testing/helpers.ts";
import {
  type ScriptedCore,
  scriptedCore,
} from "../../../testing/scripted-core.ts";

let s: ScriptedCore;
let id: number;
let repo: string;
let scratch: string;
beforeAll(async () => {
  s = await scriptedCore();
  repo = join(s.base, "garden");
  await mkdir(repo);
  const project = await s.request<Project>("POST", "/api/projects", {
    name: "Garden",
    folders: [repo],
  });
  const sectionId = (await s.workspace()).sections.find(
    (item) => item.projectId === project.body.id,
  )?.id;
  id = (
    await s.request<ConversationInfo>("POST", "/api/conversations", {
      sectionId,
    })
  ).body.id;
  scratch = join(s.core.data.root, "projects", "garden", "scratch");
  await mkdir(scratch, { recursive: true });
});
afterAll(() => s.close());

const show = (args: object) => s.tool(id, "show_artifact", args as never);
const list = async () =>
  (await s.request<Artifact[]>("GET", "/api/artifacts")).body;
const page = async (artifact: string, n: number) => {
  const answer = await fetch(
    `${s.core.url}/api/artifacts/${artifact}/pages/${n}`,
    { headers: { cookie: s.cookie } },
  );
  return {
    status: answer.status,
    policy: answer.headers.get("content-security-policy") ?? "",
    text: await answer.text(),
  };
};
const one = async () => {
  const [artifact] = await list();
  assert.ok(artifact !== undefined);
  return artifact;
};

test("a file is shown apart from the app and the project, and shown again it is the next version", async () => {
  const file = join(scratch, "booking.html");
  await writeFile(file, "<h1>One</h1>");
  const first = await show({ file, title: "Booking page" });
  assert.equal(first.isError, false, first.text);
  assert.deepEqual(artifactIn(first.text), { id: "booking-page", version: 1 });
  const seen = await page("booking-page", 1);
  assert.equal(seen.status, 200);
  assert.match(
    seen.policy,
    /^sandbox allow-scripts allow-forms; default-src 'none'.*form-action 'none'/,
  );
  assert.doesNotMatch(seen.policy, /same-origin/);
  assert.match(seen.text, /^<!doctype html><h1>One<\/h1>/);
  // Nothing new in it is no new version.
  assert.match((await show({ file })).text, /version 1\.\n.*no new version/);
  await writeFile(file, "<h1>Two</h1>");
  const second = await show({ file, note: "Another heading" });
  assert.deepEqual(artifactIn(second.text), { id: "booking-page", version: 2 });
  assert.match((await page("booking-page", 1)).text, /One/);
  const artifact = await one();
  assert.equal(artifact.title, "Booking page");
  assert.equal(artifact.conversationId, id);
  assert.deepEqual(
    artifact.versions.map(({ n, note }) => [n, note]),
    [
      [1, undefined],
      [2, "Another heading"],
    ],
  );
  assert.deepEqual(await readdir(repo), []);
});

test("going back makes the older version the newest, and the agent hears of it", async () => {
  const file = join(scratch, "booking.html");
  const back = () =>
    s.request<Artifact>("POST", "/api/artifacts/booking-page/restore/1");
  assert.equal((await back()).body.versions.at(-1)?.note, "Version 1 again");
  assert.match((await page("booking-page", 3)).text, /One/);
  // The agent goes on from what the person sees.
  assert.equal(await readFile(file, "utf8"), "<h1>One</h1>");
  const said = async () => {
    await s.request("POST", `/api/conversations/${id}/messages`, {
      clientId: crypto.randomUUID(),
      text: "show the envelope of this",
    });
    for (;;) {
      const items = await allItems(s.core.url, s.cookie, 100, id);
      const at = items.findLastIndex(
        (item) =>
          item.kind === "user" &&
          item.text.text === "show the envelope of this",
      );
      const answer = items
        .slice(at + 1)
        .find((item) => item.kind === "assistant");
      if (at >= 0 && answer !== undefined) return assistantText(answer);
      await new Promise((done) => setTimeout(done, 50));
    }
  };
  assert.match(await said(), /took the artifact .* back to its version 1/);
  // One the agent has gone on with is left alone.
  await writeFile(file, "<h1>Half done</h1>");
  await back();
  assert.equal(await readFile(file, "utf8"), "<h1>Half done</h1>");
});

test("a document is laid out from its Markdown, and nothing in it runs", async () => {
  const file = join(scratch, "plan.md");
  await writeFile(
    file,
    "---\ntag: x\n---\n# The plan\n\n## Costs & time\n\n| a | b |\n| - | - |\n| 1 | 2 |\n\n- [x] done\n\n<script>alert(1)</script>\n\n[bad](javascript:alert) [good](https://example.org)\n",
  );
  const shown = await show({ file, title: "Plan <b>" });
  assert.deepEqual(artifactIn(shown.text), { id: "plan-b", version: 1 });
  const { text } = await page("plan-b", 1);
  assert.match(text, /<main><h1 id="the-plan">The plan<\/h1>/);
  assert.match(text, /<h2 id="costs--time">/);
  assert.match(text, /<td>1<\/td>/);
  assert.match(text, /<title>Plan &lt;b><\/title>/);
  assert.match(text, /&lt;script&gt;alert/);
  assert.doesNotMatch(text, /javascript:|tag: x/);
  const kept = join(s.core.data.artifacts, "plan-b", "1.md");
  assert.equal(await readFile(kept, "utf8"), await readFile(file, "utf8"));
  await s.request("DELETE", "/api/artifacts/plan-b");
});

test("only a page from where the conversation works or keeps its files is shown", async () => {
  const outside = join(s.base, "outside.html");
  await writeFile(outside, "<p>secret</p>");
  const refused = async (args: object, why: RegExp) => {
    const { isError, text } = await show(args);
    assert.equal(isError, true);
    assert.match(text, why);
  };
  await refused({ file: outside, title: "A" }, /Write it in .*garden\/scratch/);
  await refused({ file: join(scratch, "gone.html"), title: "A" }, /no such/);
  await refused({ file: join(scratch, "a.txt"), title: "A" }, /HTML file/);
  await writeFile(join(scratch, "untitled.html"), "<p>x</p>");
  await refused({ file: join(scratch, "untitled.html") }, /title/);
  for (const path of ["pages/99", "pictures/99"])
    assert.equal(
      (await s.request("GET", `/api/artifacts/booking-page/${path}`)).status,
      404,
    );
  assert.equal(
    (await s.request("DELETE", "/api/artifacts/..%2Fsettings")).status,
    404,
  );
});

test("one that nobody keeps goes after a month without a change, and a kept one stays", async () => {
  await writeFile(join(scratch, "other.html"), "<p>other</p>");
  await show({ file: join(scratch, "other.html"), title: "Other" });
  await s.request("PUT", "/api/artifacts/other", { kept: true });
  const folder = s.core.data.artifacts;
  const later = await Artifacts.open({
    folder,
    log: silentLogger,
    now: () => Date.now() + 31 * 24 * 60 * 60 * 1000,
    conversations: undefined as never,
  });
  later.close();
  assert.deepEqual(
    later.list().map((item) => item.id),
    ["other"],
  );
  assert.equal(existsSync(join(folder, "booking-page")), false);
  await s.request("DELETE", "/api/artifacts/other");
  assert.equal(existsSync(join(folder, "other")), false);
});
