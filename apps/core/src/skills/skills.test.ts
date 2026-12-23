import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";
import type {
  ConversationInfo,
  ConversationSetup,
  Project,
  SkillCatalog,
  SkillFile,
  SkillFileContent,
  Workspace,
} from "@workstation/protocol";
import { type RunningCore, startCore } from "../core.ts";
import { silentLogger } from "../logging/logger.ts";
import {
  allItems,
  assistantText,
  client,
  signIn,
  until,
} from "../testing/helpers.ts";
import { folderFiles } from "./folder-files.ts";
import { parseFrontmatter } from "./frontmatter.ts";
import { scanSkills, skillRoots } from "./scan.ts";
import { resolveSkills, skillsList } from "./skills.ts";

const skill = (name: string, description: string, extra = "") =>
  `---\nname: ${name}\ndescription: ${description}\n${extra}---\n\n# ${name}\n\nDo the ${name} thing.\n`;

async function write(path: string, text: string): Promise<void> {
  await mkdir(join(path, ".."), { recursive: true });
  await writeFile(path, text);
}

describe("skill frontmatter", () => {
  test("reads plain, quoted, folded and literal values, and skips nested maps", () => {
    const parsed = parseFrontmatter(
      [
        "---",
        'name: "quoted"',
        "description: >",
        "  Folded over",
        "  two lines.",
        "metadata:",
        '  version: "1.0.0"',
        "notes: |",
        "  one",
        "  two",
        "disable-model-invocation: true",
        "---",
        "Body",
      ].join("\n"),
    );
    assert.equal(parsed?.fields.name, "quoted");
    assert.equal(parsed?.fields.description, "Folded over two lines.");
    assert.equal(parsed?.fields.notes, "one\ntwo");
    assert.equal(parsed?.fields.metadata, undefined);
    assert.equal(parsed?.fields["disable-model-invocation"], "true");
    assert.equal(parsed?.body, "Body");
    assert.equal(parseFrontmatter("# no frontmatter"), undefined);
  });
});

