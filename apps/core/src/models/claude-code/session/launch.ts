// How Claude Code is started for a conversation: its command line, and the files that hold what should not stand there.
import { type ChildProcess, spawn } from "node:child_process";
import { writeFileSync } from "node:fs";
import { held } from "../../../safety/fence/hold.ts";
import type { Tool } from "../../engine/ai.ts";
import { type Brought, toolsOfServer } from "../connections/connections.ts";
import { reaches, type Services } from "../connections/services.ts";
import type { HelperAgents } from "../helpers/helpers.ts";
import type { ClaudeHooks } from "../own-things/own-hooks.ts";
import { doneThere, OWN_SERVER, toolsFor } from "./names.ts";
import type { Saved, SavedSessions } from "./saved.ts";
import { againIn, hooksThatTell } from "./told-again.ts";

const DAY_SECONDS = 24 * 60 * 60;
/** Its own saved sessions stay this long: Claude Code throws them away after a month by itself. */
const KEEP_DAYS = 3650;
/** How long a command may hold up a turn, unless the agent gives it longer: the same as Workstation's own. */
const LIMIT_SECONDS = 600;

export type Start = {
  command: string;
  env: Record<string, string>;
  /** The Claude account it answers with. */
  account: string;
  cwd: string;
  model: string;
  /** The model's whole context, in tokens. */
  room: number;
  effort: string | undefined;
  tools: readonly Tool[];
  /** What its helpers may use of the tools Claude Code has itself, by Workstation's names. */
  helpers: ReadonlySet<string>;
  /** Its agents are threads of Workstation's, and it has no helpers. */
  threads: boolean;
  /** The agents it can start by name. */
  agents: HelperAgents;
  instructions: string;
  /** Its instructions take the place of those the saved session began with. */
  anew: boolean;
  /**
   * Whether Claude Code summarizes older messages by itself, and the context, in tokens, it does that shortly before.
   * Without one it goes by its own.
   */
  summaries: { automatic: boolean; window?: number };
  /** The plugin folder with the skills that are on in Workstation (own-skills.ts). */
  skills: string | undefined;
  /** The hooks of the owner's own Claude Code (own-hooks.ts). */
  hooks: ClaudeHooks;
  /** What its agent file lets it use of the services Claude Code is connected to. */
  services: Services;
} & Brought;

export const signatureOf = (start: Start): string =>
  JSON.stringify([
    start.command,
    start.env,
    start.cwd,
    start.model,
    start.effort,
    start.tools.map(({ name, description, parameters }) => [
      name,
      description,
      parameters,
    ]),
    [...start.helpers],
    start.threads,
    start.agents,
    start.summaries,
    start.skills,
    start.hooks,
    start.services,
    start.plugins,
    start.withheld,
    start.mark,
  ]);

/** What it cannot take over while it runs, and cannot go on without: whose plan it uses, where it works, its model. */
export const sameGround = (a: Start, b: Start): boolean =>
  JSON.stringify([a.command, a.env, a.account, a.cwd, a.model, a.effort]) ===
  JSON.stringify([b.command, b.env, b.account, b.cwd, b.model, b.effort]);

/** The names of the tools a conversation has itself. */
export const offeredBy = ({ tools }: Pick<Start, "tools">): Set<string> =>
  new Set(tools.map(({ name }) => name));

/** Claude Code's own tools for this start: one list for the conversation and its helpers, which the hooks tell apart. */
export const ownTools = (
  start: Pick<Start, "tools" | "helpers" | "threads">,
): string[] =>
  toolsFor(
    new Set(
      [...offeredBy(start), ...start.helpers].filter((name) =>
        doneThere(name, start.threads),
      ),
    ),
  );

/** What it is not even offered of the services; whatever else its file leaves out is refused when it is called. */
export const keptAway = ({
  withheld,
  known,
  services,
}: Pick<Start, "withheld" | "known" | "services">): string[] => [
  ...new Set([
    ...withheld.map(toolsOfServer),
    ...known.map(toolsOfServer).filter((name) => !reaches(services, name)),
    ...services.never,
  ]),
];

/** Whether it may use any service at all. */
const closed = ({ services }: Pick<Start, "services">): boolean =>
  services.only?.length === 0;

