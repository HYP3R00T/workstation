// Agent definitions: the named agents Core found on the machine, in the Markdown-with-frontmatter format Claude Code
// and plugins such as egm use. The owner types `#name` to become one (Be); skills and the `agent` tool start one as a
// child (Ask). The design notes are docs/discovery/agents-registry-and-modes.md and
// docs/discovery/agents-personas-and-project-coordinator.md.
import { z } from "zod";

/**
 * Where a definition was found: a project's folders, the owner's own folders, a plugin on the machine, a folder the
 * owner added, or Workstation itself (`builtin`: Athena, the coordinator, the worker and the coding agents).
 */
export const AgentDefScope = z.enum([
  "project",
  "user",
  "plugin",
  "custom",
  "builtin",
]);
export type AgentDefScope = z.infer<typeof AgentDefScope>;

/** The kinds of agent: a worker does a task and answers; a coordinator only starts and merges workers. */
export const AgentDefRole = z.enum(["worker", "coordinator"]);
export type AgentDefRole = z.infer<typeof AgentDefRole>;

/** How an agent runs when the owner types `#name`: `be` becomes the conversation, `ask` runs as a child that reports back. */
export const AgentMode = z.enum(["be", "ask"]);
export type AgentMode = z.infer<typeof AgentMode>;

/** One definition file. */
export const AgentDef = z.object({
  /** Unique name; plugin agents are found under their own frontmatter name. */
  name: z.string(),
  description: z.string(),
  /** The file. */
  path: z.string(),
  /** The folder it was found in. */
  root: z.string(),
  /** Who keeps the root, such as "Workstation", "Claude Code", "egm". */
  label: z.string(),
  scope: AgentDefScope,
  /** Only Workstation's own roots can be edited in the app. */
  editable: z.boolean(),
  role: AgentDefRole,
  /** Tool names the agent is limited to; absent means every tool the caller has. */
  tools: z.array(z.string()).optional(),
  /** Tools (or tool groups) it never has, from `disallowedTools:`. */
  disallowedTools: z.array(z.string()).optional(),
  /** Tools (or tool groups) switched on for it without a switch, from `on:`. */
  on: z.array(z.string()).optional(),
  /** Tools (or tool groups) switched off for it by default, from `off:`; the owner's switch still wins. */
  off: z.array(z.string()).optional(),
  /** `sonnet`, `inherit`, or a full model ID, as written. */
  model: z.string().optional(),
  /** Skills it preloads. */
  skills: z.array(z.string()).optional(),
  /** `be` (the default for `#name`) or `ask`; absent follows the trigger: `#name` is Be, delegation is Ask. */
  mode: AgentMode.optional(),
  /** How it speaks: `concise`, `friendly`, `formal`, or free text used as written. */
  tone: z.string().optional(),
  /** A face seed, as the coordinator's avatar. */
  avatar: z.string().optional(),
  /** A colour name from the project colours; shown in the header. */
  color: z.string().optional(),
  /**
   * Who it may start, from `agents:`: `["all"]` puts every agent found in its prompt, names put those, and absent or
   * `["none"]` puts none (it still starts an agent by a name it is given).
   */
  agents: z.array(z.string()).optional(),
  /** The profile its children run as, from `workers:`. */
  workers: z.string().optional(),
  /** An outside program that does its work in place of a model, from `runs_on:`, such as `claude-code`. */
  runsOn: z.string().optional(),
  /** Backends in the order to try them, from `backends:`. */
  backends: z.array(z.string()).optional(),
  maxTurns: z.number().int().positive().optional(),
  /** Size of the file in bytes. */
  bytes: z.number().int().nonnegative(),
  /** The system prompt: the file's text after its frontmatter. */
  instructions: z.string(),
  /** Tokens its line in the agents list costs, at four characters a token. */
  listingTokens: z.number().int().nonnegative(),
  /** "shadowed": a nearer definition has its name; "problem": it cannot be used, see `problem`. */
  status: z.enum(["ok", "shadowed", "problem"]),
  problem: z.string().optional(),
  shadowedBy: z.string().optional(),
});
export type AgentDef = z.infer<typeof AgentDef>;

/** Where an agent's switch was last set, as for skills. */
export const AgentSource = z.enum([
  "agent",
  "defaults",
  "project",
  "conversation",
]);
export type AgentSource = z.infer<typeof AgentSource>;

/** An agent as one conversation sees it. */
export const AgentState = AgentDef.extend({
  enabled: z.boolean(),
  source: AgentSource,
});
export type AgentState = z.infer<typeof AgentState>;

/** One folder agents are looked for in. */
export const AgentDefRoot = z.object({
  path: z.string(),
  scope: AgentDefScope,
  label: z.string(),
  /** A read-only extra (`.claude/agents`, a plugin's agents) that Advanced can switch off. */
  extra: z.boolean(),
  exists: z.boolean(),
  /** Scanned for agents; the owner can hide any folder, which keeps it listed and counted. */
  active: z.boolean(),
  /** Added by the owner by path, so it can be removed again. */
  custom: z.boolean(),
  count: z.number().int().nonnegative(),
});
export type AgentDefRoot = z.infer<typeof AgentDefRoot>;

