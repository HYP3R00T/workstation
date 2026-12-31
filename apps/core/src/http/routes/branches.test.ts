// The list behind the branch in the status bar, and who may switch it: the owner alone, and with a second word while an
// agent works in the folder.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import type { Branches, Project } from "@workstation/protocol";
import { test } from "vitest";
import { until } from "../../testing/helpers.ts";
import { scriptedCore } from "../../testing/scripted-core.ts";
import { FOR_PROGRAMS } from "../owner-only.ts";
import { type Api, type Call, routeList } from "../router.ts";
import { branchesRoutes } from "./branches.ts";

test("the list tells where each branch is open, and a switch waits for a second word while an agent works there", async () => {
  const s = await scriptedCore();
  try {
    const folder = join(s.base, "shop");
    const beside = join(s.base, "shop-beside");
    await mkdir(folder);
    const git = (...args: string[]) =>
      execFileSync(
        "git",
        [
          ...["-C", folder, "-c", "user.name=Test"],
          ...["-c", "user.email=test@example.com", ...args],
        ],
        { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] },
      ).trim();
    git("init", "-q", "-b", "main");
    git("commit", "-q", "--allow-empty", "-m", "First");
    git("branch", "next");
    git("worktree", "add", "-q", "-b", "beside", beside);
    const project = (
      await s.request<Project>("POST", "/api/projects", {
        name: "Shop",
        folders: [folder],
      })
    ).body;
    await s.request("POST", `/api/projects/${project.id}/coordinator`, {});
    const { conversations, coordinator } = await s.workspace();
    const lead = conversations.find((item) => item.coordinatorOf)?.id;
    assert.ok(lead);
    const list = async (query: string) =>
      (await s.request<Branches>("GET", `/api/git/branches?${query}`)).body;
    const found = await list(`conversation=${lead}`);
    assert.deepEqual(found.worktrees, [
      { path: folder, branch: "main", here: true, conversation: lead },
      { path: beside, branch: "beside" },
    ]);
    assert.deepEqual(
      Object.fromEntries(
        found.local.map(({ name, openIn }) => [name, openIn ?? null]),
      ),
      { main: null, next: null, beside },
    );
    assert.equal(found.changes, false);
    assert.deepEqual((await list(`conversation=${coordinator}`)).local, []);

    const change = (body: object) =>
      s.request<{ error?: string }>("POST", "/api/git/switch", body);
    const next = { ref: "refs/heads/next" };
    assert.equal((await change({ project: project.id, ...next })).status, 200);
    assert.equal(git("branch", "--show-current"), "next");
    const elsewhere = await change({
      conversation: lead,
      ref: "refs/heads/beside",
    });
    assert.equal(elsewhere.status, 409);
    assert.match(elsewhere.body.error ?? "", /open in shop-beside/);
    assert.equal((await change({ conversation: 9999, ...next })).status, 404);

    await s.request("POST", `/api/conversations/${lead}/messages`, {
      clientId: randomUUID(),
      text: 'call the tool bash {"command":"sleep 60"}',
    });
    await until(
      async () =>
        (await s.workspace()).conversations.find(({ id }) => id === lead)
          ?.busy || undefined,
      10_000,
      "the Lead at work",
    );
    const main = { project: project.id, ref: "refs/heads/main" };
    const held = await change(main);
    assert.equal(held.status, 423);
    assert.match(held.body.error ?? "", /^The Lead is working in this folder/);
    assert.equal(git("branch", "--show-current"), "next");
    assert.equal((await change({ ...main, anyway: true })).status, 200);
    assert.equal(git("branch", "--show-current"), "main");
    await s.request("POST", `/api/conversations/${lead}/stop`);
  } finally {
    await s.close();
  }
});

test("a sign-in that gives no yes cannot switch a branch", async () => {
  const { routes, on } = routeList();
  const options = { conversation: { store: {} } };
  branchesRoutes({ on, options } as unknown as Api);
  const changes = routes.filter(({ method }) => method !== "GET");
  assert.deepEqual(
    changes.map(({ name }) => name),
    ["POST /api/git/switch"],
  );
  assert.equal(FOR_PROGRAMS.has("POST /api/git/switch"), false);
  const call = { session: { kind: "command" }, waits: true, body: () => ({}) };
  await assert.rejects(
    async () => changes[0]?.handle(call as unknown as Call),
    /Only you can do this/,
  );
});
