// The row Core writes for each answer, what helpers inside Claude Code spent, and the history of what shapes the agents:
// the numbers and names are there, and no word of a conversation and no secret is.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type {
  ConversationInfo,
  Project,
  UsageDay,
  UsageSummary,
} from "@workstation/protocol";
import { test } from "vitest";
import type { AnswerRow } from "../../base/storage/answers.ts";
import { makeBackup } from "../../install/lifecycle/backup.ts";
import { until } from "../../testing/helpers.ts";
import { scriptedCore } from "../../testing/scripted-core.ts";

type Core = Awaited<ReturnType<typeof scriptedCore>>;

/** The rows as the file has them. */
function rows(s: Core): (AnswerRow & { raw: string })[] {
  const db = new DatabaseSync(s.core.home.record, { readOnly: true });
  try {
    return (
      db.prepare("SELECT * FROM answers ORDER BY id").all() as Record<
        string,
        unknown
      >[]
    ).map((row) => ({
      ...(JSON.parse(String(row.more)) as AnswerRow),
      ...(row as unknown as AnswerRow),
      project: (row.project ?? undefined) as string,
      projectName: (row.project_name ?? undefined) as string,
      raw: JSON.stringify(row),
    }));
  } finally {
    db.close();
  }
}

async function ask(s: Core, id: number, text: string): Promise<AnswerRow> {
  const had = rows(s).filter((row) => row.conversation === id).length;
  await s.request("POST", `/api/conversations/${id}/messages`, {
    clientId: randomUUID(),
    text,
  });
  return until(
    async () => rows(s).filter((row) => row.conversation === id)[had],
  );
}

const git = (s: Core, ...args: string[]) =>
  execFileSync("git", ["-C", s.core.home.history, ...args], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
  });
/** Everything the history ever held. */
const past = (s: Core) =>
  existsSync(join(s.core.home.history, ".git", "HEAD"))
    ? git(s, "log", "-p", "--all")
    : "";

async function set(s: Core, change: Record<string, unknown>): Promise<void> {
  const { body } = await s.request<{ revision: string }>(
    "GET",
    "/api/preferences",
  );
  const { status } = await s.request("PATCH", "/api/preferences", {
    revision: body.revision,
    set: change,
  });
  assert.equal(status, 200);
}

test("each answer leaves a row, which outlives its conversation and holds none of its words", async () => {
  const s = await scriptedCore();
  try {
    const garden = join(s.base, "garden");
    await mkdir(garden);
    const { body: project } = await s.request<Project>(
      "POST",
      "/api/projects",
      {
        name: "Garden",
        folders: [garden],
      },
    );
    await s.request("PATCH", `/api/projects/${project.id}`, {
      instructions: "Water it daily.",
    });
    const section = (await s.workspace()).sections.find(
      (item) => item.projectId === project.id,
    );
    const { body: made } = await s.request<ConversationInfo>(
      "POST",
      "/api/conversations",
      { sectionId: section?.id },
    );
    const row = await ask(
      s,
      made.id,
      `call the tool read ${JSON.stringify({ path: "/nowhere/zebra.txt" })}`,
    );
    assert.ok(project.id);
    assert.equal(row.project, project.id);
    assert.equal(row.projectName, "Garden");
    assert.equal(row.role, "plain");
    assert.equal(row.asked, "owner");
    assert.equal(row.outcome, "answered");
    assert.equal(row.version, "source");
    assert.deepEqual(row.tools, { read: { calls: 1, failed: 1 } });
    assert.equal(row.steps, 2);
    assert.ok(row.spent.totalTokens > 0);
    const spentSince = async (at: number) =>
      (
        await s.request<{ tokens: Record<string, number> }>(
          "GET",
          `/api/usage/projects?since=${at}`,
        )
      ).body.tokens;
    assert.deepEqual(await spentSince(row.at), {
      [project.id]: row.spent.totalTokens,
    });
    assert.deepEqual(await spentSince(row.at + 1), {});
    assert.ok((row.ms ?? 0) >= 0 && (row.entries?.[0] ?? 0) > 0);
    assert.equal(row.helpers, undefined);
    assert.doesNotMatch(JSON.stringify(rows(s)), /zebra/);
    // The next one counts for itself.
    const next = await ask(s, made.id, "hello zebra");
    assert.equal(next.steps, 1);
    assert.deepEqual(next.tools, {});
    assert.ok((next.entries?.[0] ?? 0) > (row.entries?.[1] ?? 0));

    // Its instructions are found in the history by the hash the row has.
    const part = row.instructions?.find((item) => item.part === "project");
    assert.ok(part);
    const text = await until(async () => {
      try {
        return git(s, "cat-file", "-p", part.hash);
      } catch {
        return undefined;
      }
    });
    assert.match(text, /Water it daily/);

    await s.request("DELETE", `/api/conversations/${made.id}`);
    assert.equal(rows(s).length, 2);
    const db = new DatabaseSync(s.core.home.record, { readOnly: true });
    const known = db
      .prepare("SELECT * FROM conversations WHERE conversation = ?")
      .get(made.id);
    db.close();
    assert.equal(known?.project_name, "Garden");
    assert.ok(Number(known?.deleted) > 0);
  } finally {
    await s.close();
  }
});

