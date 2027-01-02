// Tools, their groups, and the switches that turn them on and off.
import { z } from "zod";
import { AbilityCard } from "./ability.ts";
import { RunsOn } from "./runs-on.ts";

/** The tool that finds everything there is for a job, and loads the tools that are kept out of the prompt. */
export const ABILITIES_TOOL = "abilities";
/** Asks the person to switch something on. */
export const SWITCH_TOOL = "switch_ability";

/**
 * Where a tool comes from. "builtin" tools run inside Core. "agent" is kept for later: another agent installed on the
 * machine, such as Codex or Claude Code, offered as one tool that hands it a task. "made" ones are files in `tools/`.
 */
export const ToolKind = z.enum(["builtin", "agent", "studio", "made"]);

export type ToolKind = z.infer<typeof ToolKind>;

/**
 * Where a tool's switch was last set: the tool's own default, the defaults for new conversations, the project, the
 * conversation's profile (a default, such as Athena's file tools starting off), or the conversation.
 */
export const ToolSource = z.enum([
  "tool",
  "defaults",
  "project",
  "profile",
  "conversation",
]);

export type ToolSource = z.infer<typeof ToolSource>;

/** A tool from a file, or the MCP server a tool is from: it runs once the owner agreed to the file exactly as it is. */
export const MadeTool = z.object({
  /** Where it is from and its name: `own/weather`, `project:<id>/weather`. */
  key: z.string(),
  path: z.string(),
  text: z.string(),
  hash: z.string(),
  state: z.enum(["on", "off", "changed"]),
  problem: z.string().optional(),
  /** For an MCP server: what it reaches, or what changed since the yes. */
  note: z.string().optional(),
});

export type MadeTool = z.infer<typeof MadeTool>;

/** Whether a tool can be switched: one from a file waits for the owner's yes first. */
export const mayRun = ({ made }: { made?: MadeTool | undefined }): boolean =>
  made === undefined || made.state === "on";

/** `PUT /api/tools/allow`: the owner's yes to a tool's file with this mark, or the yes taken back. */
export const AllowTool = z.object({
  key: z.string(),
  hash: z.string(),
  on: z.boolean(),
});

export type AllowTool = z.infer<typeof AllowTool>;

export const ToolInfo = z.object({
  /** The name the model calls it by. */
  name: z.string(),
  label: z.string(),
  description: z.string(),
  /** On unless switched off, for the tool's own default. */
  enabledByDefault: z.boolean(),
  /** Only an agent another agent started can use it. */
  workersOnly: z.boolean().optional(),
  /** Only Athena can use it: it acts on all of Workstation. */
  athenaOnly: z.boolean().optional(),
  /** The only program agents run on that has it; absent: both. Only in `GET /api/tools`. */
  runsOn: RunsOn.optional(),
  card: AbilityCard.optional(),
  made: MadeTool.optional(),
  /** The JSON schema of its arguments, as the model is offered it. Only in `GET /api/tools`. */
  parameters: z.unknown().optional(),
  /** Where its code is: a package and its version, or a file of Core's. Only in `GET /api/tools`. */
  origin: z
    .object({
      /** Such as "@earendil-works/pi-durable@1.8.0", or "Core". */
      source: z.string(),
      /** The file, when Core can show it with `GET /api/tools/source?name=`. */
      file: z.string().optional(),
    })
    .optional(),
});

export type ToolInfo = z.infer<typeof ToolInfo>;

/** `GET /api/tools/source?name=`: the file a tool's code is in, read-only. */
export const ToolSourceFile = z.object({
  path: z.string(),
  text: z.string(),
});

export type ToolSourceFile = z.infer<typeof ToolSourceFile>;

