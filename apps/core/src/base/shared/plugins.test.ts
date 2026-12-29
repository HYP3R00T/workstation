// What a plugin holds: found in the usual places and where its manifest says, and never outside its folder.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, test } from "vitest";
import { pluginSkills } from "../../agent/skills/scan.ts";
import { resolveSkills, skillText } from "../../agent/skills/skills.ts";
import { partsOf } from "./plugins.ts";

const root = mkdtempSync(join(tmpdir(), "ws-plugins-"));
afterAll(() => rmSync(root, { recursive: true, force: true }));

function plugin(name: string, files: Record<string, unknown>): string {
  for (const [path, text] of Object.entries(files)) {
    const at = join(root, name, path);
    mkdirSync(dirname(at), { recursive: true });
    writeFileSync(at, typeof text === "string" ? text : JSON.stringify(text));
  }
  return join(root, name);
}
const SKILL =
  "---\nname: x\ndescription: Does x.\n---\nRun $" +
  "{CLAUDE_PLUGIN_ROOT}/x.sh\n";

test("the usual places", async () => {
  const folder = plugin("usual", {
    "skills/one/SKILL.md": SKILL,
    "commands/ship.md": "Ship it.",
    "agents/critic.md": "---\nname: critic\ndescription: Judges.\n---\n",
    ".mcp.json": {
      mcpServers: {
        look: { command: "look" },
        later: { type: "http", url: "" },
      },
    },
    "hooks/hooks.json": {
      hooks: { Stop: [{ hooks: [{ type: "command", command: "true" }] }] },
    },
  });
  const parts = await partsOf({ folder });
  assert.deepEqual(parts, {
    skills: [join(folder, "skills/one")],
    commands: [join(folder, "commands/ship.md")],
    agents: [join(folder, "agents/critic.md")],
    servers: { look: { command: "look" } },
    hooks: { Stop: 1 },
  });

  const skills = await pluginSkills([{ id: "usual@shop", folder }]);
  assert.deepEqual(
    skills.map(({ name, status }) => [name, status]),
    [
      ["usual:one", "ok"],
      ["usual:ship", "ok"],
    ],
  );
  const [one] = skills;
  assert.ok(one !== undefined);
  assert.ok((await skillText(one)).includes(`Run ${folder}/x.sh`));
  // On or off as a whole: a switch of its own does nothing.
  assert.deepEqual(
    resolveSkills(
      skills,
      { defaults: { "usual:one": true } },
      { defaults: { "plugin:usual@shop": false } },
    ).map(({ enabled }) => enabled),
    [false, false],
  );
});

test("the manifest's own places, and none outside", async () => {
  const folder = plugin("named", {
    ".claude-plugin/plugin.json": {
      name: "named",
      skills: ["./more", "../usual/skills"],
      commands: "./cmd/go.md",
      mcpServers: { "in-manifest": { url: "https://a.example" } },
    },
    "more/two/SKILL.md": SKILL,
    "cmd/go.md": "Go.",
  });
  const parts = await partsOf({ folder });
  assert.deepEqual(parts.skills, [join(folder, "more/two")]);
  assert.deepEqual(parts.commands, [join(folder, "cmd/go.md")]);
  assert.deepEqual(Object.keys(parts.servers), ["in-manifest"]);
});
