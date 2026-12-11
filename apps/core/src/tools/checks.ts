// Checks after edits: when an answer changed files with `write` or `edit`, Durable's `afterRun` hook runs the
// project's check command (its tests, a type check) in the project's folder before the run ends. A pass leaves a note;
// a failure leaves a note and sends the output back to the agent as a follow-up, so it fixes what broke, at most
// three times in a row. Durable's README, "Work at the end of a run".

import { spawn } from "node:child_process";
import {
  defineExtension,
  defineTask,
  GenerationTask,
  hook,
  hookTask,
} from "@earendil-works/pi-durable";
import { prompts } from "../prompts/registry.ts";

/** The note a check leaves, and the follow-up a failed one sends. */
export const CHECK_ENTRY = "workstation.check";
export const CHECK_INPUT = "workstation.check-input";
/** Follow-ups in a row before the agent is left to the owner. */
export const MAX_CHECK_ATTEMPTS = 3;
const TIMEOUT_MS = 10 * 60 * 1000;
const KEEP_CHARS = 8000;

export type CheckEntryData = {
  command: string;
  ok: boolean;
  exitCode: number | null;
  output: string;
};
export type CheckInputData = { command: string; attempt: number };

/** The check command and folder for a conversation, or undefined when it has none. */
export type CheckLookup = (
  conversationId: number,
) => { command: string; cwd: string } | undefined;

type CheckInput = { command: string; cwd: string; attempt: number };

function run(
  command: string,
  cwd: string,
): Promise<{ exitCode: number | null; output: string }> {
  return new Promise((resolve) => {
    let output = "";
    const child = spawn(command, { cwd, shell: true, stdio: "pipe" });
    const keep = (chunk: Buffer) => {
      output = (output + chunk.toString()).slice(-KEEP_CHARS);
    };
    child.stdout.on("data", keep);
    child.stderr.on("data", keep);
    const timer = setTimeout(() => {
      output += `\n(stopped after ${TIMEOUT_MS / 60_000} minutes)`;
      child.kill("SIGTERM");
    }, TIMEOUT_MS);
    child.on("error", (error) => {
      clearTimeout(timer);
      resolve({ exitCode: null, output: `${output}\n${error.message}` });
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ exitCode: code, output });
    });
  });
}

export const RunCheck = defineTask<CheckInput, { phase: "run" }, null>({
  name: "workstation.check",
  version: 1,
  initial: () => ({ phase: "run" }),
  phases: {
    // A crash in the middle runs the check again from the start, which is harmless for a check.
    run: async (task, runtime, context) => {
      const { command, cwd, attempt } = task.input;
      const { exitCode, output } = await run(command, cwd);
      const ok = exitCode === 0;
      const handle = await runtime.conversation(
        runtime.conversationId,
        context,
      );
      await runtime.commit(async (tx) => {
        // A follow-up is admitted first, before this commit's table writes, and placed when the run ends.
        if (!ok && attempt < MAX_CHECK_ATTEMPTS && handle !== undefined) {
          const data: CheckInputData = { command, attempt: attempt + 1 };
          await handle.admit(tx, {
            type: "input",
            // The text is the owner's when they replaced it (Preferences › Advanced › Instructions).
            content: prompts.text("check.failed", {
              command,
              exitCode: String(exitCode ?? "none"),
              output: output.trim(),
            }),
            requestId: `check:${task.id}`,
            entry: { kind: CHECK_INPUT, data },
          });
        }
        const note: CheckEntryData = { command, ok, exitCode, output };
        await tx.appendEntry(runtime.conversationId, {
          kind: CHECK_ENTRY,
          data: note,
        });
        return {
          status: "terminal",
          outcome: { status: "completed", result: null },
        };
      }, context);
    },
  },
  abort: (_task, runtime, context) =>
    runtime.commit(
      () => ({ status: "terminal", outcome: { status: "aborted" } }),
      context,
    ),
});

const EDIT_TOOLS = new Set(["write", "edit"]);

/** The hook, reading each conversation's check command through `lookup`. */
export function createChecksExtension(lookup: CheckLookup) {
  return defineExtension({
    name: "workstation-checks",
    tasks: [RunCheck],
    hooks: [
      hook(GenerationTask, {
        afterRun: async (summary, api, context) => {
          const check = lookup(Number(api.conversationId));
          if (check === undefined) return undefined;
          const { items } = await api.entries(
            {
              minEntryId: summary.first,
              maxEntryId: summary.last,
              order: "ascending",
            },
            1000,
            undefined,
            context,
          );
          const edited = items.some((entry) => {
            const message = entry.model?.[0];
            return (
              message?.role === "toolResult" &&
              EDIT_TOOLS.has(message.toolName) &&
              message.isError !== true
            );
          });
          if (!edited) return undefined;
          // A run that a failed check started counts as the next attempt.
          const first = items[0];
          const attempt =
            first?.kind === CHECK_INPUT
              ? ((first.data as CheckInputData | undefined)?.attempt ?? 0)
              : 0;
          return {
            tasks: [hookTask(RunCheck, { ...check, attempt })],
          };
        },
      }),
    ],
  });
}