/** Tools that belong together and are switched on and off together, or one by one. */
export const ToolGroup = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string(),
  kind: ToolKind,
  /** Its tools work in a folder, so a conversation outside every project cannot use them. */
  needsFolder: z.boolean(),
  /** Who may use it: everyone (absent), or only coordinators: the global one on everything, a project's on its project. */
  scope: z.enum(["coordinators"]).optional(),
  /** A studio's tools: on by default in this project, the studio's own, and off elsewhere until switched on there. */
  projectId: z.string().optional(),
  /** The agent whose own they are, from its folder. */
  agent: z.string().optional(),
  /** The program that answers brings them: they are no choice of the owner's, and not shown. */
  ofProgram: z.boolean().optional(),
  /** They exist in that project, or for that agent, only. */
  only: z.boolean().optional(),
  /** The MCP server they are from. */
  server: z.string().optional(),
  /** The plugin that brought that server, as name@marketplace: it is on or off with that. */
  plugin: z.string().optional(),
  tools: z.array(ToolInfo),
});

export type ToolGroup = z.infer<typeof ToolGroup>;

/** Whether a tool is on in a project, or outside every project, where nobody switched it. */
export const onByDefault = (
  tool: Pick<ToolInfo, "enabledByDefault">,
  group: Pick<ToolGroup, "projectId">,
  projectId?: string,
): boolean =>
  tool.enabledByDefault &&
  (group.projectId === undefined || group.projectId === projectId);

/** Every tool Core has: `GET /api/tools`, with the switches for new conversations outside projects. */
export const ToolCatalog = z.object({
  groups: z.array(ToolGroup),
  defaults: z.record(z.string(), z.boolean()),
});

export type ToolCatalog = z.infer<typeof ToolCatalog>;

/** The answer to `PUT /api/tools/allow`: a server may want the owner to sign in on this page first. */
export const AllowedTool = ToolCatalog.extend({
  signIn: z.string().optional(),
});

export type AllowedTool = z.infer<typeof AllowedTool>;

/**
 * Switches tools on or off: `true` or `false` by tool name, `null` to follow the level below again. Sent to
 * `PUT /api/tools` (defaults), `PUT /api/projects/:id/tools` and `PUT /api/conversations/:id/tools`.
 */
export const SetTools = z.object({
  tools: z.record(z.string(), z.boolean().nullable()),
});

export type SetTools = z.infer<typeof SetTools>;

/** One tool as a conversation sees it. */
export const ToolState = ToolInfo.extend({
  enabled: z.boolean(),
  /** Switched on but cannot run here, such as a folder tool in a conversation without a folder. */
  unavailable: z.string().optional(),
  source: ToolSource,
});

export type ToolState = z.infer<typeof ToolState>;

/** What the owner has to get from a service first, and where. */
const FromService = z.object({
  /** The secret it is kept as. */
  secret: z.string(),
  page: z.string(),
  steps: z.string(),
});

/** A service with an official MCP server. `GET /api/services`. */
export const ServiceInfo = z.object({
  id: z.string(),
  name: z.string(),
  /** It takes only apps it knows: the owner registers one of their own, which services with the same `id` share. */
  app: FromService.extend({ id: z.string() }).optional(),
  /** It takes a token instead of a sign-in. */
  token: FromService.optional(),
  /** It has no right for only reading. */
  always: z.boolean().optional(),
  /** Its file is there: it is in the list of servers. */
  connected: z.boolean(),
  /** The app the owner gave before, for it or one that shares it. */
  clientId: z.string().optional(),
});

export type ServiceInfo = z.infer<typeof ServiceInfo>;

/** `POST /api/services/:id`: the owner's yes to connect it, answered with the page where they sign in. */
export const ConnectService = z.object({
  /** Whether agents may change things there, not only read. */
  changes: z.boolean(),
  clientId: z.string().trim().min(1).max(300).optional(),
  /** The app's secret or the token, kept with the owner's secrets. */
  secret: z.string().trim().min(1).max(2000).optional(),
  /** The project it is for alone, with a sign-in of its own; every project without one. */
  project: z.string().optional(),
});

export type ConnectService = z.infer<typeof ConnectService>;
