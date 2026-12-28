// What still goes by the old name of a tool that is part of another one now.
import assert from "node:assert/strict";
import type { ConversationSetup } from "@workstation/protocol";
import { test } from "vitest";
import {
  currentSwitches,
  isCallOf,
  nowNamed,
  renamedNote,
  replacedBy,
} from "../../base/shared/renamed-tools.ts";
import { scriptedCore } from "../../testing/scripted-core.ts";
import { ruledOut } from "../agents/tools.ts";
import { adminQuestion } from "../builtins/admin/admin-mode.ts";
import { createToolCatalog } from "./catalog.ts";

const OLD = [
  ...["create", "rename", "update_project", "delete", "cleanup"],
  ...["get_settings", "set_setting", "remember", "forget", "open"],
  ...["update_coordinator", "questions", "usage", "merge", "release"],
]
  .map((name) => `admin_${name}`)
  .concat("hooks", "find_mcp_servers");

test("every old name leads to a tool there is, and is none itself", () => {
  const catalog = createToolCatalog();
  for (const name of OLD) {
    assert.equal(catalog.has(name), false, name);
    assert.notEqual(nowNamed(name), name);
    assert.equal(catalog.has(nowNamed(name)), true, name);
  }
});

test("a switch that was off keeps its tool off, and one that was on gives nothing more", () => {
  for (const name of OLD) {
    assert.deepEqual(currentSwitches({ [name]: false }), {
      [nowNamed(name)]: false,
    });
    assert.deepEqual(currentSwitches({ [name]: true }), {});
  }
  // Off counts, whatever stood beside it.
  assert.deepEqual(
    currentSwitches({
      admin_questions: false,
      admin_work: true,
      admin_rename: true,
      admin_delete: false,
      bash: true,
    }),
    { admin_work: false, admin_organize: false, bash: true },
  );
  assert.deepEqual(replacedBy({ admin_settings: true, bash: false }), {
    admin_get_settings: null,
    admin_set_setting: null,
  });
  assert.deepEqual([...ruledOut(["hooks"], () => undefined)], ["make"]);
});

test("a hook for an old tool acts on that tool's calls alone", () => {
  const organize = (args: object) => (name: string) =>
    isCallOf(name, "admin_organize", args);
  const gone = organize({ action: "delete", kind: "project", id: "a" });
  assert.equal(gone("admin_delete"), true);
  assert.equal(gone("admin_organize"), true);
  assert.equal(gone("admin_cleanup"), false);
  assert.equal(gone("admin_rename"), false);
  const old = organize({ action: "delete", ids: [1] });
  assert.equal(old("admin_cleanup"), true);
  assert.equal(old("admin_delete"), false);
  assert.equal(isCallOf("hooks", "make", { kind: "hook" }), true);
  assert.equal(isCallOf("hooks", "make", { kind: "skill" }), false);
});

test("instructions with old names say what those are called now", () => {
  assert.equal(renamedNote("Look with hooks and `admin_list`."), undefined);
  assert.match(
    renamedNote("Merge with `admin_merge` (now).") ?? "",
    /admin_merge is admin_dev \(merge/,
  );
});

test("each action needs the Admin mode it needed before", () => {
  const needs = (tool: string, args: object) =>
    /to (\w+)\?/.exec(adminQuestion(tool, args)?.title ?? "")?.[1];
  for (const [tool, args, mode] of [
    ["admin_organize", { action: "create" }, "Organize"],
    ["admin_organize", { action: "rename" }, "Organize"],
    ["admin_organize", { action: "update" }, "Organize"],
    ["admin_organize", { action: "delete" }, "Full"],
    ["admin_organize", { action: "delete", ids: [1] }, "Full"],
    ["admin_organize", { action: "list_old" }, "Inspect"],
    ["admin_organize", { action: "archive" }, "Organize"],
    ["admin_settings", { action: "list" }, "Inspect"],
    ["admin_settings", { action: "set" }, "Settings"],
    ["admin_self", { action: "remember" }, "Inspect"],
    ["admin_self", { action: "forget" }, "Inspect"],
    ["admin_self", { action: "open" }, "Inspect"],
    ["admin_self", { action: "update" }, "Settings"],
    ["admin_self", { action: "update", clear: true }, "Full"],
    ["admin_work", { action: "questions" }, "Inspect"],
    ["admin_work", { action: "answer" }, "Organize"],
    ["admin_dev", { action: "status" }, "Inspect"],
    ["admin_dev", { action: "scheduled" }, "Inspect"],
    ["admin_dev", { action: "cancel" }, "Organize"],
    ["admin_dev", { action: "start" }, "Organize"],
    ["trace", { action: "usage" }, "Inspect"],
  ] as const)
    assert.equal(needs(tool, args), mode, `${tool} ${JSON.stringify(args)}`);
  assert.equal(adminQuestion("trace", { action: "runs" }), undefined);
});

test("in a running Core: off stays off until the tool it is part of is switched, and only a coordinator reads what was spent", async () => {
  const s = await scriptedCore({ adminMode: "full" });
  try {
    const athena = (await s.workspace()).coordinator;
    const tool = async (id: number, name: string) =>
      (
        await s.request<ConversationSetup>(
          "GET",
          `/api/conversations/${id}/setup`,
        )
      ).body.groups
        .flatMap((group) => group.tools)
        .find((item) => item.name === name);
    // As a store from before holds it.
    const { host } = (await import("../builtins/admin/ops.ts")).admin.ops ?? {};
    assert.ok(host);
    const keep = (tools: Record<string, boolean>) =>
      host.store.update(async (state) => ({
        ...state,
        conversations: state.conversations.map((item) =>
          item.id === athena ? { ...item, tools } : item,
        ),
      }));
    await keep({ admin_delete: false, admin_usage: false, hooks: false });
    for (const name of ["admin_organize", "trace", "make"])
      assert.equal((await tool(athena, name))?.enabled, false, name);
    const put = await s.request("PUT", `/api/conversations/${athena}/tools`, {
      tools: { admin_organize: true },
    });
    assert.ok(put.status < 300);
    assert.equal((await tool(athena, "admin_organize"))?.enabled, true);
    assert.equal((await tool(athena, "trace"))?.enabled, false);
    await keep({});

    const spent = await s.tool(athena, "trace", { action: "usage" });
    assert.equal(spent.isError, false);
    assert.match(spent.text, /Total: /);
    const { id } = (
      await s.request<{ id: number }>("POST", "/api/conversations", {})
    ).body;
    const refused = await s.tool(id, "trace", { action: "usage" });
    assert.equal(refused.isError, true);
    assert.match(refused.text, /Only a coordinator/);

    // What no switch makes work here is not in the list.
    for (const name of ["message_worker", "generate_image", "speak"])
      assert.equal(await tool(athena, name), undefined, name);
    assert.equal(await tool(id, "admin_settings"), undefined);
  } finally {
    await s.close();
  }
});
