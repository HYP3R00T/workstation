// Claude Code's tools and Workstation's names for them. A step Claude Code takes is shown, switched, recorded and asked
// about under the name the same step has in Workstation, so a hook on `bash` or a switch for `write` counts in both modes.
import { isDeepStrictEqual } from "node:util";
import { shownAlone } from "../../../base/shared/command-about.ts";

type Args = Record<string, unknown>;

type Step = {
  ours: string;
  /** The arguments as Workstation's tool takes them. */
  to: (input: Args) => Args;
  /** Claude Code's input with what a hook changed in those arguments. */
  back?: (input: Args, args: Args) => Args;
};

/** Every step that has no name of its own here, such as a tool of one of Claude Code's own MCP servers. */
export const OTHER_STEP = "claude_step";
/** Steps that only find or load a tool: nobody needs to see them. */
const UNSEEN = new Set(["ToolSearch", "WaitForMcpServers"]);
/** The name of the MCP server Workstation's own tools come from. */
export const OWN_SERVER = "ws";
const OWN = `mcp__${OWN_SERVER}__`;
/** How Claude Code names an agent it started. */
export const AGENT_ID = /^a[0-9a-f]{8,}$/;

const some = (args: Args): Args =>
  Object.fromEntries(
    Object.entries(args).filter(([, value]) => value !== undefined),
  );
const STEPS: Record<string, Step> = {
  Bash: {
    ours: "bash",
    to: ({ command, timeout }) =>
      some({
        command,
        timeout: typeof timeout === "number" ? timeout / 1000 : undefined,
      }),
    back: (input, { command, timeout }) =>
      some({
        ...input,
        command,
        timeout: typeof timeout === "number" ? timeout * 1000 : undefined,
      }),
  },
  Read: {
    ours: "read",
    to: ({ file_path, offset, limit }) =>
      some({ path: file_path, offset, limit }),
    back: (input, { path: file_path, offset, limit }) =>
      some({ ...input, file_path, offset, limit }),
  },
  // Its reading opens no folder, so what is in one is asked of this, by who has no shell for it.
  Glob: {
    ours: "read",
    to: ({ path: folder, pattern }) =>
      some({ path: [folder, pattern].filter(Boolean).join("/") }),
  },
  Write: {
    ours: "write",
    to: ({ file_path, content }) => some({ path: file_path, content }),
    back: (input, args) => ({
      ...input,
      file_path: args.path,
      content: args.content,
    }),
  },
  Edit: {
    ours: "edit",
    to: ({ file_path, old_string, new_string }) =>
      some({
        path: file_path,
        edits: [{ oldText: old_string, newText: new_string }],
      }),
    back: (input, args) => {
      const [edit] = Array.isArray(args.edits)
        ? (args.edits as { oldText?: unknown; newText?: unknown }[])
        : [];
      return {
        ...input,
        file_path: args.path,
        old_string: edit?.oldText ?? input.old_string,
        new_string: edit?.newText ?? input.new_string,
      };
    },
  },
  WebFetch: {
    ours: "web_fetch",
    to: ({ url }) => some({ url }),
    back: (input, { url }) => ({ ...input, url }),
  },
  WebSearch: {
    ours: "web_search",
    to: ({ query }) => some({ query }),
    back: (input, { query }) => ({ ...input, query }),
  },
  Agent: {
    ours: "agent",
    to: ({ prompt, description, subagent_type: agent }) =>
      some({
        // Its usual helper is nobody in particular.
        agent: agent === "general-purpose" ? undefined : agent,
        task: [description, prompt].filter(Boolean).join("\n\n"),
      }),
  },
  SendMessage: {
    ours: "agent",
    to: ({ to, message }) =>
      some({ action: "message", agent: to, text: message }),
  },
  TaskStop: {
    ours: "agent",
    to: ({ task_id }) => some({ action: "stop", agent: task_id }),
  },
};

/** What Workstation calls the tools whose work Claude Code does itself. */
export const DONE_THERE: ReadonlySet<string> = new Set([
  ...Object.values(STEPS).map(({ ours }) => ours),
  OTHER_STEP,
]);

/** Whether Claude Code does the work of a tool itself. `threads`: its agents are Workstation's, each a conversation of its own. */
export const doneThere = (name: string, threads: boolean): boolean =>
  DONE_THERE.has(name) && !(threads && name === "agent");

/** Which of Workstation's switches one of Claude Code's own tools goes by; undefined for one that has none. */
export const switchOf = (name: string): string | undefined =>
  name === "NotebookEdit" ? "edit" : STEPS[name]?.ours;

/** The names in Claude Code of the tools in `now` that are not in `before`. */
export const newNames = (
  before: ReadonlySet<string>,
  now: ReadonlySet<string>,
  threads = false,
): string[] =>
  [...now]
    .filter((name) => !before.has(name))
    .map(
      (name) =>
        (threads && name === "agent"
          ? undefined
          : Object.keys(STEPS).find((step) => STEPS[step]?.ours === name)) ??
        OWN + name,
    );

/** The tools Claude Code is started with, where these of Workstation's are for the conversation or its helpers. */
export const toolsFor = (offered: ReadonlySet<string>): string[] => [
  ...Object.entries(STEPS).flatMap(([name, { ours }]) =>
    offered.has(ours) && !(name === "Glob" && offered.has("bash"))
      ? [name]
      : [],
  ),
  ...(offered.has("edit") ? ["NotebookEdit"] : []),
  ...(offered.has(OTHER_STEP) ? ["Skill"] : []),
  "ToolSearch",
];

export type Shown = {
  name: string;
  args: Args;
  own: boolean;
  /** What Claude Code says a command is for: for the owner to read, and no argument of the step. */
  about?: string;
};

/** A call as Workstation shows it; undefined for one it does not show. `own`: it is one of Workstation's tools. */
export function shownAs(name: string, input: Args): Shown | undefined {
  if (UNSEEN.has(name)) return undefined;
  if (name.startsWith(OWN))
    return { name: name.slice(OWN.length), args: input, own: true };
  const step = STEPS[name];
  return step === undefined
    ? { name: OTHER_STEP, args: { tool: name, input }, own: false }
    : {
        name: step.ours,
        args: step.to(input),
        own: false,
        ...(name === "Bash" && typeof input.description === "string"
          ? { about: input.description }
          : {}),
      };
}

/**
 * Claude Code's input, with the arguments Workstation's hooks left. Undefined where its tool cannot take them: then the
 * step may not run, as the change would be lost without a word.
 */
export function inputFrom(
  name: string,
  input: Args,
  args: Args,
): Args | undefined {
  const step = STEPS[name];
  if (step === undefined)
    return args.tool === name &&
      args.input !== null &&
      typeof args.input === "object"
      ? (args.input as Args)
      : undefined;
  const wanted = shownAlone(step.ours, args);
  if (isDeepStrictEqual(step.to(input), wanted)) return input;
  const changed = step.back?.(input, args);
  return changed !== undefined && isDeepStrictEqual(step.to(changed), wanted)
    ? changed
    : undefined;
}
