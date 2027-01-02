// What a session is told again once older messages are only in short: as a new one begins, and right after a summary of
// Claude Code's own. There only a hook that runs a command can add to what
// it goes on with there, so Core writes the text down before the summary, and the command prints it. Claude Code cuts what
// one hook says at 10,000 characters, so a long text goes in parts, which may come in any order.
import { writeFileSync } from "node:fs";
import type { Logger } from "../../../base/logging/logger.ts";
import type { Message } from "../../engine/ai.ts";
import type { Work } from "../work.ts";
import { withoutSkills } from "./account.ts";
import type { ClaudeOps } from "./guard.ts";
import { cutOffWith } from "./notes.ts";
import { handover } from "./request.ts";
import type { Saved, SavedSessions } from "./saved.ts";

/**
 * What a new session begins with where there is something before it: the account, what it needs again, whole, and what
 * was cut off with the last process.
 */
export async function beginsWith(
  { conversation, model, behind = [] }: Work,
  said: readonly Message[],
  summary: Saved["summary"],
  ops: ClaudeOps,
): Promise<string[]> {
  const needed =
    said.length === 0 && summary === undefined
      ? undefined
      : await ops.afterSummary(conversation, { window: model.contextWindow });
  const earlier = handover(
    needed === undefined ? [...said] : said.map(withoutSkills),
    summary,
  );
  const cutOff = behind.length === 0 ? undefined : cutOffWith(behind);
  return [earlier, needed, cutOff].filter((part) => part !== undefined);
}

/** The most of one part, its first line not counted. */
const MOST = 9_000;
/** Enough for all that is ever told (conversation/runs/after-summary.ts). */
const PARTS = 13;

const files = (path: string) =>
  Array.from({ length: PARTS }, (_, at) => `${path}-${at + 1}`);

/** The text in parts, each ending with a line where it can. */
export function inParts(text: string): string[] {
  const parts: string[] = [];
  for (let rest = text; rest !== ""; ) {
    const line = rest.lastIndexOf("\n", MOST);
    const end = rest.length <= MOST ? rest.length : line > 0 ? line + 1 : MOST;
    parts.push(rest.slice(0, end));
    rest = rest.slice(end);
  }
  return parts.length < 2
    ? parts
    : parts.map(
        (part, at) =>
          `[Part ${at + 1} of ${parts.length}. Read them in this order.]\n${part}`,
      );
}

/** Where it is written down for a session. */
export const againIn = (store: SavedSessions, { key }: Saved): string =>
  store.path(`${key}.again`);

/** Writes down what the next summary is followed by: nothing without `make`, or where it fails. */
export async function writeDown(
  path: string,
  log: Logger,
  make?: () => Promise<string | undefined>,
): Promise<void> {
  const text = await make?.().catch((error: unknown) => {
    log.warn("could not tell what a summary loses", { error });
    return undefined;
  });
  const parts = inParts(text ?? "");
  files(path).forEach((file, at) => {
    writeFileSync(file, parts[at] ?? "", { mode: 0o600 });
  });
}

/** The hooks that print it. */
export const hooksThatTell = (path: string) => [
  {
    matcher: "compact",
    hooks: files(path).map((file) => ({
      type: "command",
      command: `cat '${file.replaceAll("'", "'\\''")}'`,
    })),
  },
];
