// The global coordinator's folder: made once from what Core kept, read before she answers, edited by her own tool,
// committed on every change; and a project Lead's lead.md, read after its profile.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import type {
  ConversationInfo,
  ConversationSetup,
  Project,
} from "@workstation/protocol";
import { setOperating } from "../profiles/profiles.ts";
import { scriptedCore } from "../testing/scripted-core.ts";
import {
  applyEdit,
  builtinOperating,
  commitFolder,
  coordinatorFile,
  coordinatorFolder,
  editablePath,
  ensureCoordinatorFolder,
  hashOf,
  operatingOutdated,
  parsePersona,
  renderPersona,
} from "./coordinator-files.ts";

const commits = (folder: string): string[] =>
  execFileSync("git", ["-C", folder, "log", "--format=%s"], {
    encoding: "utf8",
  })
    .trim()
    .split("\n");

test("persona.md round-trips her name, instructions and sections", () => {
  const profile = {
    name: "Athena",
    instructions: "Be brief.",
    sections: [{ id: "p1", title: "Projects", text: "Workstation first." }],
  };
  const text = renderPersona(profile);
  assert.match(text, /^---\nname: Athena\n---/);
  assert.deepEqual(parsePersona(text, profile.sections), profile);
  // A new heading becomes a section; text before the first heading is general.
  const edited = parsePersona(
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
  assert.equal(editablePath(root, "persona"), "/w/coordinator/persona.md");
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

test("the folder is made once from what Core kept, and never overwritten", async () => {
  const root = await mkdtemp(join(tmpdir(), "ws-coordinator-"));
  try {
    await writeFile(join(root, "notes.md"), "# Notes\n\n- Old fact.\n");
    const profile = {
      name: "Athena",
      avatar: "Briar",
      color: "default" as const,
      instructions: "Prefer bullets.",
    };
    await ensureCoordinatorFolder(root, { profile });
    assert.match(
      await readFile(coordinatorFile(root, "persona"), "utf8"),
      /## Instructions\n\nPrefer bullets\./,
    );
    assert.equal(
      await readFile(coordinatorFile(root, "operating"), "utf8"),
      builtinOperating(),
    );
    assert.match(
      await readFile(coordinatorFile(root, "notes"), "utf8"),
      /Old fact/,
    );
    assert.equal(await commitFolder(coordinatorFolder(root), "Set up"), true);
    assert.equal(await commitFolder(coordinatorFolder(root), "Nothing"), false);
    await writeFile(
      coordinatorFile(root, "persona"),
      "---\nname: Athena\n---\nMine.\n",
    );
    await ensureCoordinatorFolder(root, {
      profile: { ...profile, instructions: "Other." },
    });
    assert.equal(
      await readFile(coordinatorFile(root, "persona"), "utf8"),
      "---\nname: Athena\n---\nMine.\n",
    );
    assert.equal(await commitFolder(coordinatorFolder(root), "Mine"), true);
    assert.deepEqual(commits(coordinatorFolder(root)), ["Mine", "Set up"]);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("an untouched operating.md follows the built-in one; an edited one waits for the owner", async () => {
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
    assert.equal(
      await ensureCoordinatorFolder(root, { profile }),
      "Set up from what Workstation kept",
    );
    assert.equal(await ensureCoordinatorFolder(root, { profile }), undefined);
    // Made from an older built-in file and never changed: it follows.
    await writeFile(coordinatorFile(root, "operating"), "old");
    await seed("old");
    assert.equal(await operatingOutdated(root), true);
    assert.match(
      (await ensureCoordinatorFolder(root, { profile })) ?? "",
      /follows/,
    );
    assert.equal(
      await readFile(coordinatorFile(root, "operating"), "utf8"),
      builtinOperating(),
    );
    assert.equal(await operatingOutdated(root), false);
    // Changed by the owner: it stays, and the page says the built-in one moved on.
    await writeFile(coordinatorFile(root, "operating"), "mine");
    await seed("old");
    await ensureCoordinatorFolder(root, { profile });
    assert.equal(
      await readFile(coordinatorFile(root, "operating"), "utf8"),
      "mine",
    );
    assert.equal(await operatingOutdated(root), true);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("she reads her files before each answer, edits them herself, and a Lead reads lead.md after its profile", async () => {
  const s = await scriptedCore({ adminMode: "full" });
  try {
    const root = join(s.core.home.root, "user", "Workstation");
    const folder = coordinatorFolder(root);
    const athena = (await s.workspace()).coordinator;
    const setup = async (id: number) =>
      (
        await s.request<ConversationSetup>(
          "GET",
          `/api/conversations/${id}/setup`,
        )
      ).body;

    // The page's fields write persona.md, and the change is committed.
    await s.request("PATCH", "/api/coordinator", {
      instructions: "Answer in haiku.",
    });
    assert.match(
      await readFile(coordinatorFile(root, "persona"), "utf8"),
      /Answer in haiku\./,
    );
    assert.equal(commits(folder)[0], "Changed on her page");

    // An edit in an editor applies from her next answer, and is committed as such.
    await writeFile(
      coordinatorFile(root, "persona"),
      "---\nname: Nova\n---\n\n## Instructions\n\nAnswer in limericks.\n",
    );
    await s.tool(athena, "admin_list", { kind: "projects" });
    const after = await s.workspace();
    assert.equal(after.profile.name, "Nova");
    assert.equal(after.profile.instructions, "Answer in limericks.");
    assert.match((await setup(athena)).instructions, /Answer in limericks\./);
    assert.ok(commits(folder).includes("Edited outside Workstation"));

    // She changes how she works with her own tool; it is in her prompt and in history.
    const changed = await s.tool(athena, "admin_update_coordinator", {
      file: "operating",
      replace: "Do quick looks yourself",
      with: "Do short quick looks yourself",
    });
    assert.equal(changed.isError, false, changed.text);
    assert.match(
      (await setup(athena)).instructions,
      /Do short quick looks yourself/,
    );
    assert.match(commits(folder)[0] ?? "", /changed operating\.md/);
    const outside = await s.tool(athena, "admin_update_coordinator", {
      file: "../projects/x/lead.md",
      write: "no",
    });
    assert.equal(outside.isError, true);
    const topic = await s.tool(athena, "admin_update_coordinator", {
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
    const edited = await s.tool(lead.id, "admin_update_coordinator", {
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
    const refused = await s.tool(lead.id, "admin_update_coordinator", {
      file: "persona",
      write: "x",
    });
    assert.equal(refused.isError, true);
  } finally {
    setOperating(undefined);
    await s.close();
  }
});
