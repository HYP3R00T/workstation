import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Workspace } from "@workstation/protocol";
import { onTestFinished, test } from "vitest";
import { admin } from "../../agent/builtins/lent.ts";
import { silentLogger } from "../../base/logging/logger.ts";
import { type RunningCore, startCore } from "../../core.ts";
import { PI } from "../../models/programs/pi.ts";
import { client, signIn } from "../../testing/helpers.ts";
import { fromStored } from "../workspace/workspace.ts";
import { instructionLayers } from "./instruction-layers.ts";

const base = {
  coordinator: 1,
  projects: [],
  sections: [],
  conversations: [{ id: 1, title: "Athena", createdAt: 0 }],
  model: null,
  thinkingLevel: null,
};

test("every conversation is told what to call the owner, the coordinator's too", () => {
  const state = fromStored({ ...base, personalization: { nickname: "Raj" } });
  for (const conversation of [state.conversations[0], undefined])
    assert.equal(
      instructionLayers(state, conversation, PI).find(
        ({ level }) => level === "personal",
      )?.text,
      "Call the owner Raj.",
    );
});

test("what was once saved for every agent goes to the coordinator's role, once, and the name stays", async () => {
  const home = await mkdtemp(join(tmpdir(), "workstation-old-texts-"));
  const cores: RunningCore[] = [];
  onTestFinished(async () => {
    for (const core of cores) await core.close();
    await rm(home, { recursive: true, force: true });
  });
  const open = async () => {
    const core = await startCore({
      scripted: true,
      home: join(home, "data"),
      port: 0,
      log: silentLogger,
    });
    cores.push(core);
    const cookie = await signIn(core.url, core.home.token);
    const call = client(() => ({ url: core.url, cookie }));
    const { body } = await call<Workspace>("GET", "/api/workspace");
    const role = await readFile(
      join(body.profile.folder ?? "", "role.md"),
      "utf8",
    );
    return { core, call, body, role };
  };

  const first = await open();
  await first.call("PATCH", "/api/coordinator", {
    sections: [{ id: "x1", title: "Mine", text: "Stays first." }],
  });
  assert.ok(admin.ops);
  await admin.ops.host.store.update(
    async (state) =>
      ({
        ...state,
        instructions: "Answer in Hindi.\n\n## Money\nNever spend any.",
        personalization: {
          style: "candid",
          traits: { emoji: "less" },
          nickname: "Raj",
          occupation: "developer",
          about: "I work late.",
        },
      }) as typeof state,
  );
  await first.core.close();

  const second = await open();
  const expected =
    /## Mine\n\nStays first\.\n\n## How to talk\n\nBe direct\.[^\n]*\nNever use emoji\.\n\n## About the owner\n\nThey work as: developer\.\nI work late\.\n\n## Standing instructions\n\nAnswer in Hindi\.\n\n## Money\nNever spend any\.\n$/;
  assert.match(second.role, expected);
  assert.deepEqual(second.body.personalization, { nickname: "Raj" });
  assert.ok(!("instructions" in admin.ops.host.store.state));
  await second.core.close();
  assert.equal((await open()).role, second.role);
});
