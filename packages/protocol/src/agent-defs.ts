// Agent definitions: the named sub-agents Core found on the machine, in the Markdown-with-frontmatter format Claude Code
// and plugins such as egm use. Skills and the `subagent` tool name them. The design note is
// docs/discovery/agents-personas-and-project-coordinator.md.
import { z } from "zod";

/** Where a definition was found: a project's folders, the owner's own folders, or a plugin on the machine. */
export const AgentDefScope = z.enum(["project", "user", "plugin"]);
export type AgentDefScope = z.infer<typeof AgentDefScope>;

/** The kinds of agent: a worker does a task and answers; a coordinator only starts and merges workers. */
export const AgentDefRole = z.enum(["worker", "coordinator"]);
export type AgentDefRole = z.infer<typeof AgentDefRole>;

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
  /** `sonnet`, `inherit`, or a full model ID, as written. */
  model: z.string().optional(),
  /** Skills it preloads. */
  skills: z.array(z.string()).optional(),
  /** The persona it speaks as, by name. */
  persona: z.string().optional(),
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

/** One folder agents are looked for in. */
export const AgentDefRoot = z.object({
  path: z.string(),
  scope: AgentDefScope,
  label: z.string(),
  exists: z.boolean(),
  count: z.number().int().nonnegative(),
});
export type AgentDefRoot = z.infer<typeof AgentDefRoot>;

/** `GET /api/agent-defs` (optionally `?project=id` for that project's folders too). */
export const AgentDefCatalog = z.object({
  agents: z.array(AgentDef),
  roots: z.array(AgentDefRoot),
});
export type AgentDefCatalog = z.infer<typeof AgentDefCatalog>;

/** `PUT /api/agent-defs`: writes `<Workstation home>/agents/<name>.md`; its frontmatter must carry the same name. */
export const SaveAgentDef = z.object({
  name: z
    .string()
    .regex(/^[a-z0-9][a-z0-9._-]{0,63}$/i, "Use letters, digits, . _ and -."),
  text: z.string().max(128 * 1024),
});
export type SaveAgentDef = z.infer<typeof SaveAgentDef>;

/**
 * A persona: who an agent speaks as and how. A file `<name>.md` in a `personas` folder; the body is its voice
 * instructions. Agents name one with `persona:`, and a persona can be applied to the global coordinator.
 */
export const PersonaDef = z.object({
  name: z.string(),
  description: z.string(),
  /** A face seed, as the coordinator's avatar. */
  avatar: z.string().optional(),
  color: z.string().optional(),
  /** `concise`, `friendly` or `formal`, as for the coordinator. */
  tone: z.string().optional(),
  /** What the persona says about itself and its voice: the file's text after its frontmatter. */
  instructions: z.string(),
  path: z.string(),
  scope: z.enum(["project", "user"]),
  editable: z.boolean(),
  status: z.enum(["ok", "shadowed", "problem"]),
  problem: z.string().optional(),
  shadowedBy: z.string().optional(),
});
export type PersonaDef = z.infer<typeof PersonaDef>;

/** `GET /api/personas` (optionally `?project=id`). */
export const PersonaCatalog = z.object({ personas: z.array(PersonaDef) });
export type PersonaCatalog = z.infer<typeof PersonaCatalog>;

/** `PUT /api/personas`, like `SaveAgentDef`, into `<Workstation home>/personas/`. */
export const SavePersona = SaveAgentDef;
export type SavePersona = SaveAgentDef;

/** `POST /api/projects/:id/coordinator`: opens (making it the first time) the project's coordinator conversation. */
export const OpenCoordinator = z.object({
  /** A persona to give it when it is made. */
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
