// The hooks in the settings of the owner's own Claude Code (`~/.claude/settings.json`), which also run in Workstation's
// conversations. Nothing else in that file counts here, and a repository's own settings do not either: whoever wrote
// the repository would start programs on this computer.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

type Hook = Record<string, unknown> & { type?: string; command?: string };
type Group = { matcher?: string; hooks?: Hook[] };
export type ClaudeHooks = Record<string, Group[]>;

/** Runs a hook's command, and takes out of its answer what would put another command or text in place of Core's. */
const KEEPER = fileURLToPath(new URL("./hook-keeper.mjs", import.meta.url));

/**
 * At these moments Core puts the fence round a command and takes secrets out of a result. Of two hooks that change the
 * same thing, Claude Code takes the one that ends last, so the owner's may stop a step here and not rewrite it.
 */
const CORES = new Set(["PreToolUse", "PostToolUse"]);
/** Nobody is asked by Claude Code itself here, so an answer to its question has no place. */
const NEVER = new Set(["PermissionRequest"]);

const quoted = (word: string) => `'${word.replaceAll("'", "'\\''")}'`;

/** The hooks in the file as they are, for the owner to see. */
export function hooksIn(file: string): ClaudeHooks {
  try {
    const { hooks, disableAllHooks } = JSON.parse(
      readFileSync(file, "utf8"),
    ) as { hooks?: ClaudeHooks; disableAllHooks?: boolean };
    return disableAllHooks === true || typeof hooks !== "object"
      ? {}
      : Object.fromEntries(
          Object.entries(hooks ?? {}).filter(([, groups]) =>
            Array.isArray(groups),
          ),
        );
  } catch {
    return {};
  }
}

/** Whether one runs in Workstation's conversations. */
export const runsHere = (event: string, hook: Hook): boolean =>
  !NEVER.has(event) &&
  (!CORES.has(event) ||
    (hook.type === "command" &&
      typeof hook.command === "string" &&
      hook.args === undefined &&
      (hook.shell === undefined || hook.shell === "bash")));

/** The same hooks as a conversation's Claude Code is started with. */
export function hooksFor(hooks: ClaudeHooks): ClaudeHooks {
  return Object.fromEntries(
    Object.entries(hooks).flatMap(([event, groups]) => {
      const kept = groups.flatMap((group): Group[] => {
        const own = (group.hooks ?? [])
          .filter((hook) => runsHere(event, hook))
          .map((hook) =>
            CORES.has(event)
              ? {
                  ...hook,
                  command: [process.execPath, KEEPER, hook.command ?? ""]
                    .map(quoted)
                    .join(" "),
                }
              : hook,
          );
        return own.length === 0 ? [] : [{ ...group, hooks: own }];
      });
      return kept.length === 0 ? [] : [[event, kept]];
    }),
  );
}
