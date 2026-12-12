// The skills a conversation has loaded so far, from its transcript: the model's `load_skill` calls, and the `$name` and
// `/skill:name` the owner typed (Core puts those skills into the message). First use first, each once. Core stores no
// list of its own; the header only needs to show what the transcript already says.
import type { Item } from "@workstation/protocol";

const SKILL_TOOL = "load_skill";
const MENTION = /(?<![\w$])\$([A-Za-z0-9][A-Za-z0-9._-]*)/g;
const COMMAND = /^\s*\/skill:([A-Za-z0-9._-]+)/;

export function loadedSkills(
  items: readonly Item[],
  known: ReadonlySet<string>,
): string[] {
  const found = new Set<string>();
  for (const item of items) {
    if (item.kind === "user") {
      const command = COMMAND.exec(item.text.text);
      if (command?.[1] !== undefined && known.has(command[1]))
        found.add(command[1]);
      for (const match of item.text.text.matchAll(MENTION)) {
        const name = (match[1] ?? "").replace(/[.-]+$/, "");
        if (known.has(name)) found.add(name);
      }
    } else if (item.kind === "assistant") {
      for (const block of item.blocks) {
        if (block.type !== "toolCall" || block.name !== SKILL_TOOL) continue;
        try {
          const name = (JSON.parse(block.arguments.text) as { name?: unknown })
            .name;
          if (typeof name === "string") found.add(name);
        } catch {
          // A cut or odd argument is not a skill name.
        }
      }
    }
  }
  return [...found];
}
