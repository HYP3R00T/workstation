// What a new conversation starts with in a project that has a model of its own, and what the page is told of it before.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ConversationInfo, Project } from "@workstation/protocol";
import { afterAll, beforeAll, test } from "vitest";
import { keysFor, paidProvider } from "../../testing/paid-provider.ts";
import {
  type ScriptedCore,
  scriptedCore,
} from "../../testing/scripted-core.ts";

const THINKS = { provider: "thinks", modelId: "thinks-1" };
const ALWAYS = { provider: "thinks", modelId: "always-1" };
const OWN = { provider: "own", modelId: "own-1" };
const SMALL = { provider: "small", modelId: "small-1" };
const base = mkdtempSync(join(tmpdir(), "ws-starts-"));
let s: ScriptedCore;
let project: string;
let sectionId: string;

beforeAll(async () => {
  const home = join(base, "data");
  const folder = join(base, "code");
  for (const made of [join(home, "core"), folder])
    mkdirSync(made, { recursive: true });
  const thinks = paidProvider("thinks", 0);
  const [model] = thinks.getModels();
  assert(model);
  const both = [
    { ...model, reasoning: true },
    {
      ...model,
      id: "always-1",
      reasoning: true,
      thinkingLevelMap: { off: null, minimal: null },
    },
  ];
  thinks.getModels = () => both;
  const providers = [
    paidProvider("own", 0),
    paidProvider("small", 0),
    thinks,
  ] as const;
  writeFileSync(join(home, "core", "credentials.json"), keysFor(...providers));
  s = await scriptedCore({ home, extraProviders: [...providers] });
  await s.request("PUT", "/api/model", OWN);
  project = (
    await s.request<Project>("POST", "/api/projects", {
      name: "Own model",
      folders: [folder],
    })
  ).body.id;
  sectionId =
    (await s.workspace()).sections.find((item) => item.projectId === project)
      ?.id ?? "";
});
afterAll(async () => {
  await s.close();
  rmSync(base, { recursive: true, force: true });
});

const shown = async () => (await s.workspace()).starts?.[project];
const make = async (input = {}) =>
  (await s.request<ConversationInfo>("POST", "/api/conversations", input)).body;

test("the page is told the project's model, and a pick for the next conversation wins over it once", async () => {
  // The pick from before is used up first.
  await make();
  assert.equal(await shown(), undefined);
  await s.request("PATCH", `/api/projects/${project}`, { model: SMALL });
  assert.deepEqual((await shown())?.model, SMALL);
  assert.deepEqual((await make({ sectionId })).model, SMALL);

  await s.request("PUT", "/api/model", OWN);
  assert.deepEqual((await shown())?.model, OWN);
  assert.deepEqual((await make({ sectionId })).model, OWN);

  assert.deepEqual((await shown())?.model, SMALL);
  assert.deepEqual((await make({ sectionId })).model, SMALL);
});

test("another model goes on from the thinking level that was shown", async () => {
  await s.request("PATCH", `/api/projects/${project}`, { model: null });
  await s.request("PUT", "/api/model", THINKS);
  await s.request("PUT", "/api/thinking", { level: "off" });
  // This one always thinks, so its least level is shown, and the next model starts from there.
  await s.request("PUT", "/api/model", ALWAYS);
  const made = await make();
  assert.equal(made.thinkingLevel, "low");
  const { body } = await s.request<ConversationInfo>(
    "PUT",
    `/api/conversations/${made.id}/model`,
    THINKS,
  );
  assert.equal(body.thinkingLevel, "low");
  await s.request("PATCH", `/api/projects/${project}`, { model: THINKS });
  assert.equal((await shown())?.thinkingLevel, "low");
  assert.equal((await make({ sectionId })).thinkingLevel, "low");
});
