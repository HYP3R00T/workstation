import assert from "node:assert/strict";
import type { Workspace } from "@workstation/protocol";
import { test } from "vitest";
import { BRIEFING_LIMIT, briefing } from "./briefing.ts";

const now = 1_000_000_000_000;
const base = {
  model: { provider: "p", modelId: "m" },
  thinkingLevel: "off",
  thinkingLevels: ["off"],
  createdAt: now,
  updatedAt: now,
};

const workspace: Workspace = {
  coordinator: 1,
  profile: { name: "Athena", avatar: "a", color: "default" },
  projects: [
    {
      id: "p1",
      name: "Site",
      icon: "folder",
      color: "default",
      folders: ["/x"],
      coordinator: 2,
      status: { text: "In progress:\n- the header", at: now - 5 * 60_000 },
      createdAt: now,
    } as Workspace["projects"][number],
    {
      id: "p2",
      name: "Blog",
      icon: "folder",
      color: "default",
      folders: ["/y"],
      createdAt: now,
    } as Workspace["projects"][number],
  ],
  sections: [
    { id: "s1", projectId: "p1", name: "General", createdAt: now },
    { id: "s2", projectId: "p2", name: "General", createdAt: now },
  ] as Workspace["sections"],
  conversations: [
    { ...base, id: 1, title: "Athena", busy: true },
    { ...base, id: 2, title: "Coordinator", coordinatorOf: "p1", busy: true },
    {
      ...base,
      id: 3,
      title: "Fix the header",
      sectionId: "s1",
      workerOf: 2,
      busy: true,
      busySince: now - 12 * 60_000,
    },
    { ...base, id: 4, title: "Draft post", sectionId: "s2", busy: true },
  ],
  inbox: [
    {
      id: 1,
      at: now,
      kind: "worker_report",
      conversationId: 2,
      title: "Fix the header",
      text: "Done.",
    },
  ],
};

test("the owner's open tasks and parked ideas are named to Athena", () => {
  const tasks = [
    { id: "a", kind: "task" as const, text: "Water", at: now },
    { id: "b", kind: "task" as const, text: "Weed", at: now, done: now },
    { id: "c", kind: "idea" as const, text: "A new app", at: now },
  ];
  const text = briefing(workspace, { caller: 1, tasks, now });
  assert.match(text, /tasks \(admin_tasks\): 1\.\n- \[task:a\] Water/);
  assert.match(text, /parked \(admin_tasks\): 1\.\n- \[task:c\] A new app/);
  assert.doesNotMatch(text, /Weed/);
});

test("Athena's briefing covers every project, the running work and the unread Inbox", () => {
  const text = briefing(workspace, { caller: 1, now });
  assert.match(
    text,
    /- Site \[p1\]: coordinator working\. Folder: \/x\. Status \(\w{3} 2001-09-\d\d \d\d:\d\d\): In progress: - the header/,
  );
  // The same a day later, when nothing happened.
  assert.equal(
    briefing(workspace, { caller: 1, now: now + 24 * 60 * 60_000 }),
    text,
  );
  assert.match(
    text,
    /- Blog \[p2\]: no coordinator yet: your first handoff starts one\./,
  );
  assert.match(
    text,
    /\[conversation:3\] Fix the header \(Site\): running since \w{3} 2001-09-\d\d \d\d:\d\d\n/,
  );
  assert.match(text, /\[conversation:4\] Draft post \(Blog\)/);
  assert.doesNotMatch(text, /conversation:1\]/);
  assert.match(text, /Unread in the Inbox: 1\./);
});

test("Athena's briefing tells a stopped or failed coordinator from an idle one", () => {
  const with_ = (extra: object) =>
    briefing(
      {
        ...workspace,
        conversations: workspace.conversations.map((item) =>
          item.id === 2 ? { ...item, busy: false, ...extra } : item,
        ),
      },
      { caller: 1, now },
    );
  assert.match(with_({}), /- Site \[p1\]: coordinator idle\./);
  assert.match(
    with_({ stopped: true }),
    /- Site \[p1\]: coordinator stopped by the owner\./,
  );
  assert.match(
    with_({ failure: "model_error" }),
    /- Site \[p1\]: coordinator's last run failed \(model_error\)\./,
  );
});

