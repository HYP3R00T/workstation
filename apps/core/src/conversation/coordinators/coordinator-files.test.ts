// The global coordinator's folder: made once from what Core kept, read before she answers, edited by her own tool,
// committed on every change; and a project Lead's lead.md, read after its profile.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import {
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type {
  ConversationInfo,
  ConversationSetup,
  Project,
} from "@workstation/protocol";
import { onTestFinished, test } from "vitest";
import { setOperating } from "../../agent/profiles/profiles.ts";
import { scriptedCore } from "../../testing/scripted-core.ts";
import {
  applyEdit,
  builtinOperating,
  coordinatorFile,
  coordinatorFolder,
  editablePath,
  editText,
  ensureCoordinatorFolder,
  hashOf,
  operatingClashed,
  parseRole,
  renderRole,
  writeText,
} from "./coordinator-files.ts";

test("role.md round-trips her name, instructions and sections", () => {
  const profile = {
    name: "Athena",
    instructions: "Be brief.",
    sections: [{ id: "p1", title: "Projects", text: "Workstation first." }],
  };
  const text = renderRole(profile);
  assert.match(text, /^---\nname: Athena\n---/);
  assert.deepEqual(parseRole(text, profile.sections), profile);
  // A new heading becomes a section; text before the first heading is general.
  const edited = parseRole(
    `---\nname: Nova\n---\nHello.\n\n## Instructions\nBe brief.\n\n## Tone\nWarm.\n`,
  );
  assert.equal(edited.name, "Nova");
  assert.equal(edited.instructions, "Hello.\n\nBe brief.");
  assert.deepEqual(edited.sections, [
    { id: "tone", title: "Tone", text: "Warm." },
  ]);
});

test("only her own files can be edited, and a passage must be there once", () => {
  const root = "/w";
  assert.equal(editablePath(root, "role"), "/w/coordinator/role.md");
  assert.equal(
    editablePath(root, "topics/git.md"),
    "/w/coordinator/topics/git.md",
  );
  assert.equal(
    editablePath(root, "topics/git"),
    "/w/coordinator/topics/git.md",
  );
  assert.equal(editablePath(root, "notes"), undefined);
  assert.equal(editablePath(root, "topics/../x"), undefined);
  assert.equal(editablePath(root, "../projects/a/lead.md"), undefined);
  assert.equal(applyEdit("a b a", { replace: "b", with: "c" }), "a c a");
  assert.throws(
    () => applyEdit("a b a", { replace: "a", with: "c" }),
    /more than once/,
  );
  assert.throws(
    () => applyEdit("a", { replace: "z", with: "c" }),
    /not in the file/,
  );
});