/** `GET /api/agent-defs` (optionally `?project=id` for that project's folders too). */
export const AgentDefCatalog = z.object({
  agents: z.array(AgentState),
  roots: z.array(AgentDefRoot),
  /** Switches for new conversations, by agent name. */
  defaults: z.record(z.string(), z.boolean()),
  /** The agent new conversations start as on this machine, by name; absent is none. */
  startAs: z.string().optional(),
  /** How many built-in folders the owner removed, which Restore brings back. */
  removedRoots: z.number().int().nonnegative().optional(),
});
export type AgentDefCatalog = z.infer<typeof AgentDefCatalog>;

/**
 * Switches agents on or off by name; `null` follows the level below again. Sent to `PUT /api/agent-defs/switches`
 * (defaults), `PUT /api/projects/:id/agents` and `PUT /api/conversations/:id/agents`.
 */
export const SetAgents = z.object({
  agents: z.record(z.string(), z.boolean().nullable()),
  /** Only for the defaults: the agent new conversations start as; `null` is none. */
  startAs: z.string().min(1).max(64).nullable().optional(),
});
export type SetAgents = z.infer<typeof SetAgents>;

/**
 * `PUT /api/agent-defs/roots`, as `PUT /api/skills/roots`: `roots` switches a listed folder on or off by path, `add`
 * adds a read-only folder by its absolute path, `remove` forgets an added one.
 */
export const SetAgentRoots = z.object({
  roots: z.record(z.string(), z.boolean()).optional(),
  add: z.string().min(1).optional(),
  /** Takes any folder out of the list: an added one is forgotten, a built-in one is kept out until restored. */
  remove: z.string().min(1).optional(),
  /** Brings back every built-in folder that was removed. */
  restore: z.boolean().optional(),
});
export type SetAgentRoots = z.infer<typeof SetAgentRoots>;

/** `PUT /api/agent-defs`: writes `~/.agents/agents/<name>.md`; its frontmatter must carry the same name. */
export const SaveAgentDef = z.object({
  name: z
    .string()
    .regex(/^[a-z0-9][a-z0-9._-]{0,63}$/i, "Use letters, digits, . _ and -."),
  text: z.string().max(128 * 1024),
});
export type SaveAgentDef = z.infer<typeof SaveAgentDef>;

/** A tool an agent lists that its conversation cannot use: switched off here, or not a tool Workstation has. */
export const AgentToolProblem = z.object({
  name: z.string(),
  problem: z.enum(["off", "unknown"]),
});
export type AgentToolProblem = z.infer<typeof AgentToolProblem>;

/**
 * The agent a conversation is, from `#name`: what the header shows. `GET /api/conversations/:id/agent`. `missing` is
 * set when the agent is no longer found or switched on; the conversation then runs as itself.
 */
export const ActiveAgent = z.object({
  name: z.string(),
  description: z.string(),
  mode: AgentMode,
  avatar: z.string().optional(),
  color: z.string().optional(),
  tone: z.string().optional(),
  /** Skills its file lists, loaded with it. */
  skills: z.array(z.string()).optional(),
  /** Its `model` and whether the conversation can use it: not available shows as missing. */
  model: z.string().optional(),
  modelMissing: z.boolean().optional(),
  /** Tools it lists that this conversation cannot give it. */
  toolProblems: z.array(AgentToolProblem),
  missing: z.boolean().optional(),
});
export type ActiveAgent = z.infer<typeof ActiveAgent>;

/** `PUT /api/conversations/:id/agent`: becomes the named agent, or with `null` drops it (`#` alone). */
export const SetActiveAgent = z.object({ agent: z.string().nullable() });
export type SetActiveAgent = z.infer<typeof SetActiveAgent>;

/** `POST /api/projects/:id/coordinator`: opens (making it the first time) the project's coordinator conversation. */
export const OpenCoordinator = z.object({
  /** An agent whose voice it takes when it is made, by name. */
  persona: z.string().optional(),
});
export type OpenCoordinator = z.infer<typeof OpenCoordinator>;

/** Where delegated work can go: the built-in sub-agent, or a coding agent installed on the machine. */
export const DelegationBackend = z.enum([
  "workstation",
  "claude-code",
  "codex",
  "antigravity",
]);
export type DelegationBackend = z.infer<typeof DelegationBackend>;

/** The owner's order for delegated work, first tried first; a switched-off backend is skipped. */
export const DelegationOrder = z
  .array(z.object({ backend: DelegationBackend, enabled: z.boolean() }))
  .max(8);
export type DelegationOrder = z.infer<typeof DelegationOrder>;

/** `GET /api/delegation`: the order, and what Core knows of each backend now. */
export const DelegationState = z.object({
  order: DelegationOrder,
  backends: z.array(
    z.object({
      backend: DelegationBackend,
      label: z.string(),
      /** Installed here; the built-in one always is. */
      found: z.boolean(),
      /** Out of tokens or not signed in, until this time (ms since the epoch), and why. */
      exhaustedUntil: z.number().optional(),
      reason: z.string().optional(),
    }),
  ),
});
export type DelegationState = z.infer<typeof DelegationState>;

/** `PUT /api/delegation`: replaces the order. Every backend must appear once. */
export const SetDelegationOrder = z.object({ order: DelegationOrder });
export type SetDelegationOrder = z.infer<typeof SetDelegationOrder>;
