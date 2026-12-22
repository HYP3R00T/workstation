// Skills and folder instruction files: what Core found on the machine, and the switches that turn skills on and off.
// The design note is docs/designs/agents.md
import { z } from "zod";
import { AbilityCard } from "./ability.ts";

/**
 * Where a skill was found: a project's folders, the owner's own folders, a folder the owner added by path, or a vendor's
 * folder the owner switched on.
 */
export const SkillScope = z.enum([
  "project",
  "user",
  "custom",
  "studio",
  "other",
]);
export type SkillScope = z.infer<typeof SkillScope>;

/**
 * Who a skill belongs to, which is how the lists group them: the project's own, ones any agent can use (Workstation's
 * folder and `.agents`), one agent's own folders, or a folder the owner added.
 */
export const SkillGroup = z.enum([
  "project",
  "agnostic",
  "claude",
  "codex",
  "gemini",
  "pi",
  "hermes",
  "studio",
  "custom",
]);
export type SkillGroup = z.infer<typeof SkillGroup>;

/** The groups in the order they are listed, with their names. */
export const SKILL_GROUPS: readonly { id: SkillGroup; title: string }[] = [
  { id: "project", title: "This project" },
  { id: "agnostic", title: "Shared (.agents)" },
  { id: "claude", title: "Claude Code" },
  { id: "codex", title: "Codex" },
  { id: "gemini", title: "Gemini" },
  { id: "pi", title: "Pi" },
  { id: "hermes", title: "Hermes" },
  { id: "studio", title: "Studios" },
  { id: "custom", title: "Added folders" },
];

/** One folder skills are looked for in. */
export const SkillRoot = z.object({
  path: z.string(),
  scope: SkillScope,
  group: SkillGroup,
  /** Who keeps it, such as "Agents", "Claude Code", "Codex". */
  label: z.string(),
  /** Scanned for skills. Project, user and custom roots are unless the owner hid them; other roots once switched on. */
  active: z.boolean(),
  /** The folder exists. */
  exists: z.boolean(),
  /** Skills found in it, counted also while it is not active. */
  count: z.number().int().nonnegative(),
});
export type SkillRoot = z.infer<typeof SkillRoot>;

/** One skill: a folder with a `SKILL.md`. */
export const SkillInfo = z.object({
  name: z.string(),
  description: z.string(),
  /** The `SKILL.md` file. */
  path: z.string(),
  /** The root it was found in. */
  root: z.string(),
  scope: SkillScope,
  group: SkillGroup,
  /** The name of the studio that brought it. */
  studio: z.string().optional(),
  /** Size of `SKILL.md` in bytes. */
  bytes: z.number().int().nonnegative(),
  /** Tokens its line in the skills list costs, estimated at four characters a token. */
  listingTokens: z.number().int().nonnegative(),
  /** False when its frontmatter says `disable-model-invocation`: never listed, reachable with `/skill:name`. */
  modelInvocable: z.boolean(),
  /** "shadowed": a nearer skill has its name; "problem": it cannot be used, see `problem`. */
  status: z.enum(["ok", "shadowed", "problem"]),
  problem: z.string().optional(),
  /** `context: fork` in its frontmatter: it runs as a subagent's task. `agent` names which agent plays it. */
  fork: z.boolean().optional(),
  /** `when-to-use`, `when-not-to-use` and `goes-with` in its frontmatter. */
  card: AbilityCard.optional(),
  agent: z.string().optional(),
  /**
   * `enable-tool-groups` in its frontmatter: ids of tool groups it needs. Using the skill by `$name` or `/skill:name` in
   * a message switches them on for that conversation.
   */
  enableToolGroups: z.array(z.string()).optional(),
  /** The `SKILL.md` of the skill that wins its name. */
  shadowedBy: z.string().optional(),
  /** Other paths that lead to the same folder, such as links in other roots. */
  alsoAt: z.array(z.string()).optional(),
});
export type SkillInfo = z.infer<typeof SkillInfo>;

/** Where a skill's switch was last set, as for tools. */
export const SkillSource = z.enum([
  "skill",
  "defaults",
  "project",
  "conversation",
]);
export type SkillSource = z.infer<typeof SkillSource>;

/** A skill as one conversation sees it. */
export const SkillState = SkillInfo.extend({
  enabled: z.boolean(),
  source: SkillSource,
  /** Switched on but left out of the list to keep it within its budget. */
  dropped: z.boolean().optional(),
});
export type SkillState = z.infer<typeof SkillState>;

/** `GET /api/skills` (optionally `?project=id` for that project's folders too). */
export const SkillCatalog = z.object({
  skills: z.array(SkillState),
  roots: z.array(SkillRoot),
  /** Switches for new conversations, by skill name. */
  defaults: z.record(z.string(), z.boolean()),
  /** How many built-in folders the owner removed, which Restore brings back. */
  removedRoots: z.number().int().nonnegative().optional(),
});
export type SkillCatalog = z.infer<typeof SkillCatalog>;

/**
 * Switches skills on or off by name; `null` follows the level below again. Sent to `PUT /api/skills` (defaults),
 * `PUT /api/projects/:id/skills` and `PUT /api/conversations/:id/skills`.
 */
export const SetSkills = z.object({
  skills: z.record(z.string(), z.boolean().nullable()),
});
export type SetSkills = z.infer<typeof SetSkills>;

/**
 * `PUT /api/skills/roots`. `roots` switches listed roots on (`true`) or off (`false`) by path: a vendor root is used only
 * while on, any other root is hidden while off. `add` adds a folder by its absolute path as a custom root; `remove`
 * forgets a custom root.
 */
export const SetSkillRoots = z.object({
  roots: z.record(z.string(), z.boolean()).optional(),
  add: z.string().min(1).optional(),
  /** Takes any folder out of the list: an added one is forgotten, a built-in one is kept out until restored. */
  remove: z.string().min(1).optional(),
  /** Brings back every built-in folder that was removed. */
  restore: z.boolean().optional(),
});
export type SetSkillRoots = z.infer<typeof SetSkillRoots>;

/** `GET /api/skills/file?path=`: a found skill's `SKILL.md`, whole, and the files beside it. */
export const SkillFile = z.object({
  name: z.string(),
  /** The whole description from its frontmatter. */
  description: z.string(),
  card: AbilityCard.optional(),
  path: z.string(),
  /** The skill's folder. */
  dir: z.string(),
  text: z.string(),
  /** Every file in the folder, relative to it, `/`-separated. */
  files: z.array(z.string()),
});
export type SkillFile = z.infer<typeof SkillFile>;

/** `GET /api/skills/file?path=&file=`: one file of a found skill, read-only. */
export const SkillFileContent = z.object({
  file: z.string(),
  bytes: z.number().int().nonnegative(),
  /** "text" carries `text`; "image" carries `dataUrl`; "binary" and "large" carry neither. */
  kind: z.enum(["text", "image", "binary", "large"]),
  text: z.string().optional(),
  dataUrl: z.string().optional(),
});
export type SkillFileContent = z.infer<typeof SkillFileContent>;

/** `POST /api/skills/open`: shows a found skill's folder, or one file in it, in the computer's file manager. */
export const OpenSkillPath = z.object({
  path: z.string(),
  file: z.string().optional(),
});
export type OpenSkillPath = z.infer<typeof OpenSkillPath>;

/** An instruction file found in a conversation's folder or above it, up to the repository's root: `AGENTS.md` or `CLAUDE.md`. */
export const FolderFile = z.object({
  path: z.string(),
  text: z.string(),
  tokens: z.number().int().nonnegative(),
});
export type FolderFile = z.infer<typeof FolderFile>;
