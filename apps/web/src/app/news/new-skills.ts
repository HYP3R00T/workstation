// Which skills other programs added since this browser last looked, and what to say of them.
import type { SkillCatalog } from "@workstation/protocol";

/** Folders in the home folder that several programs write skills to. The owner's own skills are elsewhere. */
const SHARED = ["Agents", "Claude Code", "Pi"];
const MOST_NAMED = 3;

/** Every skill in the shared folders, and those of them that agents see. */
export function sharedSkills({ skills, roots }: SkillCatalog): {
  all: string[];
  seen: string[];
} {
  const shared = new Set(
    roots
      .filter(({ scope, label }) => scope === "user" && SHARED.includes(label))
      .map(({ path }) => path),
  );
  const found = skills.filter(({ root }) => shared.has(root));
  const names = (of: typeof found) => [...new Set(of.map(({ name }) => name))];
  return {
    all: names(found),
    seen: names(
      found.filter(({ enabled, status }) => enabled && status === "ok"),
    ),
  };
}

export function newSkillsText(names: readonly string[]): {
  title: string;
  text: string;
} {
  const one = names.length === 1;
  const named = names.slice(0, MOST_NAMED);
  const more = names.length - named.length;
  const last = more > 0 ? `${more} more` : named.pop();
  const all = named.length === 0 ? last : `${named.join(", ")} and ${last}`;
  return {
    title: one ? "New skill" : `${names.length} new skills`,
    text: `${all} ${one ? "was" : "were"} added on this computer. Agents here can use ${one ? "it" : "them"} now.`,
  };
}
