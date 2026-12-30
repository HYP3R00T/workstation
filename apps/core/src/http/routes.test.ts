// The route table's own rules, over HTTP: a stream answers live and ends at sign-out, and a wrong address says so.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type {
  BranchPull,
  BranchWork,
  CurrentBranch,
  Project,
} from "@workstation/protocol";
import { test } from "vitest";
import { signIn } from "../testing/helpers.ts";
import { scriptedCore } from "../testing/scripted-core.ts";

test("a terminal's stream carries what is typed, and signing out ends it", async () => {
  const s = await scriptedCore();
  try {
    const cookie = await signIn(s.core.url, s.core.home.token);
    const { body: shell, status } = await s.request<{ id: string }>(
      "POST",
      "/api/terminals",
      { cwd: s.base, cols: 80, rows: 24 },
    );
    assert.equal(status, 201);
    const stream = await fetch(
      `${s.core.url}/api/terminals/${shell.id}/stream`,
      { headers: { cookie } },
    );
    assert.match(stream.headers.get("content-type") ?? "", /event-stream/);
    const typed = await s.request("POST", `/api/terminals/${shell.id}/input`, {
      data: "echo four-$((2+2))\n",
    });
    assert.deepEqual(typed.body, { ok: true });
    const reader = stream.body?.getReader();
    assert.ok(reader);
    let text = "";
    while (!text.includes("four-4")) {
      const { done, value } = await reader.read();
      assert.equal(done, false, text);
      text += new TextDecoder().decode(value);
    }
    const out = await fetch(`${s.core.url}/api/logout`, {
      method: "POST",
      headers: { cookie },
    });
    assert.equal(out.status, 200);
    assert.match(out.headers.get("set-cookie") ?? "", /Max-Age=0/);
    // The stream is cut, not left open for a browser that signed out.
    await assert.rejects(async () => {
      while (!(await reader.read()).done);
      throw new Error("ended");
    });
  } finally {
    await s.close();
  }
});

test("an address no route has, or with the wrong kind of value, is not found", async () => {
  const s = await scriptedCore();
  try {
    for (const path of [
      "/api/nothing",
      "/api/conversations/abc/setup",
      "/api/workspace/more",
    ])
      assert.equal((await s.request("GET", path)).status, 404, path);
    assert.equal((await s.request("DELETE", "/api/workspace")).status, 404);
  } finally {
    await s.close();
  }
});

test("the branch is that of the project's folder, now, and none outside a project", async () => {
  const s = await scriptedCore();
  try {
    const folder = join(s.base, "shop");
    await mkdir(folder);
    const git = (...args: string[]) =>
      execFileSync("git", ["-C", folder, ...args], { stdio: "ignore" });
    git("init", "-q", "-b", "main");
    const project = (
      await s.request<Project>("POST", "/api/projects", {
        name: "Shop",
        folders: [folder],
      })
    ).body;
    await s.request("POST", `/api/projects/${project.id}/coordinator`, {});
    const { conversations, coordinator } = await s.workspace();
    const lead = conversations.find(
      (item) => item.coordinatorOf === project.id,
    );
    assert.ok(lead);
    const branch = async (query: string) =>
      (await s.request<CurrentBranch>("GET", `/api/git/branch?${query}`)).body;
    assert.deepEqual(await branch(`project=${project.id}`), {
      folder,
      branch: "main",
    });
    git("symbolic-ref", "HEAD", "refs/heads/checkout-page");
    assert.deepEqual(await branch(`conversation=${lead.id}`), {
      folder,
      branch: "checkout-page",
    });
    await writeFile(join(folder, "a.txt"), "a");
    const more = async <T>(what: string, query: string) =>
      (await s.request<T>("GET", `/api/git/branch/${what}?${query}`)).body;
    assert.deepEqual(
      await more<BranchWork>("work", `conversation=${lead.id}`),
      { branch: "checkout-page", ahead: 0, behind: 0, changes: 1 },
    );
    // Not on GitHub, so nobody is asked there.
    assert.deepEqual(
      await more<BranchPull>("pull", `conversation=${lead.id}`),
      { branch: "checkout-page" },
    );
    assert.deepEqual(
      await more<BranchWork>("work", `conversation=${coordinator}`),
      {},
    );
    assert.deepEqual(await branch(`conversation=${coordinator}`), {});
    assert.deepEqual(await branch("conversation=9999"), {});
  } finally {
    await s.close();
  }
});