test("a project's coordinator sees only its own project, and no Inbox", () => {
  const text = briefing(workspace, {
    caller: 2,
    projectId: "p1",
    now,
    work: [
      {
        id: "w1",
        title: "Header",
        projectId: "p1",
        state: "waiting_on_owner",
        owner: "lead",
        updatedAt: now,
      },
      {
        id: "w2",
        title: "Post",
        projectId: "p2",
        state: "running",
        owner: "lead",
        updatedAt: now,
      },
    ],
  });
  assert.match(text, /\[conversation:3\] Fix the header: running/);
  assert.doesNotMatch(text, /Draft post|Projects:|Inbox/);
  assert.match(text, /\[work:w1\] Header: waiting on owner/);
  assert.doesNotMatch(text, /work:w2/);
});

test("a project's coordinator hears how the newest work of a studio's buttons ended, for a week", () => {
  const ended = (id: number, minutes: number, how: "answered" | "failed") => ({
    id,
    title: `Button ${id}`,
    answer: {
      at: now - minutes * 60_000,
      how,
      text: how === "answered" ? "Nothing is due.\n\nToday:" : "",
    },
  });
  const text = briefing(workspace, {
    caller: 2,
    projectId: "p1",
    now,
    studioWork: [
      ended(20, 8 * 24 * 60, "answered"),
      ended(21, 60, "failed"),
      ended(22, 5, "answered"),
      ...[23, 24, 25, 26].map((id) => ended(id, id * 10, "answered")),
    ],
  });
  assert.match(
    text,
    /- \[conversation:22\] Button 22: answered \w{3} 2001-\S+ \S+, "Nothing is due\. Today:"\n- \[conversation:21\] Button 21: failed \w{3} 2001-\S+ \S+\n/,
  );
  assert.doesNotMatch(text, /Button 20|Button 26/);
});

test("many projects give way, so that questions and tasks still fit", () => {
  const note = { at: now, text: "Waiting for an answer. ".repeat(20) };
  const [site] = workspace.projects;
  const text = briefing(
    {
      ...workspace,
      projects: Array.from({ length: 20 }, (_, index) => ({
        ...(site as (typeof workspace.projects)[number]),
        id: `p${index}`,
        name: `Project ${index}`,
        status: note,
      })),
    },
    {
      caller: 1,
      now,
      tasks: [{ id: "a", kind: "task", text: "Water the plants", at: now }],
    },
  );
  assert.ok(text.length <= BRIEFING_LIMIT);
  assert.match(text, /Project 19 \[p19\]/);
  assert.match(text, /Water the plants/);
  assert.doesNotMatch(text, /cut to fit/);
});

test("the briefing is capped and empty when there is nothing to say", () => {
  const many = {
    ...workspace,
    conversations: Array.from({ length: 200 }, (_, index) => ({
      ...base,
      id: 10 + index,
      title: `Work item number ${index} with a long title`,
      sectionId: "s1",
      busy: true,
    })),
  };
  const text = briefing(many, { caller: 1, now });
  assert.ok(text.length <= BRIEFING_LIMIT);
  assert.match(text, /cut to fit/);
  assert.equal(
    briefing(
      { ...workspace, projects: [], conversations: [], inbox: [] },
      {
        caller: 1,
        now,
      },
    ),
    "",
  );
});

test("Athena's instructions end with the briefing", async () => {
  const { mkdtemp, rm } = await import("node:fs/promises");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const { startCore } = await import("../../core.ts");
  const { silentLogger } = await import("../../base/logging/logger.ts");
  const { signIn } = await import("../../testing/helpers.ts");
  const home = await mkdtemp(join(tmpdir(), "workstation-briefing-test-"));
  const core = await startCore({
    scripted: true,
    home,
    port: 0,
    log: silentLogger,
    picker: null,
    opener: null,
  });
  try {
    const cookie = await signIn(core.url, core.home.token);
    const call = async <T>(method: string, path: string, body?: unknown) =>
      (await (
        await fetch(`${core.url}${path}`, {
          method,
          headers: {
            cookie,
            origin: core.url,
            "content-type": "application/json",
          },
          ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        })
      ).json()) as T;
    await call("POST", "/api/projects", { name: "Garden", folders: [] });
    const workspace = await call<Workspace>("GET", "/api/workspace");
    const setup = await call<{
      layers: { level: string; text: string }[];
    }>("GET", `/api/conversations/${workspace.coordinator}/setup`);
    const state = setup.layers.at(-1);
    assert.equal(state?.level, "state");
    assert.match(state?.text ?? "", /^State now/m);
    assert.match(
      state?.text ?? "",
      /- Garden \[.*\]: no coordinator yet: your first handoff starts one\./,
    );
  } finally {
    await core.close();
    await rm(home, { recursive: true, force: true });
  }
});