/** Starts it. `way` is where it finds Workstation (door.ts). */
export function launch(
  start: Start,
  saved: Saved,
  store: SavedSessions,
  way: { hooks: string; mcp: string },
): ChildProcess {
  const hook = [
    {
      hooks: [
        {
          type: "http",
          url: way.hooks,
          timeout: DAY_SECONDS,
          // Without Core nothing may run.
          onFailure: "block",
        },
      ],
    },
  ];
  const own = {
    // To hear where it saves the session, and to keep it from a turn of its own when something in the background ended.
    UserPromptSubmit: hook,
    PreToolUse: hook,
    PostToolUse: hook,
    PostToolUseFailure: hook,
    PostToolBatch: hook,
    PreCompact: hook,
    PostCompact: hook,
    SessionStart: hooksThatTell(againIn(store, saved)),
  };
  const file = (name: string, text: string) => {
    const path = store.path(`${saved.key}.${name}`);
    writeFileSync(path, text, { mode: 0o600 });
    return path;
  };
  // In files, not in the command line, which other programs can read.
  const settings = file(
    "settings",
    JSON.stringify({
      hooks: {
        ...start.hooks,
        ...Object.fromEntries(
          Object.entries(own).map(([event, ours]) => [
            event,
            [...ours, ...(start.hooks[event] ?? [])],
          ]),
        ),
      },
      cleanupPeriodDays: KEEP_DAYS,
      showThinkingSummaries: true,
      autoCompactEnabled: start.summaries.automatic,
      ...(start.summaries.window === undefined
        ? {}
        : { autoCompactWindow: start.summaries.window }),
      crossSessionInbound: "hold",
    }),
  );
  const mcp = file(
    "mcp",
    JSON.stringify({
      mcpServers: {
        ...(closed(start) ? {} : start.projectServers),
        [OWN_SERVER]: {
          type: "http",
          url: way.mcp,
          timeout: DAY_SECONDS * 1000,
        },
      },
    }),
  );
  const prompt = file("prompt", start.instructions);
  const agents = file("agents", JSON.stringify(start.agents.agents));
  const away = keptAway(start);
  const args = [
    "-p",
    ...["--input-format", "stream-json"],
    ...["--output-format", "stream-json"],
    "--verbose",
    "--include-partial-messages",
    ...["--tools", ownTools(start).join(",")],
    ...["--settings", settings],
    ...["--agents", agents],
    // The person's own settings and memory files for Claude Code stay out of Workstation's conversations; their hooks
    // are in the file above.
    ...["--setting-sources", ""],
    ...[
      "--mcp-config",
      mcp,
      ...(start.servers === undefined || closed(start) ? [] : [start.servers]),
    ],
    ...[
      ...start.plugins,
      ...(start.skills === undefined ? [] : [start.skills]),
    ].flatMap((folder) => ["--plugin-dir", folder]),
    ...(away.length === 0 ? [] : ["--disallowedTools", away.join(",")]),
    ...["--permission-mode", "dontAsk"],
    ...["--append-system-prompt-file", prompt],
    ...["--model", start.model],
    ...(start.effort === undefined ? [] : ["--effort", start.effort]),
    ...(saved.transcript === undefined
      ? []
      : ["--resume", saved.transcript, "--allow-account-switch"]),
    ...(start.anew ? ["--system-prompt-snapshot", "off"] : []),
  ];
  return spawn(...held([start.command, args], { folder: start.cwd }), {
    cwd: start.cwd,
    env: {
      ...start.env,
      CLAUDE_CODE_DISABLE_AUTO_MEMORY: "1",
      CLAUDE_CODE_DISABLE_CRON: "1",
      CLAUDE_CODE_GOAL_CHECKIN_MINUTES: "0",
      ENABLE_TOOL_SEARCH: "true",
      // The Claude account's own connections.
      ...(closed(start) ? { ENABLE_CLAUDEAI_MCP_SERVERS: "false" } : {}),
      BASH_DEFAULT_TIMEOUT_MS: String(LIMIT_SECONDS * 1000),
    },
    stdio: ["pipe", "pipe", "pipe"],
  });
}