describe("finding skills", () => {
  let base: string;
  let userHome: string;
  let repo: string;
  let folder: string;

  before(async () => {
    base = await mkdtemp(join(tmpdir(), "workstation-skills-scan-"));
    userHome = join(base, "home");
    repo = join(base, "repo");
    folder = join(repo, "app");
    await mkdir(join(repo, ".git"), { recursive: true });
    await mkdir(folder, { recursive: true });
    // The owner's own skills.
    await write(
      join(userHome, ".agents/skills/humanizer/SKILL.md"),
      skill("humanizer", "Make prose read naturally."),
    );
    await write(
      join(userHome, ".agents/skills/group/nested/SKILL.md"),
      skill("nested", "Found one level down."),
    );
    await write(
      join(userHome, ".agents/skills/broken/SKILL.md"),
      "---\nname: broken\n---\nNo description.\n",
    );
    await write(
      join(userHome, ".agents/skills/manual/SKILL.md"),
      skill("manual", "Only by command.", "disable-model-invocation: true\n"),
    );
    // A link to the same folder from another root counts once.
    await mkdir(join(userHome, ".claude/skills"), { recursive: true });
    await symlink(
      join(userHome, ".agents/skills/humanizer"),
      join(userHome, ".claude/skills/humanizer"),
    );
    // The project's own humanizer, at the repository's root, wins the name.
    await write(
      join(repo, ".agents/skills/humanizer/SKILL.md"),
      skill("humanizer", "The project's own version."),
    );
    // A vendor folder: counted, not used until added.
    await write(
      join(userHome, ".codex/skills/shadcn/SKILL.md"),
      skill("shadcn", "Use shadcn components."),
    );
    await write(join(repo, "AGENTS.md"), "Repository rules.\n");
    await write(join(folder, "CLAUDE.md"), "App rules.\n");
  });

  after(async () => {
    await rm(base, { recursive: true, force: true });
  });

  const scan = async (added: string[] = []) =>
    scanSkills(
      await skillRoots({
        folder,
        userHome,
        workstationHome: join(base, "data"),
        added,
      }),
    );

  test("nearest wins, links count once, problems are reported", async () => {
    const found = await scan();
    const byPath = (part: string) =>
      found.skills.find((item) => item.path.includes(part));
    const project = byPath(join("repo", ".agents"));
    assert.equal(project?.scope, "project");
    assert.equal(project?.status, "ok");
    const user = byPath(join("home", ".agents", "skills", "humanizer"));
    assert.equal(user?.status, "shadowed");
    assert.equal(user?.shadowedBy, project?.path);
    assert.deepEqual(user?.alsoAt, [
      join(userHome, ".claude/skills/humanizer/SKILL.md"),
    ]);
    assert.equal(
      found.skills.filter((item) => item.name === "humanizer").length,
      2,
    );
    assert.equal(byPath("nested")?.status, "ok");
    assert.equal(byPath("broken")?.status, "problem");
    assert.equal(byPath("broken")?.problem, "No description.");
    assert.equal(byPath("manual")?.modelInvocable, false);
    assert.equal(byPath("shadcn"), undefined);
    const codex = found.roots.find((root) => root.label === "Codex");
    assert.equal(codex?.active, false);
    assert.equal(codex?.count, 1);
  });

  test("an added vendor folder's skills join last", async () => {
    const found = await scan([join(userHome, ".codex/skills")]);
    const shadcn = found.skills.find((item) => item.name === "shadcn");
    assert.equal(shadcn?.scope, "other");
    assert.equal(shadcn?.status, "ok");
  });

  test("switches resolve by level, and the list keeps to its budget", async () => {
    const found = await scan();
    const resolved = resolveSkills(found.skills, {
      defaults: { nested: false },
      conversation: { nested: true, manual: true },
    });
    const state = (name: string) =>
      resolved.find((item) => item.name === name && item.status === "ok");
    assert.equal(state("humanizer")?.enabled, true);
    assert.equal(state("humanizer")?.source, "skill");
    assert.equal(state("nested")?.source, "conversation");
    const listed = skillsList(resolved, 200_000);
    assert.match(listed.text ?? "", /- humanizer: The project's own version/);
    assert.doesNotMatch(listed.text ?? "", /manual/);
    assert.doesNotMatch(listed.text ?? "", /Make prose/);
    // However many there are, the list stays short: the nearest have a line, more a name, and the rest are counted.
    const [one] = resolved.filter((item) => item.status === "ok");
    assert.ok(one);
    const many = Array.from({ length: 400 }, (_, at) => ({
      ...one,
      enabled: true,
      modelInvocable: true,
      name: `skill-${at}`,
      description: "What it is for, and when to use it. ".repeat(4),
    }));
    const short = skillsList(many);
    assert.ok((short.text ?? "").length < 6_500, `${short.text?.length}`);
    assert.match(short.text ?? "", /- skill-0: What it is for/);
    assert.match(
      short.text ?? "",
      /\d+ more skills: skill-\d+, .* and \d+ others\. Find the one for a job with `abilities`/,
    );
    assert.equal(short.dropped.at(-1), "skill-399");
  });

  test("folder files come from the folder up to the repository's root, broadest first", async () => {
    const files = await folderFiles(folder, userHome);
    assert.deepEqual(
      files.map((file) => file.path),
      [join(repo, "AGENTS.md"), join(folder, "CLAUDE.md")],
    );
  });
});

describe("skills in a conversation", () => {
  let base: string;
  let folder: string;
  let core: RunningCore;
  let cookie: string;
  let conversation: ConversationInfo;
  let project: Project;
  const opened: string[] = [];

  const request = client(() => ({ url: core.url, cookie }));
  const answers = async (id: number) =>
    (await allItems(core.url, cookie, 50, id)).filter(
      (item) => item.kind === "assistant",
    );
  const ask = async (id: number, text: string, done: RegExp) => {
    await request("POST", `/api/conversations/${id}/messages`, {
      clientId: randomUUID(),
      text,
    });
    return until(
      async () => {
        const last = (await answers(id)).at(-1);
        const said = last === undefined ? "" : assistantText(last);
        return done.test(said) ? said : undefined;
      },
      20_000,
      "an answer",
    );
  };

  before(async () => {
    base = await mkdtemp(join(tmpdir(), "workstation-skills-core-"));
    const userHome = join(base, "home");
    folder = join(base, "site");
    await mkdir(join(folder, ".git"), { recursive: true });
    await write(
      join(userHome, ".agents/skills/humanizer/SKILL.md"),
      skill("humanizer", "Make prose read naturally."),
    );
    await write(join(folder, "AGENTS.md"), "Always say heron.\n");
    core = await startCore({
      scripted: true,
      home: join(base, "data"),
      port: 0,
      stubTokensPerSecond: 0,
      stubToolLineDelayMs: 0,
      log: silentLogger,
      picker: null,
      opener: {
        name: "test",
        open: async (path) => {
          opened.push(path);
        },
      },
      userHome,
    });
    cookie = await signIn(core.url, core.home.token);
    project = (
      await request<Project>("POST", "/api/projects", {
        name: "Site",
        folders: [folder],
      })
    ).body;
    const workspace = (await request<Workspace>("GET", "/api/workspace")).body;
    const section = workspace.sections.find(
      (item) => item.projectId === project.id,
    );
    conversation = (
      await request<ConversationInfo>("POST", "/api/conversations", {
        sectionId: section?.id,
        title: "Skills",
      })
    ).body;
    // The skills list is offered with `read`, which is how the model loads a skill.
    await request("PUT", `/api/conversations/${conversation.id}/tools`, {
      tools: { read: true },
    });
  });

  after(async () => {
    await core.close();
    await rm(base, { recursive: true, force: true });
  });

  test("the setup lists skills and folder files, and counts them", async () => {
    const setup = (
      await request<ConversationSetup>(
        "GET",
        `/api/conversations/${conversation.id}/setup`,
      )
    ).body;
    assert.equal(setup.skills?.[0]?.name, "humanizer");
    assert.equal(setup.skills?.[0]?.enabled, true);
    assert.equal(setup.folderFiles?.[0]?.path, join(folder, "AGENTS.md"));
    assert.ok((setup.context.parts.skills ?? 0) > 0);
    assert.ok((setup.context.parts.folderFiles ?? 0) > 0);
  });

  test("the model gets the list, with each skill's path, and the folder file", async () => {
    const prompt = await ask(conversation.id, "show the system prompt", /./);
    assert.match(prompt, /humanizer: Make prose read naturally/);
    assert.match(prompt, /SKILL\.md/);
    assert.match(prompt, /Always say heron/);
  });

  test("a switch at the conversation turns a skill off, and null goes back", async () => {
    const off = await request<ConversationSetup>(
      "PUT",
      `/api/conversations/${conversation.id}/skills`,
      { skills: { humanizer: false } },
    );
    assert.equal(off.body.skills?.[0]?.enabled, false);
    assert.equal(off.body.skills?.[0]?.source, "conversation");
    const hidden = await ask(conversation.id, "show the system prompt", /./);
    assert.doesNotMatch(hidden, /humanizer: Make prose read naturally/);
    const back = await request<ConversationSetup>(
      "PUT",
      `/api/conversations/${conversation.id}/skills`,
      { skills: { humanizer: null } },
    );
    assert.equal(back.body.skills?.[0]?.enabled, true);
  });

  test("/skill:name puts the skill into the message; the owner still sees what they typed", async () => {
    const said = await ask(
      conversation.id,
      "/skill:humanizer short please",
      /Short answer/,
    );
    assert.match(said, /<skill name="humanizer"/);
    const items = await allItems(core.url, cookie, 50, conversation.id);
    const mine = items.filter((item) => item.kind === "user").at(-1);
    assert.equal(
      mine?.kind === "user" ? mine.text.text : "",
      "/skill:humanizer short please",
    );
    const missing = await request(
      "POST",
      `/api/conversations/${conversation.id}/messages`,
      { clientId: randomUUID(), text: "/skill:nothing" },
    );
    assert.equal(missing.status, 404);
  });

  test("$name anywhere in the message puts the skill in; a $ that names no skill is left alone", async () => {
    const said = await ask(
      conversation.id,
      "short please, with $humanizer thanks",
      /Short answer/,
    );
    assert.match(said, /<skill name="humanizer"/);
    const items = await allItems(core.url, cookie, 50, conversation.id);
    const mine = items.filter((item) => item.kind === "user").at(-1);
    assert.equal(
      mine?.kind === "user" ? mine.text.text : "",
      "short please, with $humanizer thanks",
    );
    const price = await request(
      "POST",
      `/api/conversations/${conversation.id}/messages`,
      { clientId: randomUUID(), text: "it costs $5 and $nothing" },
    );
    assert.equal(price.status, 200);
  });

  test("the catalog, defaults, vendor folders and the read-only file view", async () => {
    const catalog = (await request<SkillCatalog>("GET", "/api/skills")).body;
    assert.ok(catalog.skills.some((item) => item.name === "humanizer"));
    const changed = (
      await request<SkillCatalog>("PUT", "/api/skills", {
        skills: { humanizer: false },
      })
    ).body;
    assert.deepEqual(changed.defaults, { humanizer: false });
    const codex = catalog.roots.find((root) => root.label === "Codex");
    assert.ok(codex !== undefined);
    const added = await request<SkillCatalog>("PUT", "/api/skills/roots", {
      roots: { [codex.path]: true },
    });
    assert.equal(added.status, 200);
    assert.equal(
      added.body.roots.find((root) => root.label === "Codex")?.active,
      true,
    );
    const refused = await request("PUT", "/api/skills/roots", {
      roots: { "/etc": true },
    });
    assert.equal(refused.status, 404);
    const path = catalog.skills[0]?.path ?? "";
    const file = await request<SkillFile>(
      "GET",
      `/api/skills/file?path=${encodeURIComponent(path)}`,
    );
    assert.match(file.body.text, /Do the humanizer thing/);
    assert.deepEqual(file.body.files, ["SKILL.md"]);
    const outside = await request(
      "GET",
      `/api/skills/file?path=${encodeURIComponent(join(folder, "AGENTS.md"))}`,
    );
    assert.equal(outside.status, 404);
  });

  test("skill folders added by path, hidden and removed; any file of a skill shown; the folder opened", async () => {
    const extra = join(base, "my-skills");
    await write(
      join(extra, "drafting/SKILL.md"),
      skill("drafting", "Draft things."),
    );
    await write(join(extra, "drafting/references/guide.md"), "# Guide\n");
    await write(join(extra, "drafting/scripts/run.sh"), "echo hi\n");
    await writeFile(join(extra, "drafting/blob.bin"), Buffer.from([1, 0, 2]));
    const notFolder = await request("PUT", "/api/skills/roots", {
      add: join(base, "nowhere"),
    });
    assert.equal(notFolder.status, 400);
    const added = (
      await request<SkillCatalog>("PUT", "/api/skills/roots", { add: extra })
    ).body;
    const root = added.roots.find((item) => item.path === extra);
    assert.equal(root?.scope, "custom");
    assert.equal(root?.active, true);
    const drafting = added.skills.find((item) => item.name === "drafting");
    assert.equal(drafting?.scope, "custom");
    const again = await request("PUT", "/api/skills/roots", { add: extra });
    assert.equal(again.status, 409);

    const path = drafting?.path ?? "";
    const q = `path=${encodeURIComponent(path)}`;
    const file = (await request<SkillFile>("GET", `/api/skills/file?${q}`))
      .body;
    assert.equal(file.description, "Draft things.");
    assert.deepEqual(file.files, [
      "blob.bin",
      "references/guide.md",
      "scripts/run.sh",
      "SKILL.md",
    ]);
    const guide = (
      await request<SkillFileContent>(
        "GET",
        `/api/skills/file?${q}&file=references/guide.md`,
      )
    ).body;
    assert.equal(guide.kind, "text");
    assert.equal(guide.text, "# Guide\n");
    const blob = (
      await request<SkillFileContent>(
        "GET",
        `/api/skills/file?${q}&file=blob.bin`,
      )
    ).body;
    assert.equal(blob.kind, "binary");
    for (const outside of [
      "../../home/.agents/skills/humanizer/SKILL.md",
      "/etc/hostname",
    ]) {
      const refused = await request(
        "GET",
        `/api/skills/file?${q}&file=${encodeURIComponent(outside)}`,
      );
      assert.equal(refused.status, 404, outside);
    }

    assert.equal(
      (await request("POST", "/api/skills/open", { path })).status,
      200,
    );
    assert.equal(
      (
        await request("POST", "/api/skills/open", {
          path,
          file: "scripts/run.sh",
        })
      ).status,
      200,
    );
    assert.deepEqual(opened, [
      join(extra, "drafting"),
      join(extra, "drafting/scripts/run.sh"),
    ]);
    const elsewhere = await request("POST", "/api/skills/open", {
      path: "/etc/hostname",
    });
    assert.equal(elsewhere.status, 404);

    const hidden = (
      await request<SkillCatalog>("PUT", "/api/skills/roots", {
        roots: { [extra]: false },
      })
    ).body;
    assert.equal(
      hidden.roots.find((item) => item.path === extra)?.active,
      false,
    );
    assert.ok(!hidden.skills.some((item) => item.name === "drafting"));
    const agents = hidden.roots.find((item) => item.label === "Agents");
    const hiddenAgents = (
      await request<SkillCatalog>("PUT", "/api/skills/roots", {
        roots: { [agents?.path ?? ""]: false },
      })
    ).body;
    assert.ok(!hiddenAgents.skills.some((item) => item.name === "humanizer"));
    await request("PUT", "/api/skills/roots", {
      roots: { [agents?.path ?? ""]: true },
    });
    const removed = (
      await request<SkillCatalog>("PUT", "/api/skills/roots", { remove: extra })
    ).body;
    assert.ok(!removed.roots.some((item) => item.path === extra));
    assert.ok(removed.skills.some((item) => item.name === "humanizer"));
  });
});

test("a root's skills are grouped by who keeps it", async () => {
  const { groupOf } = await import("./scan.ts");
  assert.equal(
    groupOf({ label: "Project .claude", scope: "project" }),
    "project",
  );
  assert.equal(groupOf({ label: "Workstation", scope: "user" }), "agnostic");
  assert.equal(groupOf({ label: "Agents", scope: "user" }), "agnostic");
  assert.equal(groupOf({ label: "Claude Code", scope: "user" }), "claude");
  assert.equal(groupOf({ label: "Claude synced", scope: "other" }), "claude");
  assert.equal(groupOf({ label: "Gemini", scope: "other" }), "gemini");
  assert.equal(groupOf({ label: "x", scope: "custom" }), "custom");
});
