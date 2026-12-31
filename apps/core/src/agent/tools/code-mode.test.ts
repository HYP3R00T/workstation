// Code mode is on for every agent, whatever it is.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { Project, Workspace } from "@workstation/protocol";
import { test } from "vitest";
import { allItems, until } from "../../testing/helpers.ts";
import { scriptedCore } from "../../testing/scripted-core.ts";

test("Athena, a Lead, a conversation, a worker and an agent of the owner's start with code mode", async () => {
  const s = await scriptedCore();
  try {
    const folder = join(s.core.data.root, "agents");
    await mkdir(folder, { recursive: true });
    await writeFile(
      join(folder, "critic.md"),
      "---\nname: critic\ndescription: Finds flaws.\n---\nFind flaws.\n",
    );
    const { coordinator } = (
      await s.request<Workspace>("GET", "/api/workspace")
    ).body;
    const lead = (
      await s.request<Project>("POST", "/api/projects", { name: "Site" })
    ).body.coordinator;
    const { id } = (
      await s.request<{ id: number }>("POST", "/api/conversations", {})
    ).body;
    const has = /^codemode:/m;
    for (const one of [coordinator, lead, id]) {
      await s.request("POST", `/api/conversations/${one}/messages`, {
        clientId: randomUUID(),
        text: "list your tools",
      });
      await until(
        async () =>
          (await allItems(s.core.url, s.cookie, 100, one)).some(
            (item) =>
              item.kind === "assistant" &&
              item.blocks.some(
                (block) => block.type === "text" && has.test(block.text.text),
              ),
          ),
        20_000,
        "code mode among the tools",
      );
    }
    for (const agent of [{}, { agent: "critic" }]) {
      const { text } = await s.tool(id, "agent", {
        ...agent,
        task: "list your tools",
      });
      assert.match(text, has);
    }
  } finally {
    await s.close();
  }
});
