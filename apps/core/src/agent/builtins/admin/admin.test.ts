// Admin tools through Core: the global coordinator changes the running instance; a project coordinator only its own
// project, whatever it asks for; ordinary conversations are never offered the tools.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import {
  mkdir,
  mkdtemp,
  realpath,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type {
  ConversationInfo,
  Item,
  Project,
  Workspace,
} from "@workstation/protocol";
import { settingValue } from "@workstation/protocol/settings";
import { afterAll, beforeAll, describe, test } from "vitest";
import { silentLogger } from "../../../base/logging/logger.ts";
import { type RunningCore, startCore } from "../../../core.ts";
import {
  allItems,
  client,
  EventStream,
  signIn,
  until,
} from "../../../testing/helpers.ts";

import { admin as adminSlot } from "../lent.ts";

describe("admin tools", () => {
  let base: string;
  let core: RunningCore;
  let cookie: string;
  let alpha: Project;
  let beta: Project;
  let alphaCoordinator: ConversationInfo;
  let alphaChat: ConversationInfo;
  let betaChat: ConversationInfo;
  let calls = 0;
  let initialAdminMode: unknown;

  const request = client(() => ({ url: core.url, cookie }));
  const workspace = async () =>
    (await request<Workspace>("GET", "/api/workspace")).body;
  const section = async (project: Project) =>
    (await workspace()).sections.find((item) => item.projectId === project.id)
      ?.id;
  const make = async (project: Project, title: string) =>
    (
      await request<ConversationInfo>("POST", "/api/conversations", {
        sectionId: await section(project),
        title,
      })
    ).body;
  /** Sends "admin <tool> <json>" and returns that call's result text. */
  const admin = async (
    conversation: number,
    tool: string,
    args: Record<string, unknown>,
  ): Promise<{ text: string; isError: boolean }> => {
    calls++;
    const before = calls;
    await request("POST", `/api/conversations/${conversation}/messages`, {
      clientId: randomUUID(),
      text: `admin ${tool} ${JSON.stringify(args)}`,
    });
    const result = await until(
      async () => {
        const found = (
          await allItems(core.url, cookie, 100, conversation)
        ).filter(
          (item): item is Extract<Item, { kind: "toolResult" }> =>
            item.kind === "toolResult" && item.name === tool,
        );
        return found.length >=
          (callsFor.get(`${conversation}:${tool}`) ?? 0) + 1
          ? found.at(-1)
          : undefined;
      },
      30_000,
      `${tool} result`,
    ).catch(async (error: Error) => {
      // It has happened once in many runs, only with every test at once: say what the conversation held.
      const items = await allItems(core.url, cookie, 100, conversation);
      throw new Error(
        `${error.message}; its last items: ${JSON.stringify(items.slice(-6)).slice(0, 3000)}`,
      );
    });
    callsFor.set(
      `${conversation}:${tool}`,
      (callsFor.get(`${conversation}:${tool}`) ?? 0) + 1,
    );
    void before;
    return {
      text: JSON.stringify(result.output),
      isError: result.isError === true,
    };
  };
  const callsFor = new Map<string, number>();

  beforeAll(async () => {
    base = await mkdtemp(join(tmpdir(), "ws-admin-"));
    for (const name of ["alpha", "beta", "gamma"])
      await mkdir(join(base, name));
    core = await startCore({
      scripted: true,
      home: join(base, "data"),
      port: 0,
      stubTokensPerSecond: 0,
      stubToolLineDelayMs: 0,
      log: silentLogger,
    });
    cookie = await signIn(core.url, core.home.token);
    // A fresh install starts in Organize; most tests below exercise every tier, so they run in Full.
    const fresh = await request<{
      revision: string;
      values?: Record<string, unknown>;
    }>("GET", "/api/preferences");
    initialAdminMode = fresh.body.values?.["coordinator.adminMode"];
    const full = await request("PATCH", "/api/preferences", {
      revision: fresh.body.revision,
      set: { "coordinator.adminMode": "full" },
    });
    assert.equal(full.status, 200);
    alpha = (
      await request<Project>("POST", "/api/projects", {
        name: "Alpha",
        folders: [join(base, "alpha")],
      })
    ).body;
    beta = (
      await request<Project>("POST", "/api/projects", {
        name: "Beta",
        folders: [join(base, "beta")],
      })
    ).body;
    alphaChat = await make(alpha, "Alpha chat");
    betaChat = await make(beta, "Beta chat");
    alphaCoordinator = (
      await request<ConversationInfo>(
        "POST",
        `/api/projects/${alpha.id}/coordinator`,
        {},
      )
    ).body;
  });
  afterAll(async () => {
    await core.close();
    await rm(base, { recursive: true, force: true });
  });

  test("a fresh install starts the global coordinator in Organize", () => {
    assert.equal(
      settingValue(
        initialAdminMode === undefined
          ? {}
          : { "coordinator.adminMode": initialAdminMode },
        "coordinator.adminMode",
      ),
      "organize",
    );
  });

  test("the global coordinator renames, creates and deletes across projects", async () => {
    const global = (await workspace()).coordinator;
    const renamed = await admin(global, "admin_organize", {
      action: "rename",
      kind: "conversation",
      id: String(betaChat.id),
      name: "Beta renamed",
    });
    assert.equal(renamed.isError, false);
    assert.equal(
      (await workspace()).conversations.find((c) => c.id === betaChat.id)
        ?.title,
      "Beta renamed",
    );
    const created = await admin(global, "admin_organize", {
      action: "create",
      kind: "project",
      name: "Gamma",
      folder: join(base, "gamma"),
    });
    assert.equal(created.isError, false);
    assert.ok((await workspace()).projects.some((p) => p.name === "Gamma"));
    const gone = await admin(global, "admin_organize", {
      action: "delete",
      kind: "conversation",
      id: String(betaChat.id),
    });
    assert.match(gone.text, /Deleted conversation/);
    assert.ok(
      !(await workspace()).conversations.some((c) => c.id === betaChat.id),
    );
  });

  test("a project coordinator manages its own project", async () => {
    const listed = await admin(alphaCoordinator.id, "admin_list", {
      kind: "conversations",
    });
    assert.match(listed.text, /Alpha chat/);
    assert.doesNotMatch(listed.text, /Beta/);
    const renamed = await admin(alphaCoordinator.id, "admin_organize", {
      action: "rename",
      kind: "conversation",
      id: String(alphaChat.id),
      name: "Alpha tidy",
    });
    assert.equal(renamed.isError, false);
    const projects = await admin(alphaCoordinator.id, "admin_list", {
      kind: "projects",
    });
    assert.match(projects.text, /Alpha/);
    assert.doesNotMatch(projects.text, /Beta|Gamma/);
  });

  test("project coordinators keep their own notes, the owner edits and drops them, and Athena keeps her own", async () => {
    const global = (await workspace()).coordinator;
    const kept = await admin(alphaCoordinator.id, "admin_self", {
      action: "remember",
      text: "The owner wants tests before a merge.",
    });
    assert.equal(kept.isError, false);
    const mine = (await workspace()).notes?.find(
      (note) => note.text === "The owner wants tests before a merge.",
    );
    assert.equal(mine?.scope, alpha.id);
    // Athena keeps her own notes, apart from any project's.
    const athena = await admin(global, "admin_self", {
      action: "remember",
      text: "Mornings are for review.",
    });
    assert.equal(athena.isError, false);
    assert.equal(
      (await workspace()).notes?.find(
        (note) => note.text === "Mornings are for review.",
      )?.scope,
      "global",
    );
    // Another project's coordinator cannot drop Alpha's note.
    const betaCoordinator = (
      await request<ConversationInfo>(
        "POST",
        `/api/projects/${beta.id}/coordinator`,
        {},
      )
    ).body;
    const refused = await admin(betaCoordinator.id, "admin_self", {
      action: "forget",
      id: mine?.id ?? "",
    });
    assert.equal(refused.isError, true);
    const edited = await request<{ text: string }>(
      "PATCH",
      `/api/notes/${mine?.id}`,
      { text: "The owner wants tests before every merge." },
    );
    assert.equal(edited.body.text, "The owner wants tests before every merge.");
    assert.equal(
      (await request("DELETE", `/api/notes/${mine?.id}`)).status,
      200,
    );
    assert.deepEqual(
      ((await workspace()).notes ?? []).filter(
        (note) => note.scope !== "global",
      ),
      [],
    );
  });

  test("Athena opens her own files in the owner's editor, and nothing else", async () => {
    const { coordinator, profile } = await workspace();
    const folder = profile.folder ?? "";
    await admin(coordinator, "admin_self", {
      action: "remember",
      text: "Likes tea.",
    });
    const opened: string[] = [];
    assert.ok(adminSlot.ops);
    adminSlot.ops.openFile = async (path) => {
      opened.push(path);
      return "Editor";
    };
    await writeFile(join(folder, "topics", "tea.md"), "Green\n");
    await writeFile(join(folder, "run.sh"), "true\n");
    await writeFile(join(base, "outside.md"), "x\n");
    await symlink(join(base, "outside.md"), join(folder, "topics", "link.md"));
    for (const file of [
      "notes",
      "persona.md",
      "topics/tea",
      join(folder, "notes.md"),
    ]) {
      const done = await admin(coordinator, "admin_self", {
        action: "open",
        file,
      });
      assert.equal(done.isError, false, done.text);
      assert.match(done.text, /in Editor/);
    }
    const real = await realpath(folder);
    assert.deepEqual(
      opened,
      ["notes.md", "persona.md", "topics/tea.md", "notes.md"].map((name) =>
        join(real, name),
      ),
    );
    for (const file of [
      "topics/none",
      "topics/link",
      "../settings/preferences.json",
      join(folder, "run.sh"),
      join(folder, "../../outside.md"),
      join(base, "outside.md"),
    ])
      assert.equal(
        (await admin(coordinator, "admin_self", { action: "open", file }))
          .isError,
        true,
        file,
      );
    const lead = await admin(alphaCoordinator.id, "admin_self", {
      action: "open",
      file: join(folder, "notes.md"),
    });
    assert.equal(lead.isError, true);
    assert.equal(opened.length, 4);
  });

  test("a project coordinator cannot reach outside its project", async () => {
    const other = await make(beta, "Beta safe");
    const otherSection = await section(beta);
    const tries: [string, Record<string, string>][] = [
      [
        "admin_organize",
        {
          action: "rename",
          kind: "conversation",
          id: String(other.id),
          name: "x",
        },
      ],
      [
        "admin_organize",
        { action: "delete", kind: "conversation", id: String(other.id) },
      ],
      [
        "admin_organize",
        {
          action: "rename",
          kind: "section",
          id: otherSection ?? "",
          name: "x",
        },
      ],
      [
        "admin_organize",
        { action: "delete", kind: "section", id: otherSection ?? "" },
      ],
      [
        "admin_organize",
        { action: "rename", kind: "project", id: beta.id, name: "x" },
      ],
      ["admin_organize", { action: "delete", kind: "project", id: beta.id }],
      ["admin_organize", { action: "delete", kind: "project", id: alpha.id }],
      [
        "admin_organize",
        { action: "create", kind: "project", name: "New", folder: base },
      ],
      [
        "admin_organize",
        { action: "create", kind: "section", name: "x", project: beta.id },
      ],
      [
        "admin_organize",
        { action: "update", project: beta.id, instructions: "x" },
      ],
      ["admin_organize", { action: "update", addFolder: base }],
    ];
    for (const [tool, args] of tries) {
      const result = await admin(alphaCoordinator.id, tool, args);
      assert.equal(result.isError, true, `${tool} ${JSON.stringify(args)}`);
    }
    const after_ = await workspace();
    const betaNow = after_.projects.find((p) => p.id === beta.id);
    assert.equal(betaNow?.name, "Beta");
    assert.ok(after_.conversations.some((c) => c.id === other.id));
    assert.equal(
      after_.conversations.find((c) => c.id === other.id)?.title,
      "Beta safe",
    );
    assert.ok(after_.projects.some((p) => p.id === alpha.id));
    assert.ok(!after_.projects.some((p) => p.name === "New"));
    assert.equal(
      after_.sections.filter((s) => s.projectId === beta.id).length,
      1,
    );
  });

  test("a coordinator cannot delete or rename a coordinator, including itself", async () => {
    const own = await admin(alphaCoordinator.id, "admin_organize", {
      action: "delete",
      kind: "conversation",
      id: String(alphaCoordinator.id),
    });
    assert.equal(own.isError, true);
    const global = (await workspace()).coordinator;
    const up = await admin(alphaCoordinator.id, "admin_organize", {
      action: "delete",
      kind: "conversation",
      id: String(global),
    });
    assert.equal(up.isError, true);
  });

  /** What a conversation says it is offered, after "list your tools". */
  const toolsOf = async (id: number): Promise<string> => {
    const count = (await allItems(core.url, cookie, 100, id)).filter(
      (item) => item.kind === "assistant",
    ).length;
    await request("POST", `/api/conversations/${id}/messages`, {
      clientId: randomUUID(),
      text: "list your tools",
    });
    return until(
      async () => {
        const found = (await allItems(core.url, cookie, 100, id)).filter(
          (item) => item.kind === "assistant",
        );
        return found.length > count &&
          JSON.stringify(found.at(-1)).includes("ask_human")
          ? JSON.stringify(found.at(-1))
          : undefined;
      },
      30_000,
      "the tool list",
    );
  };

  test("an ordinary conversation is not offered the tools, whatever the machine or project switch says", async () => {
    await request("PUT", "/api/tools", { tools: { admin_organize: true } });
    await request("PUT", `/api/projects/${alpha.id}/tools`, {
      tools: { admin_list: true },
    });
    assert.doesNotMatch(await toolsOf(alphaChat.id), /admin_/);
  });

  test("switched on for one conversation in a project, it acts on that project only", async () => {
    await request("PUT", `/api/conversations/${alphaChat.id}/tools`, {
      tools: {
        admin_list: true,
        admin_organize: true,
      },
    });
    const other = await make(beta, "Beta other");
    const otherSection = await section(beta);
    const listed = await admin(alphaChat.id, "admin_list", {
      kind: "conversations",
    });
    assert.doesNotMatch(listed.text, /Beta/);
    const tries: [string, Record<string, string>][] = [
      [
        "admin_organize",
        {
          action: "rename",
          kind: "conversation",
          id: String(other.id),
          name: "x",
        },
      ],
      [
        "admin_organize",
        { action: "delete", kind: "conversation", id: String(other.id) },
      ],
      [
        "admin_organize",
        { action: "delete", kind: "section", id: otherSection ?? "" },
      ],
      [
        "admin_organize",
        { action: "rename", kind: "project", id: beta.id, name: "x" },
      ],
      ["admin_organize", { action: "delete", kind: "project", id: beta.id }],
      ["admin_organize", { action: "delete", kind: "project", id: alpha.id }],
      [
        "admin_organize",
        { action: "delete", kind: "conversation", id: String(alphaChat.id) },
      ],
      [
        "admin_organize",
        {
          action: "delete",
          kind: "conversation",
          id: String(alphaCoordinator.id),
        },
      ],
      [
        "admin_organize",
        { action: "create", kind: "project", name: "New", folder: base },
      ],
      [
        "admin_organize",
        { action: "update", project: beta.id, instructions: "x" },
      ],
      ["admin_organize", { action: "update", addFolder: base }],
    ];
    for (const [tool, args] of tries) {
      const result = await admin(alphaChat.id, tool, args);
      assert.equal(result.isError, true, `${tool} ${JSON.stringify(args)}`);
    }
    const now = await workspace();
    assert.ok(now.conversations.some((c) => c.id === other.id));
    assert.equal(now.projects.find((p) => p.id === beta.id)?.name, "Beta");
    assert.ok(now.projects.some((p) => p.id === alpha.id));
    const own = await admin(alphaChat.id, "admin_organize", {
      action: "rename",
      kind: "conversation",
      id: String(other.id),
      name: "x",
    });
    assert.equal(own.isError, true);
    const sibling = await make(alpha, "Alpha sibling");
    const renamed = await admin(alphaChat.id, "admin_organize", {
      action: "rename",
      kind: "conversation",
      id: String(sibling.id),
      name: "Alpha sibling renamed",
    });
    assert.equal(renamed.isError, false);
  });

  test("the global coordinator makes project folders only inside its workspace folders", async () => {
    const global = (await workspace()).coordinator;
    const root = join(base, "workspace");
    await mkdir(root, { recursive: true });
    const outside = await admin(global, "admin_organize", {
      action: "create",
      kind: "project",
      name: "Outside",
      folder: join(base, "elsewhere", "x"),
      makeFolder: true,
    });
    assert.match(outside.text, /outside the workspace folders/);
    const added = await request("PUT", "/api/workspace-folders", { add: root });
    assert.equal(added.status, 200);
    const made = await admin(global, "admin_organize", {
      action: "create",
      kind: "project",
      name: "Inside",
      folder: join(root, "inside"),
      makeFolder: true,
    });
    assert.equal(made.isError, false);
    assert.ok((await workspace()).projects.some((p) => p.name === "Inside"));
    const climbed = await admin(global, "admin_organize", {
      action: "create",
      kind: "project",
      name: "Escape",
      folder: join(root, "..", "escape"),
      makeFolder: true,
    });
    assert.match(climbed.text, /outside the workspace folders/);
    await request("PUT", "/api/workspace-folders", { remove: root });
  });

  test("outside a project it cannot be used, and the setup says so", async () => {
    const loose = (
      await request<ConversationInfo>("POST", "/api/conversations", {
        title: "Loose",
      })
    ).body;
    await request("PUT", `/api/conversations/${loose.id}/tools`, {
      tools: { admin_list: true, admin_organize: true },
    });
    assert.doesNotMatch(await toolsOf(loose.id), /admin_/);
    const setup = (
      await request<{
        groups: { id: string; tools: { unavailable?: string }[] }[];
      }>("GET", `/api/conversations/${loose.id}/setup`)
    ).body;
    assert.equal(
      setup.groups.find((g) => g.id === "admin")?.tools[0]?.unavailable,
      "Needs a project",
    );
  });

  test("a coordinator's admin tools follow its own switches", async () => {
    await request("PUT", `/api/projects/${alpha.id}/tools`, {
      tools: { admin_self: false },
    });
    assert.doesNotMatch(await toolsOf(alphaCoordinator.id), /admin_self/);
    assert.match(await toolsOf(alphaCoordinator.id), /admin_organize/);
    const global = (await workspace()).coordinator;
    await request("PUT", `/api/conversations/${global}/tools`, {
      tools: { admin_review: false },
    });
    const text = await toolsOf(global);
    assert.doesNotMatch(text, /admin_review/);
    assert.match(text, /admin_organize/);
  });

  test("a coordinator can change a project's icon and color and create with them", async () => {
    const global = (await workspace()).coordinator;
    const updated = await admin(global, "admin_organize", {
      action: "update",
      project: alpha.id,
      icon: "terminal",
      color: "blue",
    });
    assert.equal(updated.isError, false);
    assert.match(updated.text, /icon set to terminal/);
    assert.match(updated.text, /color set to blue/);

    const listed = await admin(global, "admin_list", { kind: "projects" });
    assert.match(listed.text, /icon: terminal \(blue\)/);

    const bad = await admin(global, "admin_organize", {
      action: "update",
      project: alpha.id,
      icon: "not-a-real-icon",
    });
    assert.equal(bad.isError, true);
    assert.match(bad.text, /Invalid icon/);

    const emoji = await admin(alphaCoordinator.id, "admin_organize", {
      action: "update",
      icon: "emoji:🚀",
      color: "teal",
    });
    assert.equal(emoji.isError, false);
    const after = (await workspace()).projects.find((p) => p.id === alpha.id);
    assert.equal(after?.icon, "emoji:🚀");
    assert.equal(after?.color, "teal");
  });

  test("global coordinator inspects/changes machine settings and respects adminMode blast-radius tiers", async () => {
    const global = (await workspace()).coordinator;

    // Project coordinator cannot read or change machine settings.
    const projGet = await admin(alphaCoordinator.id, "admin_settings", {
      action: "list",
    });
    assert.equal(projGet.isError, true);
    const projSet = await admin(alphaCoordinator.id, "admin_settings", {
      action: "set",
      key: "logging.level",
      value: "debug",
    });
    assert.equal(projSet.isError, true);

    // Global coordinator can inspect and update machine settings, lower adminMode, but never raise it.
    const listed = await admin(global, "admin_settings", {
      action: "list",
      tab: "system",
    });
    assert.equal(listed.isError, false);
    assert.match(listed.text, /logging\.level/);

    const downgraded = await admin(global, "admin_settings", {
      action: "set",
      key: "coordinator.adminMode",
      value: "read",
    });
    assert.equal(downgraded.isError, false);
    assert.match(downgraded.text, /read/);

    const prefs = await request<{ revision: string }>(
      "GET",
      "/api/preferences",
    );
    const setMode = async (mode: string) => {
      const current = await request<{ revision: string }>(
        "GET",
        "/api/preferences",
      );
      const res = await request("PATCH", "/api/preferences", {
        revision: current.body.revision,
        set: { "coordinator.adminMode": mode },
      });
      assert.equal(res.status, 200);
    };
    void prefs;

    const mode = async () =>
      (
        await request<{ values?: Record<string, unknown> }>(
          "GET",
          "/api/preferences",
        )
      ).body.values?.["coordinator.adminMode"];
    /** Calls an admin tool that is above the current mode: it parks on a question, and the owner says yes or no. */
    const asked = async (
      conversation: number,
      tool: string,
      args: Record<string, string | boolean>,
      yes: boolean,
    ) => {
      const result = admin(conversation, tool, args);
      const callId = await until(
        async () => {
          const info = (await workspace()).conversations.find(
            (item) => item.id === conversation,
          );
          if (info?.waiting !== true) return undefined;
          return (await allItems(core.url, cookie, 100, conversation))
            .flatMap((item) => (item.kind === "assistant" ? item.blocks : []))
            .filter((block) => block.type === "toolCall" && block.name === tool)
            .map((block) => (block.type === "toolCall" ? block.callId : ""))
            .at(-1);
        },
        30_000,
        `${tool} question`,
      );
      const answered = await request(
        "POST",
        `/api/conversations/${conversation}/answer`,
        { callId, answer: { outcome: "answered", value: yes } },
      );
      assert.equal(answered.status, 200);
      return result;
    };

    // Above the current mode, a call parks on a question: a no refuses it and leaves the mode as it was.
    await setMode("off");
    const offList = await asked(
      global,
      "admin_list",
      { kind: "projects" },
      false,
    );
    assert.equal(offList.isError, true);
    assert.match(offList.text, /did not switch Admin mode/);
    assert.equal(await mode(), "off");

    // "read" allows list/get_settings without asking.
    await setMode("read");
    assert.equal(
      (await admin(global, "admin_list", { kind: "projects" })).isError,
      false,
    );
    // A yes switches the mode to what the call needs, and the same call goes on.
    const readUpdate = await asked(
      global,
      "admin_organize",
      { action: "update", project: alpha.id, color: "green" },
      true,
    );
    assert.equal(readUpdate.isError, false, readUpdate.text);
    assert.equal(await mode(), "organize");

    // "organize" allows project updates; a setting asks first.
    assert.equal(
      (
        await admin(global, "admin_organize", {
          action: "update",
          project: alpha.id,
          color: "green",
        })
      ).isError,
      false,
    );
    const orgSetting = await asked(
      global,
      "admin_settings",
      { action: "set", key: "logging.level", value: "warn" },
      false,
    );
    assert.equal(orgSetting.isError, true);
    assert.equal(await mode(), "organize");
    // What an action needs can depend on the action: deleting old conversations asks for "full".
    const cleanup = await asked(
      global,
      "admin_organize",
      { action: "delete", ids: "1", olderThanDays: "3650" },
      false,
    );
    assert.equal(cleanup.isError, true);
    assert.match(cleanup.text, /did not switch Admin mode/);

    // "settings" allows setting changes and lowering adminMode; the agent can never raise it by a setting.
    await setMode("settings");
    const raiseMode = await admin(global, "admin_settings", {
      action: "set",
      key: "coordinator.adminMode",
      value: "full",
    });
    assert.equal(raiseMode.isError, true);
    assert.match(raiseMode.text, /Cannot raise Admin mode above .*settings/);
    const setLevel = await admin(global, "admin_settings", {
      action: "set",
      key: "logging.level",
      value: "warn",
    });
    assert.equal(setLevel.isError, false);
    assert.match(setLevel.text, /warn/);
    const setDelete = await asked(
      global,
      "admin_organize",
      { action: "delete", kind: "conversation", id: String(alphaChat.id) },
      false,
    );
    assert.equal(setDelete.isError, true);
    assert.ok(
      (await workspace()).conversations.some((c) => c.id === alphaChat.id),
    );

    // Restore "full" mode.
    await setMode("full");
  });

  test("admin_delegate routes project work, project coordinators, and standalone work", async () => {
    const global = (await workspace()).coordinator;
    const beforeIds = new Set(
      (await workspace()).conversations.map((item) => item.id),
    );

    // Project coordinator cannot delegate globally.
    const fromProjectCoord = await admin(
      alphaCoordinator.id,
      "admin_delegate",
      {
        prompt: "hello",
      },
    );
    assert.equal(fromProjectCoord.isError, true);

    const note = await admin(alphaCoordinator.id, "admin_organize", {
      action: "update",
      status: "Blocked on the build logs",
    });
    assert.equal(note.isError, false);
    const status = await admin(global, "admin_list", {
      kind: "projects",
      project: alpha.id,
    });
    assert.equal(status.isError, false);
    assert.match(status.text, /Blocked on the build logs/);
    assert.ok(status.text.includes(`[conversation:${alphaCoordinator.id}]`));
    assert.ok(
      (await workspace()).conversations.every((item) => beforeIds.has(item.id)),
    );

    const toProject = await admin(global, "admin_delegate", {
      project: alpha.id,
      title: "Fix build",
      prompt: "Investigate the failing build",
    });
    assert.equal(toProject.isError, false);
    assert.ok(toProject.text.includes(`[conversation:${alphaCoordinator.id}]`));

    assert.ok(
      (await workspace()).conversations.every((item) => beforeIds.has(item.id)),
    );

    // A follow-up naming a project conversation reaches its coordinator with the reference.
    const viaConversation = await admin(global, "admin_delegate", {
      conversationId: String(alphaChat.id),
      prompt: "Follow up on this",
    });
    assert.equal(viaConversation.isError, false);
    assert.ok(
      viaConversation.text.includes(`[conversation:${alphaCoordinator.id}]`),
    );
    const received = await until(async () =>
      (await allItems(core.url, cookie, 100, alphaCoordinator.id)).find(
        (item) =>
          item.kind === "user" &&
          item.text.text.startsWith("Follow up on this"),
      ),
    );
    assert.ok(received.kind === "user");
    assert.ok(received.text.text.includes(`[conversation:${alphaChat.id}]`));
    assert.equal(received.from?.source.conversationId, global);
    assert.equal(received.from?.trust, "peer");
    assert.equal(received.from?.wake, "delegation");
    assert.ok(
      !(await allItems(core.url, cookie, 100, alphaChat.id)).some(
        (item) =>
          item.kind === "user" &&
          item.text.text.startsWith("Follow up on this"),
      ),
    );

    const conflict = await admin(global, "admin_delegate", {
      project: beta.id,
      conversationId: String(alphaChat.id),
      prompt: "This request has conflicting destinations",
    });
    assert.equal(conflict.isError, true);
    assert.match(conflict.text, /outside that project/);

    // First handoff opens the coordinator of a project that has none yet.
    const fresh = (
      await request<Project>("POST", "/api/projects", {
        name: "New project",
        folders: [],
      })
    ).body;
    assert.equal(fresh.coordinator, undefined);
    const first = await admin(global, "admin_delegate", {
      project: fresh.id,
      prompt: "Take the first request",
    });
    assert.equal(first.isError, false);
    const opened = await workspace();
    const coordinatorId = opened.projects.find(
      (p) => p.id === fresh.id,
    )?.coordinator;
    assert.ok(coordinatorId !== undefined);
    assert.ok(first.text.includes(`[conversation:${coordinatorId}]`));
    const freshSection = await section(fresh);
    assert.deepEqual(
      opened.conversations
        .filter((item) => item.sectionId === freshSection)
        .map((item) => item.id),
      [coordinatorId],
    );

    // The project coordinator can delegate the handoff to one of its own workers.
    const work = await admin(global, "admin_delegate", {
      project: fresh.id,
      prompt: "delegate a short note on the build",
    });
    assert.equal(work.isError, false);
    assert.ok(work.text.includes(`[conversation:${coordinatorId}]`));
    const worker = await until(async () =>
      (await workspace()).conversations.find(
        (item) => item.workerOf === coordinatorId,
      ),
    );
    assert.equal(worker.sectionId, freshSection);

    // Global coordinator delegates standalone work (no project).
    const standalone = await admin(global, "admin_delegate", {
      title: "Quick research",
      prompt: "Compare options",
    });
    assert.equal(standalone.isError, false);
    const standaloneId = Number(
      standalone.text.match(/\[conversation:(\d+)\]/)?.[1],
    );
    const standaloneConv = (await workspace()).conversations.find(
      (c) => c.id === standaloneId,
    );
    assert.equal(standaloneConv?.sectionId, undefined);
  });

  test("project handoffs and follow-ups persist their actual text and peer provenance", async () => {
    const global = (await workspace()).coordinator;
    const firstText = "Initial handoff: verify the fixture";
    const result = await admin(global, "admin_delegate", {
      project: alpha.id,
      prompt: firstText,
    });
    assert.equal(result.isError, false);
    const first = await until(async () =>
      (await allItems(core.url, cookie, 100, alphaCoordinator.id)).find(
        (item) => item.kind === "user" && item.text.text === firstText,
      ),
    );
    assert.ok(first.kind === "user" && first.from?.handoff);
    assert.equal(first.from.trust, "peer");
    assert.equal(first.from.source.kind, "agent");
    assert.equal(first.from.source.conversationId, global);
    assert.equal(first.from.wake, "delegation");
    const followText = "Follow-up: include the second fixture";
    const followResult = await admin(global, "admin_delegate", {
      project: alpha.id,
      prompt: followText,
      followUp: first.from.handoff,
    });
    assert.equal(followResult.isError, false);
    const follow = await until(async () =>
      (await allItems(core.url, cookie, 100, alphaCoordinator.id)).find(
        (item) => item.kind === "user" && item.text.text === followText,
      ),
    );
    assert.ok(follow.kind === "user");
    assert.equal(follow.from?.relatesTo, first.from.handoff);
    assert.equal(follow.from?.trust, "peer");
    assert.equal(follow.from?.source.conversationId, global);
    const stored = await allItems(core.url, cookie, 100, alphaCoordinator.id);
    assert.equal(
      stored.filter(
        (item) => item.kind === "user" && item.text.text === firstText,
      ).length,
      1,
    );
    assert.equal(
      stored.filter(
        (item) => item.kind === "user" && item.text.text === followText,
      ).length,
      1,
    );
  });

  test("project coordinators post one update per Athena handoff outcome, and each wakes Athena", async () => {
    const global = (await workspace()).coordinator;
    const task = "short note about verifying the queue";
    const delegated = await admin(global, "admin_delegate", {
      project: alpha.id,
      prompt: task,
    });
    assert.equal(delegated.isError, false);
    const input = await until(async () =>
      (await allItems(core.url, cookie, 100, alphaCoordinator.id)).find(
        (item) => item.kind === "user" && item.text.text.startsWith(task),
      ),
    );
    assert.ok(input.kind === "user" && input.clientId);
    // The handoff ID travels in Core's provenance, with a read-only quote of the owner's words beside it.
    assert.equal(input.text.text, task);
    assert.equal(input.from?.handoff, input.clientId);
    assert.equal(input.from?.trust, "peer");
    assert.match(input.from?.reference?.text ?? "", /^admin admin_delegate /);
    assert.equal(input.from?.reference?.conversationId, global);
    // The coordinator answers the handoff without reporting, so Core tells Athena first (work-ended.test.ts).
    await until(async () => {
      const items = await allItems(core.url, cookie, 100, global);
      const quiet = items.find(
        (item) =>
          item.kind === "note" &&
          item.projectUpdate?.handoff === input.clientId &&
          item.text.startsWith("went idle without reporting"),
      );
      return items.some(
        (item) =>
          item.kind === "assistant" && item.id > (quiet?.id ?? Infinity),
      )
        ? true
        : undefined;
    });
    await until(async () => {
      const current = (await workspace()).conversations.find(
        (item) => item.id === global,
      );
      return current?.busy === false;
    });
    const before =
      (await allItems(core.url, cookie, 100, global)).at(-1)?.id ?? 0;
    const stream = await EventStream.open(core.url, cookie, global);
    try {
      const blocked = {
        task: "Verify the queue",
        summary: "Waiting for the test fixture.",
        outcome: "blocked",
        handoff: input.clientId,
      };
      const sendReport = (
        report: typeof blocked,
        sender = alphaCoordinator.id,
      ) => admin(sender, "admin_organize", { action: "update", report });
      assert.equal((await sendReport(blocked, alphaChat.id)).isError, true);
      assert.equal(
        (await sendReport({ ...blocked, handoff: randomUUID() })).isError,
        true,
      );
      assert.equal((await sendReport(blocked)).isError, false);
      assert.equal((await sendReport(blocked)).isError, false);
      const done = {
        ...blocked,
        outcome: "done",
        summary: "The queue check passed.",
      };
      assert.equal((await sendReport(done)).isError, false);
      assert.equal((await sendReport(done)).isError, false);
      assert.equal((await sendReport(blocked)).isError, true);
      // Each update starts a turn of Athena's, so she follows the work on instead of waiting for the owner to ask.
      const updates = await until(
        async () => {
          const all = (await allItems(core.url, cookie, 100, global)).filter(
            (item) => item.id > before,
          );
          return all.filter((item) => item.kind === "assistant").length >= 2
            ? all
            : undefined;
        },
        30_000,
        "Athena's answers to both updates",
      );
      assert.deepEqual(
        updates.map((item) =>
          item.kind === "note" ? item.projectUpdate?.outcome : item.kind,
        ),
        ["blocked", "assistant", "done", "assistant"],
      );
      // The owner's quote rides with the update for Athena's next step, never into the transcript item.
      const note = updates.find((item) => item.kind === "note");
      assert.ok(note?.kind === "note");
      assert.equal(
        (note.projectUpdate as Record<string, unknown> | undefined)?.reference,
        undefined,
      );
      // Her later turns still see every update.
      await request("POST", `/api/conversations/${global}/messages`, {
        clientId: randomUUID(),
        text: "which project updates do you see",
      });
      const seen = await until(
        async () =>
          (await allItems(core.url, cookie, 100, global)).find(
            (item) =>
              item.kind === "assistant" &&
              item.blocks.some(
                (block) =>
                  block.type === "text" && block.text.text.startsWith("I see"),
              ),
          ),
        30_000,
        "Athena's answer",
      );
      assert.ok(seen.kind === "assistant");
      const said = seen.blocks
        .map((block) => (block.type === "text" ? block.text.text : ""))
        .join("");
      assert.match(
        said,
        /Project update from Alpha, blocked: Verify the queue/,
      );
      assert.match(
        said,
        /Project update from Alpha, done: Verify the queue\. The queue check passed\./,
      );
      // A stale blocked report is rejected before it can change a reopened ledger row.
      const row = (await workspace()).work?.find((item) =>
        item.handoffs?.includes(input.clientId as string),
      );
      assert.ok(row);
      assert.equal(
        (await request("PATCH", `/api/work/${row.id}`, { state: "running" }))
          .status,
        200,
      );
      assert.equal((await sendReport(blocked)).isError, true);
      assert.equal(
        (await workspace()).work?.find((item) => item.id === row.id)?.state,
        "running",
      );
      // A replay of the successful report must not settle the reopened row either.
      assert.equal((await sendReport(done)).isError, false);
      assert.equal(
        (await workspace()).work?.find((item) => item.id === row.id)?.state,
        "running",
      );
    } finally {
      await stream.close();
    }
  });

  test("an Athena-dispatched project waits for the owner and resumes from the original question", async () => {
    const global = (await workspace()).coordinator;
    const stream = await EventStream.open(
      core.url,
      cookie,
      alphaCoordinator.id,
    );
    try {
      const sent = await admin(global, "admin_delegate", {
        project: alpha.id,
        prompt: "ask me confirm",
      });
      assert.equal(sent.isError, false);
      const waiting = await stream.next(
        "live",
        (event) => (event.live.asks?.length ?? 0) > 0,
        30_000,
      );
      const question = waiting.live.asks?.[0];
      assert.ok(question);
      const resolved = await request(
        "POST",
        `/api/conversations/${alphaCoordinator.id}/answer`,
        {
          callId: question.callId,
          answer: { outcome: "answered", value: true },
        },
      );
      assert.equal(resolved.status, 200);
      await stream.next(
        "live",
        (event) => !event.live.busy,
        30_000,
        stream.events.indexOf(waiting),
      );
      const project = await allItems(
        core.url,
        cookie,
        100,
        alphaCoordinator.id,
      );
      const handoff = project.findLast(
        (item) =>
          item.kind === "user" && item.text.text.startsWith("ask me confirm"),
      );
      assert.ok(handoff);
      assert.ok(
        project.some(
          (item) =>
            item.kind === "toolResult" &&
            item.callId === question.callId &&
            item.output.text.includes("answered: Yes"),
        ),
      );
      assert.ok(
        !project.some((item) => item.id > handoff.id && item.kind === "user"),
      );
    } finally {
      await stream.close();
    }
  });

  test("admin_self updates profile/instructions and clears coordinator in full mode", async () => {
    const global = (await workspace()).coordinator;
    const renamed = await admin(global, "admin_self", {
      action: "update",
      name: "Nova",
      instructions: "Be concise.",
      color: "teal",
    });
    assert.equal(renamed.isError, false);
    assert.match(renamed.text, /renamed to .*Nova/);
    assert.equal((await workspace()).profile.name, "Nova");
    assert.equal((await workspace()).profile.instructions, "Be concise.");

    // Clearing via admin_self requires full mode; succeeds in full mode and creates a fresh coordinator id.
    await request("POST", `/api/conversations/${global}/messages`, {
      clientId: randomUUID(),
      text: `admin admin_self ${JSON.stringify({ action: "update", clear: true })}`,
    });
    await until(
      async () => {
        const next = (await workspace()).coordinator;
        return next !== global ? next : undefined;
      },
      10_000,
      "fresh coordinator id after clear",
    );
  });
});
