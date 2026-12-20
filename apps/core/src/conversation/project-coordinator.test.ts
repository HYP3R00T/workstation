// A project's coordinator: made on first open and then the same one, limited to the delegation tools, told it only
// delegates, with workers that get the project's ordinary instructions rather than its own.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import {
  appendFile,
  mkdir,
  mkdtemp,
  readFile,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";
import { promisify } from "node:util";
import type {
  ConversationInfo,
  Item,
  Project,
  Workspace,
} from "@workstation/protocol";
import { type RunningCore, startCore } from "../core.ts";
import { silentLogger } from "../logging/logger.ts";
import { allItems, assistantText, signIn, until } from "../testing/helpers.ts";

describe("project coordinator", () => {
  let base: string;
  let core: RunningCore;
  let cookie: string;
  let project: Project;
  let folder: string;
  const run = promisify(execFile);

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
  const lastAnswer = (id: number, match: RegExp) =>
    until(
      async () => {
        const last = (await allItems(core.url, cookie, 100, id))
          .filter((item) => item.kind === "assistant")
          .at(-1);
        const text = last === undefined ? "" : assistantText(last);
        return match.test(text) ? text : undefined;
      },
      30_000,
      "the answer",
    );

  before(async () => {
    base = await mkdtemp(join(tmpdir(), "ws-coordinator-"));
    folder = join(base, "site");
    await mkdir(folder, { recursive: true });
    await writeFile(join(folder, "AGENTS.md"), "x\n");
    core = await startCore({
      scripted: true,
      home: join(base, "data"),
      port: 0,
      stubTokensPerSecond: 0,
      stubToolLineDelayMs: 0,
      log: silentLogger,
      picker: null,
      userHome: join(base, "home"),
    });
    cookie = await signIn(core.url, core.home.token);
    project = (
      await request<Project>("POST", "/api/projects", {
        name: "Site",
        folders: [folder],
      })
    ).body;
    await request("PATCH", `/api/projects/${project.id}`, {
      instructions: "Always say heron.",
    });
  });
  after(async () => {
    await core.close();
    await rm(base, { recursive: true, force: true });
  });

  test("opening makes it once and gives the same one after", async () => {
    const first = await request<ConversationInfo>(
      "POST",
      `/api/projects/${project.id}/coordinator`,
      {},
    );
    assert.equal(first.status, 200);
    assert.equal(first.body.coordinatorOf, project.id);
    assert.equal(first.body.title, "Coordinator");
    const second = await request<ConversationInfo>(
      "POST",
      `/api/projects/${project.id}/coordinator`,
      {},
    );
    assert.equal(second.body.id, first.body.id);
    const workspace = (await request<Workspace>("GET", "/api/workspace")).body;
    assert.equal(
      workspace.projects.find((item) => item.id === project.id)?.coordinator,
      first.body.id,
    );
    assert.equal(
      workspace.conversations.filter((item) => item.coordinatorOf !== undefined)
        .length,
      1,
    );
  });

  test("neither coordinator can be forked or have a message edited", async () => {
    const project_ = (
      await request<ConversationInfo>(
        "POST",
        `/api/projects/${project.id}/coordinator`,
        {},
      )
    ).body;
    const workspace = (await request<Workspace>("GET", "/api/workspace")).body;
    for (const id of [project_.id, workspace.coordinator]) {
      const forked = await request<{ error: string }>(
        "POST",
        `/api/conversations/${id}/fork`,
        { at: 1 },
      );
      assert.equal(forked.status, 409);
      assert.match(forked.body.error, /cannot be edited or forked/);
    }
  });

  test("the global coordinator never has bash, write or edit, even switched on", async () => {
    const id = (
      (await request<Workspace>("GET", "/api/workspace")).body as Workspace
    ).coordinator;
    await request("PUT", `/api/conversations/${id}/tools`, {
      tools: { write: true, edit: true, bash: true, agent: true },
    });
    await request("POST", `/api/conversations/${id}/messages`, {
      clientId: randomUUID(),
      text: "list your tools",
    });
    const tools = await lastAnswer(id, /^agent:/m);
    const names = tools
      .split("\n")
      .filter((line) => /^[a-z_]+: /.test(line))
      .map((line) => line.split(":")[0]);
    assert.ok(names.includes("agent"));
    for (const gone of ["bash", "write", "edit"])
      assert.ok(!names.includes(gone), gone);
  });

  test("it has delegation tools and read, never write or bash, and is told it does no work", async () => {
    const id = (await request<Project>("GET", "/api/workspace").then(
      (found) =>
        (found.body as unknown as Workspace).projects.find(
          (item) => item.id === project.id,
        )?.coordinator,
    )) as number;
    await request("PUT", `/api/conversations/${id}/tools`, {
      tools: { write: true, read: true, bash: true },
    });
    await request("POST", `/api/conversations/${id}/messages`, {
      clientId: randomUUID(),
      text: "list your tools",
    });
    const tools = await lastAnswer(id, /^agent:/m);
    const names = tools
      .split("\n")
      .filter((line) => /^[a-z_]+: /.test(line))
      .map((line) => line.split(":")[0]);
    assert.ok(names.includes("agent"));
    assert.ok(names.includes("read"));
    assert.ok(!names.includes("write") && !names.includes("bash"));
    assert.deepEqual(
      names.filter(
        (name) =>
          ![
            "read",
            "agent",
            "ask_human",
            "admin_list",
            "admin_rename",
            "admin_delete",
            "admin_create",
            "admin_update_project",
            "admin_get_settings",
            "admin_set_setting",
            "admin_delegate",
            "admin_update_coordinator",
            "admin_remember",
            "admin_forget",
            "admin_cleanup",
            "admin_usage",
          ].includes(name ?? ""),
      ),
      [],
    );
    await request("POST", `/api/conversations/${id}/messages`, {
      clientId: randomUUID(),
      text: "show the system prompt",
    });
    const prompt = await lastAnswer(id, /You do no work yourself/);
    assert.match(prompt, /coordinator of the project "Site"/);
    assert.match(prompt, /Always say heron\./);
    assert.match(prompt, /read a file in the project folder/);
  });

  test("its workers get the project's instructions, not the coordinator's", async () => {
    const id = (
      await request<Workspace>("GET", "/api/workspace")
    ).body.projects.find((item) => item.id === project.id)
      ?.coordinator as number;
    await request("POST", `/api/conversations/${id}/messages`, {
      clientId: randomUUID(),
      text: "delegate show the system prompt",
    });
    const result = await until(
      async () =>
        (await allItems(core.url, cookie, 100, id)).find(
          (item): item is Extract<Item, { kind: "toolResult" }> =>
            item.kind === "toolResult" && item.name === "agent",
        ),
      30_000,
      "the worker's result",
    );
    assert.equal(result.isError, false);
    // The whole prompt, not the preview a page carries.
    const full = (
      await request<Extract<Item, { kind: "toolResult" }>>(
        "GET",
        `/api/conversations/${id}/messages/${result.id}`,
      )
    ).body.output.text;
    assert.match(full, /Always say heron\./);
    assert.doesNotMatch(full, /You do no work yourself/);
    // The switches set on the coordinator reach its workers: read, write and bash were switched on there.
    assert.doesNotMatch(full, /- read: Read a file/);
    assert.doesNotMatch(full, /- bash: Run a command/);
    assert.match(full, /This conversation is in the project "Site"/);
    // Workers are told how to read the envelope their task comes in.
    assert.match(full, /Every message you receive comes in an envelope/);
  });

  const coordinatorOf = async () =>
    (await request<Workspace>("GET", "/api/workspace")).body.projects.find(
      (item) => item.id === project.id,
    )?.coordinator as number;
  const workerPrompt = async (id: number) => {
    const before = (await allItems(core.url, cookie, 100, id)).filter(
      (item) => item.kind === "toolResult" && item.name === "agent",
    ).length;
    await request("POST", `/api/conversations/${id}/messages`, {
      clientId: randomUUID(),
      text: "delegate show the system prompt",
    });
    const result = await until(
      async () =>
        (await allItems(core.url, cookie, 100, id)).filter(
          (item): item is Extract<Item, { kind: "toolResult" }> =>
            item.kind === "toolResult" && item.name === "agent",
        )[before],
      30_000,
      "the worker's result",
    );
    return (
      await request<Extract<Item, { kind: "toolResult" }>>(
        "GET",
        `/api/conversations/${id}/messages/${result.id}`,
      )
    ).body.output.text;
  };

  test("the status note and review reach the coordinator and its workers", async () => {
    const updated = await request<Project>(
      "PATCH",
      `/api/projects/${project.id}`,
      {
        status: "Done: the login page\nBlocked: nothing",
        review: true,
        commands: [{ name: "Tests", command: "pnpm test" }],
      },
    );
    assert.equal(
      updated.body.status?.text,
      "Done: the login page\nBlocked: nothing",
    );
    assert.equal(updated.body.review, true);
    const id = await coordinatorOf();
    await request("POST", `/api/conversations/${id}/messages`, {
      clientId: randomUUID(),
      text: "show the system prompt",
    });
    const prompt = await lastAnswer(id, /Review is on/);
    assert.match(prompt, /status note now:\nDone: the login page/);
    assert.match(prompt, /admin_update_project's status/);
    const worker = await workerPrompt(id);
    assert.match(
      worker,
      /from its coordinator's status note:\nDone: the login page/,
    );
    assert.match(worker, /Before you report a change as done, check it/);
    assert.match(worker, /- Tests: `pnpm test`/);
    const cleared = await request<Project>(
      "PATCH",
      `/api/projects/${project.id}`,
      { status: "", review: false, commands: [] },
    );
    assert.equal(cleared.body.commands, undefined);
    assert.equal(cleared.body.status, undefined);
    assert.equal(cleared.body.review, undefined);
  });

  test("with isolation on, a worker gets its own checkout and its report names the branch", async () => {
    const git = (...args: string[]) =>
      run("git", [
        "-C",
        folder,
        "-c",
        "user.name=t",
        "-c",
        "user.email=t@t",
        ...args,
      ]);
    // Outside git there is no checkout: the workers take turns, and each one's turn ends with its report.
    await request("PATCH", `/api/projects/${project.id}`, { isolation: true });
    const before = await coordinatorOf();
    for (const _ of [1, 2])
      assert.doesNotMatch(await workerPrompt(before), /own git checkout/);
    await run("git", ["init", "-q", folder]);
    await git("add", ".");
    await git("commit", "-qm", "first", "--allow-empty");
    await request("PATCH", `/api/projects/${project.id}`, { isolation: true });
    try {
      const id = await coordinatorOf();
      const report = await workerPrompt(id);
      assert.match(report, /You work in your own git checkout at /);
      const branch =
        /Its work is on the branch (\S+), in its own checkout at (.+)\./.exec(
          report,
        );
      assert.ok(branch, report.slice(-400));
      const worker = (
        await request<Workspace>("GET", "/api/workspace")
      ).body.conversations.find(
        (item) => item.workerOf === id && item.checkout !== undefined,
      );
      assert.equal(worker?.checkout?.branch, branch[1]);
      const current = (
        await run("git", [
          "-C",
          branch[2] as string,
          "branch",
          "--show-current",
        ])
      ).stdout.trim();
      assert.equal(current, branch[1]);
    } finally {
      await request("PATCH", `/api/projects/${project.id}`, {
        isolation: false,
      });
    }
  });

  test("an ordinary conversation in the project is still made as before", async () => {
    const workspace = (await request<Workspace>("GET", "/api/workspace")).body;
    const section = workspace.sections.find(
      (item) => item.projectId === project.id,
    );
    const made = await request<ConversationInfo>("POST", "/api/conversations", {
      sectionId: section?.id,
    });
    assert.equal(made.status, 201);
    assert.equal(made.body.coordinatorOf, undefined);
  });

  test("its notes are a file in the project's Workstation folder, and the owner's edits to it are read", async () => {
    const file = join(
      base,
      "home",
      "Workstation",
      "projects",
      "site",
      "notes.md",
    );
    const kept = await request<{ id: string }>("POST", "/api/notes", {
      scope: project.id,
      text: "The owner likes herons.",
    });
    assert.equal(kept.status, 200);
    assert.match(await readFile(file, "utf8"), /^- The owner likes herons\.$/m);
    // The owner adds a note by hand: the next answer in the project has both, and so does the workspace.
    await appendFile(file, "- Deploys go out on Fridays.\n");
    const id = (
      await request<Workspace>("GET", "/api/workspace")
    ).body.projects.find((item) => item.id === project.id)
      ?.coordinator as number;
    await request("POST", `/api/conversations/${id}/messages`, {
      clientId: randomUUID(),
      text: "show the instructions about notes this project",
    });
    const prompt = await lastAnswer(id, /Deploys go out on Fridays/);
    assert.match(prompt, /The owner likes herons\./);
    const notes =
      (await request<Workspace>("GET", "/api/workspace")).body.notes ?? [];
    assert.deepEqual(
      notes.map((note) => note.text),
      ["The owner likes herons.", "Deploys go out on Fridays."],
    );
    // The first note kept its ID; dropping it rewrites the file without it.
    assert.equal(notes[0]?.id, kept.body.id);
    await request("DELETE", `/api/notes/${kept.body.id}`);
    const after = await readFile(file, "utf8");
    assert.doesNotMatch(after, /herons/);
    assert.match(after, /^- Deploys go out on Fridays\.$/m);
  });
});
