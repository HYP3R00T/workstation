// Codex CLI 0.177.0: `codex exec --json <task>` prints `thread.started`, `turn.*` and `item.*` events. Resume is
// `codex exec resume <id> <task>`, which takes no `--sandbox`, so the sandbox goes through `-c sandbox_mode=...`.
//
// Permissions: `codex exec` rejects every approval request itself, so whatever the sandbox does not allow fails.
// `--skip-git-repo-check` lets it run in a folder that is not a repository. Stdin must be closed, or it waits for more
// input.

import type { DelegateEvent } from "@workstation/protocol";
import {
  type DelegateAdapter,
  json,
  number,
  record,
  string,
  summarize,
} from "../adapter.ts";

const SANDBOX = { "read-only": "read-only", edit: "workspace-write" } as const;

export const codex: DelegateAdapter = {
  id: "codex",
  label: "Codex",
  binaries: ["codex"],
  resume: (sessionId) => ["resume", sessionId],
  accountEnv: "CODEX_HOME",
  modes: {
    "read-only": "--sandbox read-only; approval requests are rejected",
    edit: "--sandbox workspace-write; approval requests are rejected",
  },
  args({ task, mode, resume, cwd }) {
    const common = ["--json", "--skip-git-repo-check"];
    return resume === undefined
      ? ["exec", ...common, "-C", cwd, "--sandbox", SANDBOX[mode], task]
      : [
          "exec",
          "resume",
          ...common,
          "-c",
          `sandbox_mode="${SANDBOX[mode]}"`,
          resume,
          task,
        ];
  },
  parser() {
    let last = "";
    return (line) => {
      const event = json(line);
      if (event === undefined) return [];
      const out: DelegateEvent[] = [];
      const item = record(event.item);
      switch (event.type) {
        case "thread.started": {
          const id = string(event.thread_id);
          if (id !== undefined) out.push({ type: "session", sessionId: id });
          break;
        }
        case "item.started":
          if (item.type === "command_execution")
            out.push({
              type: "tool",
              phase: "start",
              name: "shell",
              detail: summarize(item) ?? "",
            });
          else if (item.type === "mcp_tool_call")
            out.push({
              type: "tool",
              phase: "start",
              name: string(item.tool) ?? "mcp",
            });
          break;
        case "item.completed":
          switch (item.type) {
            case "agent_message": {
              const text = string(item.text) ?? "";
              last = text;
              if (text !== "") out.push({ type: "text", text, delta: false });
              break;
            }
            case "command_execution":
              out.push({
                type: "tool",
                phase: "end",
                name: "shell",
                ok: number(item.exit_code) === 0,
              });
              break;
            case "file_change": {
              const paths = Array.isArray(item.changes)
                ? item.changes
                    .map((change) => string(record(change).path))
                    .filter((path) => path !== undefined)
                : [];
              out.push({
                type: "tool",
                phase: "end",
                name: "edit",
                detail: paths.join(", "),
                ok: item.status !== "failed",
              });
              break;
            }
            case "mcp_tool_call":
              out.push({
                type: "tool",
                phase: "end",
                name: string(item.tool) ?? "mcp",
                ok: item.status !== "failed",
              });
              break;
            case "error":
              out.push({
                type: "error",
                message: string(item.message) ?? "error",
              });
              break;
          }
          break;
        case "turn.completed": {
          const usage = record(event.usage);
          const input = number(usage.input_tokens);
          const output = number(usage.output_tokens);
          out.push({
            type: "result",
            ok: true,
            text: last,
            usage: {
              ...(input === undefined ? {} : { inputTokens: input }),
              ...(output === undefined ? {} : { outputTokens: output }),
            },
          });
          break;
        }
        case "turn.failed":
          out.push({
            type: "result",
            ok: false,
            text: string(record(event.error).message) ?? last,
          });
          break;
        case "error":
          out.push({
            type: "error",
            message: string(event.message) ?? line.trim(),
          });
          break;
      }
      return out;
    };
  },
};
