// What a provider's model is sent again from one message to the next: nothing while nothing changed, and otherwise the
// part that did, never the fixed instructions. What is gone is taken back.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Project } from "@workstation/protocol";
import { afterAll, beforeAll, test } from "vitest";
import type { Message } from "../../models/engine/ai.ts";
import { fauxAssistantMessage } from "../../models/engine/ai-faux.ts";
import { stateLast } from "../../models/engine/state-sections.ts";
import { until } from "../../testing/helpers.ts";
import { keysFor, paidProvider } from "../../testing/paid-provider.ts";
import {
  type ScriptedCore,
  scriptedCore,
} from "../../testing/scripted-core.ts";

const own = paidProvider("own", 0);
/** What each request held. */
const sent: (readonly Message[])[] = [];
const base = mkdtempSync(join(tmpdir(), "ws-state-"));
const RealDate = Date;
let later = 0;
let s: ScriptedCore;
let lead: number;
let project: string;

beforeAll(async () => {
  // A clock that can be put forward, and goes on by itself.
  globalThis.Date = class extends RealDate {
    constructor(...args: []) {
      if (args.length === 0) super(RealDate.now() + later);
      else super(...args);
    }
    static override now = () => RealDate.now() + later;
  } as DateConstructor;
  own.next = ({ messages }) => {
    sent.push(messages);
    return fauxAssistantMessage("Paid answer");
  };
  const home = join(base, "data");
  mkdirSync(join(home, "core"), { recursive: true });
  writeFileSync(join(home, "core", "credentials.json"), keysFor(own));
  s = await scriptedCore({ home, extraProviders: [own] });
  await s.request("PUT", "/api/model", { provider: "own", modelId: "own-1" });
  ({ id: project } = (
    await s.request<Project>("POST", "/api/projects", {
      name: "Boats",
      folders: [],
    })
  ).body);
  await s.request("PATCH", `/api/projects/${project}`, {
    status: "In progress: the mast",
    instructions: "Always say heron.",
  });
  await s.request("POST", `/api/projects/${project}/coordinator`, {});
  lead =
    (await s.workspace()).projects.find(({ id }) => id === project)
      ?.coordinator ?? 0;
  assert.ok(lead > 0);
});
afterAll(async () => {
  globalThis.Date = RealDate;
  await s.close();
  rmSync(base, { recursive: true, force: true });
});

/** Writes to a conversation and gives the system messages the model had not been sent before. */
async function news(id: number): Promise<Record<string, string | null>[]> {
  const had = sent.at(-1)?.filter(({ role }) => role === "system").length ?? 0;
  const { length } = sent;
  await s.request("POST", `/api/conversations/${id}/messages`, {
    clientId: randomUUID(),
    text: "Go on",
  });
  await until(async () =>
    sent.length > length &&
    (await s.workspace()).conversations.find((item) => item.id === id)?.busy !==
      true
      ? true
      : undefined,
  );
  return (sent.at(-1) ?? [])
    .filter((message) => message.role === "system")
    .slice(had)
    .map((message) => message.sections ?? {});
}

const note = async (text: string) =>
  (
    await s.request<{ id: string }>("POST", "/api/notes", {
      scope: project,
      text,
    })
  ).body;

test("only what changed is sent again, and what is gone is taken back", async () => {
  const kept = await note("The hull is oak.");
  const [first, ...more] = await news(lead);
  assert.equal(more.length, 0);
  const names = Object.keys(first ?? {});
  // What changes stands after all that is fixed.
  assert.deepEqual(names.slice(names.indexOf("instructions")), [
    "instructions",
    "project_status",
    "notes",
  ]);
  assert.match(first?.instructions ?? "", /Always say heron\./);
  assert.doesNotMatch(first?.instructions ?? "", /the mast|The hull is oak/);

  for (const minutes of [1, 61, 24 * 60]) {
    later = minutes * 60_000;
    assert.deepEqual(await news(lead), [], `after ${minutes} minutes`);
  }

  const second = await note("The sail is red.");
  const added = await news(lead);
  assert.deepEqual(
    added.map((sections) => Object.keys(sections)),
    [["notes"]],
  );
  assert.match(added[0]?.notes ?? "", /oak[\s\S]*red/);

  await s.request("PATCH", `/api/notes/${kept.id}`, {
    text: "The hull is pine.",
  });
  const [changed] = await news(lead);
  assert.match(changed?.notes ?? "", /pine[\s\S]*red/);
  assert.doesNotMatch(changed?.notes ?? "", /oak/);

  for (const { id } of [kept, second])
    await s.request("DELETE", `/api/notes/${id}`);
  assert.deepEqual(await news(lead), [{ notes: null }]);

  await s.request("PATCH", `/api/projects/${project}`, {
    status: "Done: the mast",
  });
  const status = await news(lead);
  assert.deepEqual(Object.keys(status[0] ?? {}), ["project_status"]);
});

test("Athena's view of the projects keeps still while nothing happens", async () => {
  const { coordinator } = await s.workspace();
  sent.length = 0;
  const [first] = await news(coordinator);
  assert.match(first?.state ?? "", /^<state>\nState now[\s\S]*Boats \[/);
  assert.match(
    first?.state ?? "",
    /Status \(\w{3} \d{4}-\d\d-\d\d \d\d:\d\d\)/,
  );
  later += 5 * 60_000;
  assert.deepEqual(await news(coordinator), []);
});

test("what changes comes last for a provider that takes one prompt", () => {
  const system = (sections: Record<string, string>) =>
    ({ role: "system", content: "", sections, timestamp: 1 }) as Message;
  const [moved] =
    stateLast([system({ notes: "n", base: "b", state: "s" })]) ?? [];
  assert.ok(moved?.role === "system");
  assert.deepEqual(Object.keys(moved.sections ?? {}), [
    "base",
    "notes",
    "state",
  ]);
  assert.equal(stateLast([system({ notes: "n" })]), undefined);
});
