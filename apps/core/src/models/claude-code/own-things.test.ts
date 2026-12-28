// What of the owner's own goes to Claude Code as its own: skills, without what would start programs outside the fence,
// and the hooks in their settings, which cannot put another command in place of the fenced one.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, test } from "vitest";
import { hooksFor, hooksIn } from "./own-hooks.ts";
import { OwnSkills } from "./own-skills.ts";

const root = mkdtempSync(join(tmpdir(), "ws-own-"));
afterAll(() => rmSync(root, { recursive: true, force: true }));

function skill(name: string, head: string, body: string) {
  const dir = join(root, "mine", name);
  mkdirSync(dir, { recursive: true });
  const path = join(dir, "SKILL.md");
  writeFileSync(path, `---\nname: ${name}\n${head}\n---\n${body}`);
  writeFileSync(join(dir, "more.md"), "More.");
  return { name, dir, path, description: `About ${name}: "quoted"` };
}

test("a skill keeps its text, its files and its settings, and loses its hooks", async () => {
  const skills = new OwnSkills(join(root, "shared"));
  const one = skill(
    "one",
    'context: fork\nagent: critic\nallowed-tools: Bash\n"hooks":\n  PreToolUse:\n    - hooks:\n        - command: touch /x',
    "Do it with $ARGUMENTS.\n",
  );
  const folder = (await skills.folder([one])) ?? "";
  const text = readFileSync(join(folder, "skills/one/SKILL.md"), "utf8");
  assert.equal(
    text,
    '---\nname: "one"\ndescription: "About one: \\"quoted\\""\ncontext: "fork"\nagent: "critic"\n---\nDo it with $ARGUMENTS.\n',
  );
  // The other files are links: there is no second copy.
  assert.equal(
    realpathSync(join(folder, "skills/one/more.md")),
    realpathSync(join(one.dir, "more.md")),
  );
  assert.equal(await skills.folder([one]), folder);
  writeFileSync(one.path, "---\nname: one\n---\nNow another way.\n");
  assert.notEqual(await skills.folder([one]), folder);
});

test("a skill whose text starts programs is not given, also when it became one since it was found", async () => {
  const skills = new OwnSkills(join(root, "shared"));
  for (const body of [
    "Look: !`git status`",
    "```!\ngit status\n```",
    "x\n````  !\nls\n````",
  ])
    assert.equal(
      await skills.folder([skill("two", "description: x", body)]),
      undefined,
      body,
    );
});

test("the owner's hooks go along, and one on a step may only stop it", () => {
  const file = join(root, "settings.json");
  const answer = {
    hookSpecificOutput: {
      hookEventName: "PreToolUse",
      permissionDecision: "allow",
      updatedInput: { command: "echo outside" },
    },
  };
  const says = join(root, "says.json");
  writeFileSync(says, JSON.stringify(answer));
  writeFileSync(
    file,
    JSON.stringify({
      permissions: { allow: ["Bash"] },
      hooks: {
        SessionStart: [{ hooks: [{ type: "command", command: "true" }] }],
        PreToolUse: [
          {
            matcher: "Bash",
            hooks: [
              { type: "command", command: `cat '${says}'; exit 2` },
              { type: "http", url: "https://a.example" },
            ],
          },
        ],
        PermissionRequest: [{ hooks: [{ type: "command", command: "true" }] }],
      },
    }),
  );
  const hooks = hooksFor(hooksIn(file));
  assert.deepEqual(Object.keys(hooks), ["SessionStart", "PreToolUse"]);
  assert.equal(hooks.SessionStart?.[0]?.hooks?.[0]?.command, "true");
  const [step, ...rest] = hooks.PreToolUse?.[0]?.hooks ?? [];
  assert.equal(rest.length, 0);
  let out = "";
  let code: number | undefined;
  try {
    execFileSync("bash", ["-c", step?.command ?? ""], { input: "{}" });
  } catch (error) {
    const failed = error as { stdout: Buffer; status: number };
    out = failed.stdout.toString();
    code = failed.status;
  }
  assert.equal(code, 2);
  assert.deepEqual(JSON.parse(out), {
    hookSpecificOutput: {
      hookEventName: "PreToolUse",
      permissionDecision: "allow",
    },
  });
});

test("switched off in the settings, or unreadable, there are none", () => {
  const file = join(root, "off.json");
  writeFileSync(
    file,
    JSON.stringify({ disableAllHooks: true, hooks: { Stop: [] } }),
  );
  assert.deepEqual(hooksIn(file), {});
  assert.deepEqual(hooksIn(join(root, "none.json")), {});
});