test("the folder is made once, never overwritten, and is no git repository of its own", async () => {
  const root = await mkdtemp(join(tmpdir(), "ws-coordinator-"));
  try {
    const profile = {
      name: "Athena",
      avatar: "Briar",
      color: "default" as const,
      instructions: "Prefer bullets.",
    };
    await ensureCoordinatorFolder(root, { profile });
    assert.match(
      await readFile(coordinatorFile(root, "role"), "utf8"),
      /## Instructions\n\nPrefer bullets\./,
    );
    assert.equal(
      await readFile(coordinatorFile(root, "operating"), "utf8"),
      builtinOperating(),
    );
    assert.equal(coordinatorFolder(root), join(root, "coordinator"));
    await writeFile(
      coordinatorFile(root, "role"),
      "---\nname: Athena\n---\nMine.\n",
    );
    await ensureCoordinatorFolder(root, {
      profile: { ...profile, instructions: "Other." },
    });
    assert.equal(
      await readFile(coordinatorFile(root, "role"), "utf8"),
      "---\nname: Athena\n---\nMine.\n",
    );
    assert.equal(existsSync(join(coordinatorFolder(root), ".git")), false);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("a persona.md from before is her role.md now, with what it said", async () => {
  const root = await mkdtemp(join(tmpdir(), "ws-coordinator-"));
  try {
    const mine = "---\nname: Juno\n---\nMine.\n";
    const old = join(coordinatorFolder(root), "persona.md");
    await mkdir(coordinatorFolder(root), { recursive: true });
    await writeFile(old, mine);
    await ensureCoordinatorFolder(root, {
      profile: { name: "Athena", avatar: "Briar", color: "default" },
    });
    assert.equal(await readFile(coordinatorFile(root, "role"), "utf8"), mine);
    assert.equal(existsSync(old), false);
    assert.equal(editablePath(root, "persona"), coordinatorFile(root, "role"));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("an untouched operating.md follows the built-in one; an edited one without a known base keeps its text", async () => {
  const root = await mkdtemp(join(tmpdir(), "ws-coordinator-"));
  const profile = {
    name: "Athena",
    avatar: "Briar",
    color: "default" as const,
  };
  const seed = (text: string) =>
    writeFile(
      join(coordinatorFolder(root), ".workstation.json"),
      JSON.stringify({ operating: hashOf(text) }),
    );
  try {
    await ensureCoordinatorFolder(root, { profile });
    // Made from an older built-in file and never changed: it follows.
    await writeFile(coordinatorFile(root, "operating"), "old");
    await seed("old");
    await ensureCoordinatorFolder(root, { profile });
    assert.equal(
      await readFile(coordinatorFile(root, "operating"), "utf8"),
      builtinOperating(),
    );
    assert.equal(await operatingClashed(root), false);
    // Changed by the owner: the text stays under the new tools, and the page says so until it is edited.
    const mine = "---\nname: athena\non: read\n---\nmine\n";
    await writeFile(coordinatorFile(root, "operating"), mine);
    await seed("old");
    await ensureCoordinatorFolder(root, { profile });
    const now = await readFile(coordinatorFile(root, "operating"), "utf8");
    assert.match(now, /\non: .*write, edit/);
    assert.match(now, /---\nmine\n$/);
    assert.equal(await operatingClashed(root), true);
    await ensureCoordinatorFolder(root, { profile });
    assert.equal(await operatingClashed(root), true);
    await writeFile(coordinatorFile(root, "operating"), `${now}Tidy.\n`);
    assert.equal(await operatingClashed(root), false);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("an edited operating.md takes the built-in file's changes by a three-way merge; a conflict keeps both", async () => {
  const root = await mkdtemp(join(tmpdir(), "ws-coordinator-"));
  const profile = {
    name: "Athena",
    avatar: "Briar",
    color: "default" as const,
  };
  const shipped = builtinOperating();
  const line = "Send back what is not good enough, saying what is missing.";
  assert.ok(shipped.includes(line));
  // The built-in file as it was when operating.md was made: one line differs from today's.
  const base = shipped.replace(line, "Report back when you can.");
  const seedFrom = (text: string) =>
    writeFile(
      join(coordinatorFolder(root), ".workstation.json"),
      JSON.stringify({ operating: hashOf(text), base: text }),
    );
  try {
    await ensureCoordinatorFolder(root, { profile });
    // Her own line added at the end: both her line and the new built-in text stay.
    await writeFile(
      coordinatorFile(root, "operating"),
      `${base}- Her own rule.\n`,
    );
    await seedFrom(base);
    await ensureCoordinatorFolder(root, { profile });
    assert.equal(
      await readFile(coordinatorFile(root, "operating"), "utf8"),
      `${shipped}- Her own rule.\n`,
    );
    assert.equal(await operatingClashed(root), false);
    // The next built-in change merges from the text kept this time.
    const seedText = JSON.parse(
      await readFile(
        join(coordinatorFolder(root), ".workstation.json"),
        "utf8",
      ),
    ) as { base?: string };
    assert.equal(seedText.base, shipped);
    // She changed the very line the built-in file changed, and the tools changed too: both lines stay, with the new tools.
    const older = base.replace(/^on: .*$/m, "on: admin, read");
    await writeFile(
      coordinatorFile(root, "operating"),
      older.replace("Report back when you can.", "Report hourly."),
    );
    await seedFrom(older);
    await ensureCoordinatorFolder(root, { profile });
    const both = await readFile(coordinatorFile(root, "operating"), "utf8");
    assert.ok(both.includes(line) && both.includes("Report hourly."));
    assert.match(both, /^on: .*write, edit/m);
    assert.doesNotMatch(both, /<<<<|>>>>/);
    assert.equal(await operatingClashed(root), true);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("she reads her files before each answer, edits them herself, and a Lead reads lead.md after its profile", async () => {
  const s = await scriptedCore({ adminMode: "full" });
  try {
    const root = s.core.data.root;
    const folder = coordinatorFolder(root);
    const athena = (await s.workspace()).coordinator;
    const setup = async (id: number) =>
      (
        await s.request<ConversationSetup>(
          "GET",
          `/api/conversations/${id}/setup`,
        )
      ).body;

    // The page's fields write role.md.
    await s.request("PATCH", "/api/coordinator", {
      instructions: "Answer in haiku.",
    });
    assert.match(
      await readFile(coordinatorFile(root, "role"), "utf8"),
      /Answer in haiku\./,
    );

    // An edit in an editor applies from her next answer.
    await writeFile(
      coordinatorFile(root, "role"),
      "---\nname: Nova\n---\n\n## Instructions\n\nAnswer in limericks.\n",
    );
    await s.tool(athena, "admin_list", { kind: "projects" });
    const after = await s.workspace();
    assert.equal(after.profile.name, "Nova");
    assert.equal(after.profile.instructions, "Answer in limericks.");
    assert.match((await setup(athena)).instructions, /Answer in limericks\./);

    // She changes how she works with her own tool; it is in her prompt.
    const changed = await s.tool(athena, "admin_self", {
      action: "update",
      file: "operating",
      replace: "Hand off work, and stay free to talk",
      with: "Hand off work, and stay reachable",
    });
    assert.equal(changed.isError, false, changed.text);
    assert.match(
      (await setup(athena)).instructions,
      /Hand off work, and stay reachable/,
    );
    const outside = await s.tool(athena, "admin_self", {
      action: "update",
      file: "../projects/x/lead.md",
      write: "no",
    });
    assert.equal(outside.isError, true);
    const topic = await s.tool(athena, "admin_self", {
      action: "update",
      file: "topics/release",
      write: "# Release\n\nTag on Fridays.",
    });
    assert.equal(topic.isError, false, topic.text);
    assert.match(
      await readFile(join(folder, "topics", "release.md"), "utf8"),
      /Tag on Fridays/,
    );

    // A Lead's lead.md, set on the project page, comes right after its profile.
    await mkdir(join(s.base, "site"));
    const project = (
      await s.request<Project>("POST", "/api/projects", {
        name: "Site",
        folders: [join(s.base, "site")],
      })
    ).body;
    await s.request("PATCH", `/api/projects/${project.id}`, {
      lead: "Ship small changes.",
    });
    assert.equal(
      await readFile(join(root, "projects", "site", "lead.md"), "utf8"),
      "Ship small changes.\n",
    );
    const lead = (
      await s.request<ConversationInfo>(
        "POST",
        `/api/projects/${project.id}/coordinator`,
        {},
      )
    ).body;
    const levels = (await setup(lead.id)).layers.map(
      (layer) => `${layer.level}:${layer.name ?? ""}`,
    );
    assert.equal(
      levels.indexOf("profile:lead"),
      levels.indexOf("profile:coordinator") + 1,
    );
    // The Lead edits its own file; another of the coordinator's it may not.
    const edited = await s.tool(lead.id, "admin_self", {
      action: "update",
      file: "lead",
      replace: "small",
      with: "tiny",
    });
    assert.equal(edited.isError, false, edited.text);
    assert.equal(
      (await s.workspace()).projects.find((item) => item.id === project.id)
        ?.lead,
      "Ship tiny changes.",
    );
    const refused = await s.tool(lead.id, "admin_self", {
      action: "update",
      file: "role",
      write: "x",
    });
    assert.equal(refused.isError, true);
  } finally {
    setOperating(undefined);
    await s.close();
  }
});

test("parallel writes and edits of one file all land", async () => {
  const dir = await mkdtemp(join(tmpdir(), "ws-coordinator-write-"));
  onTestFinished(() => rm(dir, { recursive: true, force: true }));
  const path = join(dir, "operating.md");
  // Whole writes at once: each through its own temporary file, so none finds another's renamed away.
  await Promise.all(["a", "b", "c"].map((text) => writeText(path, text)));
  assert.match(await readFile(path, "utf8"), /^[abc]$/);
  // Passage edits at once: each reads the file the one before it wrote, so none is lost.
  await writeText(path, "one\ntwo\nthree\n");
  await Promise.all(
    ["one", "two", "three"].map((word) =>
      editText(path, (text) =>
        applyEdit(text, { replace: word, with: word.toUpperCase() }),
      ),
    ),
  );
  assert.equal(await readFile(path, "utf8"), "ONE\nTWO\nTHREE\n");
  assert.deepEqual(await readdir(dir), ["operating.md"]);
});