test("the history has notes, texts and settings, and nothing secret", async () => {
  const s = await scriptedCore();
  try {
    const root = s.core.data.root;
    await mkdir(join(root, "skills", "water"), { recursive: true });
    await writeFile(
      join(root, "skills", "water", "SKILL.md"),
      `Water with hunter2-hunter2, or api_key=${"made1up".repeat(3)}.`,
    );
    const outside = join(s.base, "outside.md");
    await writeFile(outside, "behind a link");
    await symlink(outside, join(root, "skills", "water", "link.md"));
    const saved = await s.request("PUT", "/api/secrets/GARDEN", {
      value: "hunter2-hunter2",
    });
    assert.ok(saved.status < 300, String(saved.status));
    await set(s, {
      "openIn.editor": "/home/someone/private/editor",
      "models.background": "scripted/small",
      "workstation.versions": true,
    });
    await until(async () => past(s).includes("scripted/small") || undefined);
    await writeFile(join(root, "skills", "water", "SKILL.md"), "Water less.");
    const id = (await s.workspace()).coordinator ?? 0;
    await ask(s, id, "hello zebra");
    await until(async () => past(s).includes("Water less.") || undefined);

    const all = past(s);
    assert.match(all, /Water with \[secret GARDEN\], or api_key=\[hidden\]/);
    assert.match(all, /"workstation.versions": true/);
    assert.match(all, /instructions\/workstation\.md/);
    assert.doesNotMatch(
      all,
      /hunter2|made1up|private\/editor|behind a link|zebra/,
    );
    // It goes into a backup whole.
    const { home, data } = s.core;
    const into = join(s.base, "backups");
    const file = await makeBackup({ home, data, into });
    assert.match(
      execFileSync("tar", ["-tzf", file], { encoding: "utf8" }),
      /machine\/history\/settings\/machine\.json/,
    );
    // The same again makes no version.
    const count = git(s, "rev-list", "--count", "HEAD");
    await ask(s, id, "hello zebra");
    await new Promise((done) => setTimeout(done, 2500));
    assert.equal(git(s, "rev-list", "--count", "HEAD"), count);
  } finally {
    await s.close();
  }
});

test("what Claude Code's helpers spent counts once, by model, and the day that begins is marked", async () => {
  const folder = await mkdtemp(join(tmpdir(), "ws-helpers-"));
  const account = join(folder, "account");
  const home = join(folder, "machine");
  await mkdir(account);
  await mkdir(join(home, "core"), { recursive: true, mode: 0o700 });
  // Days were counted before.
  await writeFile(
    join(home, "core", "usage-days.json"),
    JSON.stringify({ since: "2026-01-01", days: {} }),
  );
  const s = await scriptedCore({
    home,
    userHome: join(folder, "home"),
    claudeEnv: { CLAUDE_CONFIG_DIR: account },
  });
  const days = async () =>
    (await s.request<{ days: UsageDay[] }>("GET", "/api/usage/days?count=3"))
      .body.days;
  try {
    await set(s, {
      "models.defaultModel": "claude-code/claude-sonnet-5-6",
      "claudeCode.command": join(
        import.meta.dirname,
        "../../testing/fake-claude.ts",
      ),
    });
    const { body: made } = await s.request<ConversationInfo>(
      "POST",
      "/api/conversations",
      {},
    );
    const alone = await ask(s, made.id, "hello");
    assert.equal(alone.helpers, undefined);
    assert.equal(
      (await days()).some((day) => day.helpersFrom),
      false,
    );
    const row = await ask(
      s,
      made.id,
      `NAT Skill ${JSON.stringify({ prompt: 'NAT Bash {"command":"true"}' })}`,
    );
    const haiku = "claude-code/claude-haiku-5-5";
    assert.deepEqual(Object.keys(row.helpers ?? {}), [haiku]);
    const { cost, ...tokens } = row.helpers?.[haiku] ?? { cost: 0 };
    assert.deepEqual(tokens, {
      input: 100,
      output: 20,
      cacheRead: 1000,
      cacheWrite: 200,
      totalTokens: 1320,
    });
    assert.ok(cost > 0);
    assert.equal(row.models[haiku]?.totalTokens, 1320);
    assert.ok(row.spent.totalTokens > 1320);
    // Whose plan paid is known of all of it: the owner's first account has no id.
    assert.deepEqual(
      row.accounts,
      Object.fromEntries(
        Object.entries(row.models).map(([model, { totalTokens }]) => [
          model,
          { "claude-code#": totalTokens },
        ]),
      ),
    );
    // Not again with the next answer.
    assert.equal((await ask(s, made.id, "hello")).helpers, undefined);
    const usage = await s.request<UsageSummary>("GET", "/api/usage");
    assert.equal(usage.body.models[haiku]?.totalTokens, 1320);
    const today = (await days()).at(-1);
    assert.equal(today?.helpersFrom, true);
    assert.equal(today?.models?.[haiku]?.totalTokens, 1320);
  } finally {
    await s.close();
    await rm(folder, { recursive: true, force: true });
  }
});
