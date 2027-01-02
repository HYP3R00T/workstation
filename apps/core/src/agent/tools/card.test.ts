// What a model is told of the tools it is sent with the first request: each with its card, and the question tool without
// the fields that only one who leads others needs.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type {
  ConversationInfo,
  Project,
  ToolCatalog,
} from "@workstation/protocol";
import { afterAll, beforeAll, test } from "vitest";
import type { Tool } from "../../models/engine/ai.ts";
import { fauxAssistantMessage } from "../../models/engine/ai-faux.ts";
import { until } from "../../testing/helpers.ts";
import { keysFor, paidProvider } from "../../testing/paid-provider.ts";
import {
  type ScriptedCore,
  scriptedCore,
} from "../../testing/scripted-core.ts";
import { cardLines } from "./card.ts";

const own = paidProvider("own", 0);
const base = mkdtempSync(join(tmpdir(), "ws-cards-"));
let sent: Tool[] | undefined;
let s: ScriptedCore;
let plain: number;
let lead: number;

beforeAll(async () => {
  own.next = ({ messages }) => {
    sent ??= messages.flatMap((message) =>
      message.role === "system" ? [...(message.toolsAdded ?? [])] : [],
    );
    return fauxAssistantMessage("Paid answer");
  };
  const home = join(base, "data");
  const folder = join(base, "boats");
  mkdirSync(join(home, "core"), { recursive: true });
  mkdirSync(folder);
  writeFileSync(join(home, "core", "credentials.json"), keysFor(own));
  s = await scriptedCore({ home, extraProviders: [own] });
  await s.request("PUT", "/api/model", { provider: "own", modelId: "own-1" });
  const project = (
    await s.request<Project>("POST", "/api/projects", {
      name: "Boats",
      folders: [folder],
    })
  ).body.id;
  await s.request("POST", `/api/projects/${project}/coordinator`, {});
  const { projects, sections } = await s.workspace();
  lead = projects.find(({ id }) => id === project)?.coordinator ?? 0;
  plain = (
    await s.request<ConversationInfo>("POST", "/api/conversations", {
      sectionId: sections.find(({ projectId }) => projectId === project)?.id,
    })
  ).body.id;
});
afterAll(async () => {
  await s.close();
  rmSync(base, { recursive: true, force: true });
});

/** The tools in the first request of a conversation. */
async function firstTools(id: number): Promise<Tool[]> {
  sent = undefined;
  await s.request("POST", `/api/conversations/${id}/messages`, {
    clientId: randomUUID(),
    text: "Hello",
  });
  return until(async () => sent);
}

const fieldsOf = (tools: readonly Tool[]): string =>
  JSON.stringify(tools.find(({ name }) => name === "ask_human")?.parameters);

test("each tool of the first request says when to use it and when not, in the words of its card", async () => {
  const tools = await firstTools(plain);
  const { groups } = (await s.request<ToolCatalog>("GET", "/api/tools")).body;
  const known = groups.flatMap((group) => group.tools);
  assert.ok(tools.length >= 10, `${tools.length} tools were sent`);
  for (const { name, description } of tools) {
    const card = known.find((tool) => tool.name === name)?.card;
    const lines = cardLines(card);
    assert.equal(lines.length, 2, `${name} has no use or no avoid`);
    for (const line of lines) assert.ok(description.includes(line), name);
  }
  assert.doesNotMatch(fieldsOf(tools), /"(effect|revision|agent)"/);
});

test("a project's Lead can link a question to its worker and say what each answer does", async () => {
  const fields = fieldsOf(await firstTools(lead));
  for (const field of ["effect", "revision", "agent"])
    assert.ok(fields.includes(`"${field}"`), field);
});
