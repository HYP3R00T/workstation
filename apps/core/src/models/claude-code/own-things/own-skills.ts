// The skills that are on in a conversation, as skills of Claude Code's own: a plugin named `ws` with one folder for
// each, so that `ws:name` runs as Claude Code runs any skill. The folder's files are links, so nothing is there twice.
// Only `SKILL.md` is written anew, because agents can write skills, and two things in one would start programs outside
// the fence: `hooks` in its front matter, which are left out, and commands in its text (`startsPrograms`), for which
// the skill is not given this way at all. The folders are Core's: agents read them and cannot change them.
import { createHash, randomUUID } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { parseFrontmatter } from "../../../base/shared/frontmatter.ts";
import { listOf } from "../../../base/shared/frontmatter-lists.ts";
import { readOpen } from "../../../safety/fence/guard.ts";
import { OWN_SERVER } from "../session/names.ts";
import { startsPrograms } from "./starts-programs.ts";

type Skill = { name: string; dir: string; path: string; description: string };

/** What Claude Code calls one of them. */
export const ownSkillName = (name: string): string => `${OWN_SERVER}:${name}`;
/** And back: a skill's name in Workstation. */
export const plainSkill = (name: string): string =>
  name.startsWith(`${OWN_SERVER}:`) ? name.slice(OWN_SERVER.length + 1) : name;

/** What of the front matter goes along. Not `hooks`, nor `allowed-tools`, which lets commands in the text run. */
const PLAIN = ["argument-hint", "context", "agent", "model", "effort"] as const;
const LISTS = ["arguments", "disallowed-tools"] as const;

function written({ name, description }: Skill, text: string): string {
  const { fields = {}, body = text } = parseFrontmatter(text) ?? {};
  const when = fields.when_to_use ?? fields["when-to-use"];
  const lines = {
    name,
    description,
    ...(when === undefined ? {} : { when_to_use: when }),
    ...Object.fromEntries(
      PLAIN.flatMap((key) => (fields[key] ? [[key, fields[key]]] : [])),
    ),
    ...Object.fromEntries(
      LISTS.flatMap((key) => {
        const list = listOf(fields[key]);
        return list === undefined ? [] : [[key, list]];
      }),
    ),
  };
  return [
    "---",
    // JSON is YAML too, so nothing in a value can begin a field of its own.
    ...Object.entries(lines).map(
      ([key, value]) => `${key}: ${JSON.stringify(value)}`,
    ),
    "---",
    body,
  ].join("\n");
}

export class OwnSkills {
  readonly #root: string;

  /** `root` is a folder agents can read and not change, emptied when Core starts. */
  constructor(root: string) {
    this.#root = join(root, "claude-skills");
  }

  /** The plugin folder with these; undefined for none. Conversations with the same skills share one. */
  async folder(skills: readonly Skill[]): Promise<string | undefined> {
    const all = (
      await Promise.all(
        skills.map(async (skill) => {
          const text = await readOpen(skill.path).catch(() => undefined);
          // It may have changed since it was found.
          if (text === undefined || startsPrograms(text)) return [];
          const beside = readdirSync(skill.dir)
            .filter((name) => name !== "SKILL.md" && name !== ".git")
            .sort();
          return [{ ...skill, text: written(skill, text), beside }];
        }),
      )
    ).flat();
    if (all.length === 0) return undefined;
    const mark = createHash("sha256")
      .update(
        JSON.stringify(
          all.map(({ name, dir, text, beside }) => [name, dir, text, beside]),
        ),
      )
      .digest("hex")
      .slice(0, 24);
    const folder = join(this.#root, mark);
    if (existsSync(folder)) return folder;
    // Made beside it and then moved, so that a Claude Code never starts with half of them.
    const making = join(this.#root, `making-${randomUUID()}`);
    mkdirSync(join(making, ".claude-plugin"), { recursive: true, mode: 0o700 });
    writeFileSync(
      join(making, ".claude-plugin", "plugin.json"),
      JSON.stringify({
        name: OWN_SERVER,
        version: "1.0.0",
        description: "The skills switched on in Workstation",
      }),
    );
    for (const { name, dir, text, beside } of all) {
      const at = join(making, "skills", name);
      mkdirSync(at, { recursive: true, mode: 0o700 });
      writeFileSync(join(at, "SKILL.md"), text, { mode: 0o600 });
      for (const file of beside) symlinkSync(join(dir, file), join(at, file));
    }
    try {
      renameSync(making, folder);
    } catch (error) {
      rmSync(making, { recursive: true, force: true });
      if (!existsSync(folder)) throw error;
    }
    return folder;
  }
}
