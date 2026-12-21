import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";
import type {
  ConversationInfo,
  FolderListing,
  Preferences,
  Project,
  Section,
  Workspace,
} from "@workstation/protocol";
import { type RunningCore, startCore } from "../core.ts";
import { silentLogger } from "../logging/logger.ts";
import {
  allItems,
  assistantText,
  EventStream,
  send,
  signIn,
  until,
} from "../testing/helpers.ts";
import { coordinatorInstructions, DEFAULT_PROFILE } from "./workspace.ts";

describe("projects, sections and conversations", () => {
  let home: string;
  let folder: string;
  let core: RunningCore;
  let cookie: string;

  const request = async <T>(
    method: string,
    path: string,
    body?: unknown,
  ): Promise<{ status: number; body: T }> => {
    const response = await fetch(`${core.url}${path}`, {
      method,
      headers: {
        cookie,
        origin: core.url,
        ...(body === undefined ? {} : { "content-type": "application/json" }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    return { status: response.status, body: (await response.json()) as T };
  };
  const workspace = async () =>
    (await request<Workspace>("GET", "/api/workspace")).body;

  before(async () => {
    home = await mkdtemp(join(tmpdir(), "workstation-workspace-test-"));
    folder = join(home, "site");
    await mkdir(folder);
    core = await startCore({
      scripted: true,
      home: join(home, "data"),
      port: 0,
      stubTokensPerSecond: 2000,
      stubToolLineDelayMs: 0,
      log: silentLogger,
    });
    cookie = await signIn(core.url, core.home.token);
  });

  after(async () => {
    await core.close();
    await rm(home, { recursive: true, force: true });
  });

  test("starts with only the coordinator", async () => {
    const current = await workspace();
    assert.deepEqual(current.projects, []);
    assert.equal(current.conversations.length, 1);
    assert.equal(current.conversations[0]?.id, current.coordinator);
    assert.equal(current.conversations[0]?.sectionId, undefined);
  });

  test("a project needs a real folder, and starts with a General section", async () => {
    const missing = await request<{ error: string }>("POST", "/api/projects", {
      name: "Nowhere",
      folders: [join(home, "missing")],
    });
    assert.equal(missing.status, 400);
    assert.match(missing.body.error, /no folder/);
    const relative = await request<{ error: string }>("POST", "/api/projects", {
      name: "Relative",
      folders: ["site"],
    });
    assert.equal(relative.status, 400);

    const created = await request<Project>("POST", "/api/projects", {
      name: "Site",
      folders: [folder, join(home, "data"), folder],
      icon: "rocket",
      color: "teal",
    });
    assert.equal(created.status, 201);
    // Repeats are dropped; the first folder is where agents start.
    assert.deepEqual(created.body.folders, [folder, join(home, "data")]);
    assert.equal(created.body.icon, "rocket");
    assert.equal(created.body.color, "teal");
    const sections = (await workspace()).sections.filter(
      (section) => section.projectId === created.body.id,
    );
    assert.deepEqual(
      sections.map((section) => section.name),
      ["General"],
    );
  });

  test("conversations live in sections, take their first message as a title, and can be renamed, moved and deleted", async () => {
    const project = (await workspace()).projects[0] as Project;
    const general = (await workspace()).sections.find(
      (section) => section.projectId === project.id,
    ) as Section;
    const ui = await request<Section>(
      "POST",
      `/api/projects/${project.id}/sections`,
      { name: "UI" },
    );
    assert.equal(ui.status, 201);

    const created = await request<ConversationInfo>(
      "POST",
      "/api/conversations",
      { sectionId: general.id },
    );
    assert.equal(created.status, 201);
    const id = created.body.id;
    const events = await EventStream.open(core.url, cookie, id);
    try {
      const snapshot = await events.next("snapshot");
      assert.equal(snapshot.conversationId, id);
      await send(core.url, cookie, randomUUID(), "short hello there", id);
      await until(async () =>
        (await allItems(core.url, cookie, 30, id)).some(
          (item) => item.kind === "assistant",
        ),
      );
      const titled = await events.next("workspace", (event) =>
        event.workspace.conversations.some(
          (item) => item.id === id && item.title === "short hello there",
        ),
      );
      assert.ok(titled);
    } finally {
      await events.close();
    }
    // The coordinator's transcript is separate.
    assert.equal(
      (await allItems(core.url, cookie, 30)).some(
        (item) =>
          item.kind === "user" && item.text.text === "short hello there",
      ),
      false,
    );

    const renamed = await request<ConversationInfo>(
      "PATCH",
      `/api/conversations/${id}`,
      { title: "Greeting", sectionId: ui.body.id },
    );
    assert.equal(renamed.body.title, "Greeting");
    assert.equal(renamed.body.sectionId, ui.body.id);

    // One of two sections can go, with its conversations; the last cannot.
    const last = await request<{ error: string }>(
      "DELETE",
      `/api/sections/${general.id}`,
    );
    assert.equal(last.status, 200);
    const refused = await request<{ error: string }>(
      "DELETE",
      `/api/sections/${ui.body.id}`,
    );
    assert.equal(refused.status, 409);

    const deleted = await request("DELETE", `/api/conversations/${id}`);
    assert.equal(deleted.status, 200);
    assert.equal(
      (await workspace()).conversations.some((item) => item.id === id),
      false,
    );
  });

  test("deleting a conversation someone is watching tells them, then ends their stream", async () => {
    const project = (await workspace()).projects[0] as Project;
    const section = (await workspace()).sections.find(
      (item) => item.projectId === project.id,
    ) as Section;
    const created = await request<ConversationInfo>(
      "POST",
      "/api/conversations",
      { sectionId: section.id, title: "Watched" },
    );
    const id = created.body.id;
    const events = await EventStream.open(core.url, cookie, id);
    await events.next("snapshot");
    await request("DELETE", `/api/conversations/${id}`);
    await events.closed();
    assert.ok(
      events.events.some(
        (event) =>
          event.type === "workspace" &&
          !event.workspace.conversations.some((item) => item.id === id),
      ),
    );
    // Core is still up, and a stream asking for the deleted conversation gets the workspace but no conversation.
    const again = await EventStream.open(core.url, cookie, id);
    try {
      await again.next("workspace");
      await again.next("preferences");
      assert.ok(!again.events.some((event) => event.type === "snapshot"));
    } finally {
      await again.close();
    }
  });

  test("a conversation can live outside every project, and move in and out", async () => {
    const created = await request<ConversationInfo>(
      "POST",
      "/api/conversations",
      {},
    );
    assert.equal(created.status, 201);
    assert.equal(created.body.sectionId, undefined);
    const section = (await workspace()).sections[0] as Section;
    const moved = await request<ConversationInfo>(
      "PATCH",
      `/api/conversations/${created.body.id}`,
      { sectionId: section.id },
    );
    assert.equal(moved.body.sectionId, section.id);
    const out = await request<ConversationInfo>(
      "PATCH",
      `/api/conversations/${created.body.id}`,
      { sectionId: null },
    );
    assert.equal(out.body.sectionId, undefined);
    await request("DELETE", `/api/conversations/${created.body.id}`);
  });

  test("clearing the coordinator starts it empty, and moves its viewers there", async () => {
    const before = (await workspace()).coordinator;
    await send(core.url, cookie, randomUUID(), "short remember this", before);
    await until(async () =>
      (await allItems(core.url, cookie, 30, before)).some(
        (item) => item.kind === "assistant",
      ),
    );
    const events = await EventStream.open(core.url, cookie, before);
    await events.next("snapshot");
    const cleared = await request<ConversationInfo>(
      "POST",
      "/api/coordinator/clear",
    );
    assert.equal(cleared.status, 200);
    await events.closed();
    const after = (await workspace()).coordinator;
    assert.notEqual(after, before);
    assert.equal(cleared.body.id, after);
    assert.deepEqual(await allItems(core.url, cookie, 30), []);
    assert.equal(
      (await workspace()).conversations.some((item) => item.id === before),
      false,
    );
  });

  test("lists the folders inside a folder, without hidden ones", async () => {
    await mkdir(join(home, "site", "src"));
    await mkdir(join(home, "site", ".git"));
    const listing = await request<FolderListing>(
      "GET",
      `/api/folders?path=${encodeURIComponent(join(home, "site"))}`,
    );
    assert.equal(listing.status, 200);
    assert.deepEqual(
      listing.body.folders.map((item) => item.name),
      ["src"],
    );
    assert.equal(listing.body.parent, home);
    const missing = await request(
      "GET",
      `/api/folders?path=${encodeURIComponent(join(home, "nope"))}`,
    );
    assert.equal(missing.status, 400);
  });

  test("a conversation made with a message keeps it, and takes its title from it", async () => {
    const before = (await workspace()).conversations.length;
    const created = await request<ConversationInfo>(
      "POST",
      "/api/conversations",
      { message: { clientId: randomUUID(), text: "Plan the garden beds" } },
    );
    assert.equal(created.status, 201);
    assert.equal(created.body.title, "Plan the garden beds");
    assert.equal((await workspace()).conversations.length, before + 1);
    const items = await until(async () => {
      const found = await allItems(core.url, cookie, 10, created.body.id);
      return found.some((item) => item.kind === "user") ? found : undefined;
    });
    assert.ok(items.some((item) => item.kind === "user"));
  });

  test("with a title model set, the model names a new conversation", async () => {
    const set = async (value: string | null) => {
      const current = await request<Preferences>("GET", "/api/preferences");
      const patched = await request("PATCH", "/api/preferences", {
        revision: current.body.revision,
        set: { "chat.titleModel": value },
      });
      assert.equal(patched.status, 200);
    };
    await set("stub/stub-1");
    const created = await request<ConversationInfo>(
      "POST",
      "/api/conversations",
      { message: { clientId: randomUUID(), text: "A short note on compost" } },
    );
    // The stub answers "Short answer to: …", so a title starting that way came from the model.
    const titled = await until(async () => {
      const found = (await workspace()).conversations.find(
        (item) => item.id === created.body.id,
      );
      return found?.title.startsWith("Short answer to") ? found : undefined;
    });
    assert.ok(titled.title.length <= 60);
    await set(null);
  });

  test("the coordinator has a name, look and instructions the owner can change", async () => {
    const current = await workspace();
    // Her folder's copy (persona.md, operating.md) comes along with what Core keeps.
    assert.deepEqual(
      {
        name: current.profile.name,
        avatar: current.profile.avatar,
        color: current.profile.color,
      },
      DEFAULT_PROFILE,
    );
    const changed = await request("PATCH", "/api/coordinator", {
      name: "Athena",
      avatar: "prism",
      color: "teal",
      instructions: "Prefer bullet points.",
    });
    assert.equal(changed.status, 200);
    const after = await workspace();
    assert.equal(after.profile.name, "Athena");
    assert.equal(after.profile.avatar, "prism");
    assert.equal(
      after.conversations.find((item) => item.id === after.coordinator)?.title,
      "Athena",
    );
    const instructions = coordinatorInstructions({ profile: after.profile });
    assert.match(instructions, /You are Athena/);
    assert.match(instructions, /Prefer bullet points/);
    assert.match(instructions, /## Instructions\nPrefer bullet points/);
    // Added sections follow, each under its title.
    await request("PATCH", "/api/coordinator", {
      sections: [{ id: "x1", title: "Projects", text: "Workstation first." }],
    });
    const sectioned = coordinatorInstructions({
      profile: (await workspace()).profile,
    });
    assert.match(sectioned, /## Projects\nWorkstation first\./);
    // Personalization is every conversation's base, the coordinator's too.
    await request("PATCH", "/api/personalization", {
      style: "efficient",
      traits: { emoji: "less" },
      nickname: "Raj",
      about: "I work late.",
    });
    const personal = (await workspace()).personalization;
    assert.equal(personal?.style, "efficient");
    await request("PATCH", "/api/personalization", {
      traits: { emoji: "default" },
      about: "",
    });
    assert.deepEqual((await workspace()).personalization, {
      style: "efficient",
      nickname: "Raj",
    });
    await request("PATCH", "/api/personalization", {
      style: "default",
      nickname: "",
    });
    assert.equal((await workspace()).personalization, undefined);
    const blank = await request<{ error: string }>(
      "PATCH",
      "/api/coordinator",
      {
        name: " ",
      },
    );
    assert.equal(blank.status, 400);
    await request("PATCH", "/api/coordinator", {
      ...DEFAULT_PROFILE,
      sections: [],
      instructions: "",
    });
  });

  test("the model is told the coordinator's name, and the new one after a rename", async () => {
    // The stub model answers "system prompt" with the instructions it was given.
    const promptOf = async (conversation?: number) => {
      const before = (
        await allItems(core.url, cookie, 50, conversation)
      ).filter((item) => item.kind === "assistant").length;
      await send(
        core.url,
        cookie,
        randomUUID(),
        "show the system prompt",
        conversation,
      );
      return until(async () => {
        const answers = (
          await allItems(core.url, cookie, 50, conversation)
        ).filter((item) => item.kind === "assistant");
        return answers.length > before
          ? assistantText(answers.at(-1))
          : undefined;
      });
    };
    await request("PATCH", "/api/coordinator", {
      name: "Athena",
      instructions: "Prefer bullet points.",
    });
    const first = await promptOf();
    assert.match(first, /You are Athena/);
    assert.match(first, /Always call yourself Athena/);
    assert.match(first, /Workstation/);
    assert.match(first, /Prefer bullet points/);
    await request("PATCH", "/api/coordinator", { name: "Zeus" });
    const renamed = await promptOf();
    assert.match(renamed, /You are Zeus/);
    assert.doesNotMatch(renamed, /Athena/);
    await request("PATCH", "/api/coordinator", {
      ...DEFAULT_PROFILE,
      sections: [],
      instructions: "",
    });

    const project = (await workspace()).projects[0] as Project;
    const section = (await workspace()).sections.find(
      (item) => item.projectId === project.id,
    ) as Section;
    const created = await request<ConversationInfo>(
      "POST",
      "/api/conversations",
      { sectionId: section.id },
    );
    const inProject = await promptOf(created.body.id);
    assert.match(inProject, /Workstation/);
    assert.match(inProject, new RegExp(`project "${project.name}"`));
    assert.match(inProject, new RegExp(`section "${section.name}"`));
    assert.match(inProject, /you start here/);
  });

  test("the coordinator cannot be deleted or moved", async () => {
    const { coordinator, sections } = await workspace();
    const removed = await request(
      "DELETE",
      `/api/conversations/${coordinator}`,
    );
    assert.equal(removed.status, 409);
    const moved = await request("PATCH", `/api/conversations/${coordinator}`, {
      sectionId: sections[0]?.id,
    });
    assert.equal(moved.status, 409);
  });

  test("a conversation can be pinned and unpinned", async () => {
    const { sections } = await workspace();
    const made = await request<{ id: number }>("POST", "/api/conversations", {
      sectionId: sections[0]?.id,
    });
    const id = made.body.id;
    const pinned = (await request("PATCH", `/api/conversations/${id}`, {
      pinned: true,
    })) as { body: { pinned?: boolean } };
    assert.equal(pinned.body.pinned, true);
    assert.equal(
      (await workspace()).conversations.find((item) => item.id === id)?.pinned,
      true,
    );
    await request("PATCH", `/api/conversations/${id}`, { pinned: false });
    assert.equal(
      (await workspace()).conversations.find((item) => item.id === id)?.pinned,
      undefined,
    );
    await request("DELETE", `/api/conversations/${id}`);
  });

  test("a conversation can be archived and restored, and new work restores it", async () => {
    const { sections, coordinator } = await workspace();
    const made = await request<{ id: number }>("POST", "/api/conversations", {
      sectionId: sections[0]?.id,
    });
    const id = made.body.id;
    const archivedOf = async () =>
      (await workspace()).conversations.find((item) => item.id === id)
        ?.archived;
    await request("PATCH", `/api/conversations/${id}`, { archived: true });
    assert.equal(await archivedOf(), true);
    await request("PATCH", `/api/conversations/${id}`, { archived: false });
    assert.equal(await archivedOf(), undefined);
    await request("PATCH", `/api/conversations/${id}`, { archived: true });
    await send(core.url, cookie, randomUUID(), "short back again", id);
    await until(async () => (await archivedOf()) === undefined);
    const refused = await request(
      "PATCH",
      `/api/conversations/${coordinator}`,
      { archived: true },
    );
    assert.equal(refused.status, 409);
    await until(async () =>
      (await allItems(core.url, cookie, 30, id)).some(
        (item) => item.kind === "assistant",
      ),
    );
    await request("DELETE", `/api/conversations/${id}`);
  });

  test("deleting a project removes its sections and conversations, and survives a restart", async () => {
    const project = (await workspace()).projects[0] as Project;
    const section = (await workspace()).sections.find(
      (item) => item.projectId === project.id,
    ) as Section;
    await request("POST", "/api/conversations", {
      sectionId: section.id,
      title: "Kept for a moment",
    });
    await request("DELETE", `/api/projects/${project.id}`);
    await core.close();
    core = await startCore({
      scripted: true,
      home: join(home, "data"),
      port: 0,
      log: silentLogger,
    });
    cookie = await signIn(core.url, core.home.token);
    const current = await workspace();
    assert.deepEqual(current.projects, []);
    assert.deepEqual(current.sections, []);
    // Only the coordinator and conversations outside every project are left.
    assert.ok(
      current.conversations.every((item) => item.sectionId === undefined),
    );
    assert.equal(current.profile.name, "Coordinator");
  });
});
