// What the installed Claude Code brings to conversations, at two levels: this computer, for every project, and one
// project, with a sign-in of its own. `GET /api/connections?project=`. Never a key: only names, sources and states.
import { z } from "zod";

export const ConnectionLevel = z.enum(["computer", "project"]);
export type ConnectionLevel = z.infer<typeof ConnectionLevel>;

/** On or off here: the project's own switch where it has one, else the computer's. */
const Switched = z.object({
  /** What its switch is called: `PUT /api/connections/switch`. */
  key: z.string(),
  computer: z.boolean(),
  project: z.boolean().optional(),
});

export const Connection = Switched.extend({
  /** Claude Code's name for it. */
  name: z.string(),
  label: z.string(),
  level: ConnectionLevel,
  /** Where it was added: Claude Code, the Claude account, or a plugin. */
  from: z.string(),
  state: z.enum(["ready", "sign-in", "starting", "failed"]),
  /** It was ready before: one that needs a sign-in now has lost it. */
  wasReady: z.boolean(),
  problem: z.string().optional(),
  /** The project's own for the same service, which is used there in its place. */
  replacedBy: z.string().optional(),
  tools: z.array(z.string()),
  /** Added with `claude mcp add`, so it can be taken away the same way. */
  removable: z.boolean(),
});
export type Connection = z.infer<typeof Connection>;

export const ClaudePlugin = Switched.extend({
  /** As name@marketplace. */
  id: z.string(),
  label: z.string(),
  from: z.string(),
});
export type ClaudePlugin = z.infer<typeof ClaudePlugin>;

export const Connections = z.object({
  connections: z.array(Connection),
  plugins: z.array(ClaudePlugin),
  /** Claude Code still finds out: more can come, those of the Claude account last. */
  looking: z.boolean(),
});
export type Connections = z.infer<typeof Connections>;

/** What a plugin holds, by name. */
export const PluginInfo = ClaudePlugin.extend({
  skills: z.array(z.string()),
  agents: z.array(z.string()),
  servers: z.array(z.string()),
  /** The moments its hooks act at, with how many there are at each. */
  hooks: z.record(z.string(), z.number()),
});
export type PluginInfo = z.infer<typeof PluginInfo>;

/** One hook in the settings of the owner's own Claude Code. */
export const ClaudeHook = z.object({
  /** Claude Code's name for the moment. */
  event: z.string(),
  /** The tools it is for; all without one. */
  matcher: z.string().optional(),
  /** The command, or what else it runs. */
  runs: z.string(),
  /** It also runs in Workstation's conversations. */
  here: z.boolean(),
});
export type ClaudeHook = z.infer<typeof ClaudeHook>;

/** `GET /api/plugins?project=`: read from the files, so nothing is started for it. */
export const PluginList = z.object({
  plugins: z.array(PluginInfo),
  hooks: z.array(ClaudeHook),
});
export type PluginList = z.infer<typeof PluginList>;

/** `POST /api/connections/check`: what a pasted command would do. Nothing runs. */
export const CheckConnection = z.object({
  command: z.string().trim().min(1).max(8000),
  /** The project it is for; this computer without one. */
  project: z.string().optional(),
});
export type CheckConnection = z.infer<typeof CheckConnection>;

export const CheckedConnection = z.object({
  kind: z.enum(["server", "plugin", "marketplace"]),
  /** The name it gets, which is the project's own at that level. */
  name: z.string(),
  from: z.string(),
  /** It is a program on this computer, not an address. */
  program: z.boolean(),
  /** The command as it runs, with keys hidden. */
  shown: z.string(),
  /** It asks for the secret of an app registered with the service. */
  needsSecret: z.boolean(),
});
export type CheckedConnection = z.infer<typeof CheckedConnection>;

/** `POST /api/connections`: the owner's yes to run it. */
export const AddConnection = CheckConnection.extend({
  secret: z.string().trim().min(1).max(2000).optional(),
});
export type AddConnection = z.infer<typeof AddConnection>;

/** `POST /api/connections/sign-in`, answered with the page where the owner signs in. */
export const SignInConnection = z.object({
  name: z.string().min(1).max(200),
  project: z.string().optional(),
});
export type SignInConnection = z.infer<typeof SignInConnection>;

/** `PUT /api/connections/switch`: null follows the computer again. */
export const SwitchConnection = z.object({
  key: z.string().regex(/^(connection|plugin):.{1,200}$/),
  on: z.boolean().nullable(),
  project: z.string().optional(),
});
export type SwitchConnection = z.infer<typeof SwitchConnection>;
