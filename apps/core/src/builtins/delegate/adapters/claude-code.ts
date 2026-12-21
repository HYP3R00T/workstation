// Claude Code 2.1.345: `claude -p <task> --output-format stream-json --verbose` prints `system`, `assistant`, `user`
// and `result` events. Resume is `--resume <id>`.
//
// Permissions: print mode with no permission prompt tool denies what its permission mode would ask about and lists
// the denials in the result. Read-only uses the `default` mode, where reading is allowed and edits and unlisted
// commands are denied; edit uses `acceptEdits`. The owner's own allow rules in Claude Code's settings still apply.
// The exit code alone does not say whether it succeeded: the result's `is_error` does.

import type { DelegateEvent } from "@workstation/protocol";
import {
  type DelegateAdapter,
  json,
  number,
  record,
  string,
  summarize,
} from "../adapter.ts";

export const claudeCode: DelegateAdapter = {
  id: "claude-code",
  label: "Claude Code",
  binaries: ["claude"],
  resume: (sessionId) => ["--resume", sessionId],
  accountEnv: "CLAUDE_CONFIG_DIR",
  modes: {
    "read-only": "--permission-mode default; anything that would ask is denied",
    edit: "--permission-mode acceptEdits; other requests are denied",
  },
  args({ task, mode, resume }) {
    return [
      "-p",
      task,
      "--output-format",
      "stream-json",
      "--verbose",
      "--permission-mode",
      mode === "edit" ? "acceptEdits" : "default",
      ...(resume === undefined ? [] : ["--resume", resume]),
    ];
  },
  parser() {
    let session: string | undefined;
    return (line) => {
      const event = json(line);
      if (event === undefined) return [];
      const out: DelegateEvent[] = [];
      const id = string(event.session_id);
      if (id !== undefined && id !== session) {
        session = id;
        out.push({ type: "session", sessionId: id });
      }
      const blocks = record(event.message).content;
      const content = Array.isArray(blocks) ? blocks.map(record) : [];
      const isResult =
        event.type === "result" ||
        (event.type === undefined &&
          "stop_reason" in event &&
          "usage" in event);
      if (event.type === "assistant")
        for (const block of content) {
          if (block.type === "text" && string(block.text))
            out.push({
              type: "text",
              text: string(block.text) ?? "",
              delta: false,
            });
          else if (block.type === "tool_use") {
            const detail = summarize(block.input);
            out.push({
              type: "tool",
              phase: "start",
              name: string(block.name) ?? "tool",
              ...(detail === undefined ? {} : { detail }),
            });
          }
        }
      else if (event.type === "user")
        for (const block of content)
          if (block.type === "tool_result")
            out.push({
              type: "tool",
              phase: "end",
              name: "tool",
              ok: block.is_error !== true,
            });
      if (isResult) {
        const usage = record(event.usage);
        const input = number(usage.input_tokens);
        const output = number(usage.output_tokens);
        const cost = number(event.total_cost_usd);
        const denials = Array.isArray(event.permission_denials)
          ? event.permission_denials.length
          : 0;
        const text = string(event.result) ?? "";
        out.push({
          type: "result",
          ok:
            event.is_error !== true &&
            event.subtype !== "error_during_execution",
          text:
            denials === 0
              ? text
              : `${text}\n\n(${denials} request${denials === 1 ? " was" : "s were"} denied: print mode cannot ask.)`,
          usage: {
            ...(input === undefined ? {} : { inputTokens: input }),
            ...(output === undefined ? {} : { outputTokens: output }),
            ...(cost === undefined ? {} : { costUsd: cost }),
          },
        });
      }
      return out;
    };
  },
};
