// Antigravity's CLI, `agy` 1.5.28: `agy -p <task> --output-format stream-json` prints `init`, `step_update` and
// `result` events. Resume is `--conversation <id>`.
//
// Permissions: print mode has no way to ask the person. Its default mode (`request-review`) has been seen to run a
// command and overwrite a file outside its folder without asking (docs/discovery/vendor-cli-subagents.md), so every
// run adds `--sandbox` (terminal restrictions) and turns off `allowNonWorkspaceAccess` for this run only. `--mode plan`
// is not used for read-only: it writes an implementation plan and asks for approval instead of answering.

import type { DelegateEvent } from "@workstation/protocol";
import {
  type DelegateAdapter,
  json,
  number,
  record,
  string,
  summarize,
} from "../adapter.ts";

export const antigravity: DelegateAdapter = {
  id: "antigravity",
  label: "Antigravity",
  binaries: ["agy", "antigravity-cli"],
  resume: (sessionId) => ["--conversation", sessionId],
  modes: {
    "read-only":
      "default mode (request-review) with --sandbox and no access outside the folder",
    edit: "--mode accept-edits with --sandbox and no access outside the folder",
  },
  args({ task, mode, resume }) {
    return [
      "-p",
      task,
      "--output-format",
      "stream-json",
      "--sandbox",
      "--settings",
      JSON.stringify({ allowNonWorkspaceAccess: false }),
      ...(mode === "edit" ? ["--mode", "accept-edits"] : []),
      ...(resume === undefined ? [] : ["--conversation", resume]),
    ];
  },
  parser() {
    const started = new Set<number>();
    return (line) => {
      const event = json(line);
      if (event === undefined) return [];
      const out: DelegateEvent[] = [];
      switch (event.event) {
        case "init": {
          const id = string(event.conversation_id);
          if (id !== undefined) out.push({ type: "session", sessionId: id });
          break;
        }
        case "step_update": {
          const step = record(event.step_update);
          if (step.step_type === "agent_response") {
            const delta = string(step.text_delta);
            if (delta !== undefined && delta !== "")
              out.push({ type: "text", text: delta, delta: true });
          } else if (step.step_type === "tool") {
            const index = number(step.step_index) ?? -1;
            const info = record(step.tool_info);
            const name = string(step.tool_name) ?? string(info.name) ?? "tool";
            if (!started.has(index)) {
              started.add(index);
              const detail = summarize(info.parameters);
              out.push({
                type: "tool",
                phase: "start",
                name,
                ...(detail === undefined ? {} : { detail }),
              });
            }
            if (step.state === "DONE" || step.state === "ERROR") {
              const output = string(info.output);
              out.push({
                type: "tool",
                phase: "end",
                name,
                ok: step.state === "DONE",
                ...(output === undefined ? {} : { detail: output }),
              });
            }
          }
          break;
        }
        case "result": {
          const result = record(event.result);
          const usage = record(result.usage);
          const input = number(usage.input_tokens);
          const output = number(usage.output_tokens);
          out.push({
            type: "result",
            ok: result.status === "SUCCESS",
            text: string(result.response) ?? string(result.error) ?? "",
            usage: {
              ...(input === undefined ? {} : { inputTokens: input }),
              ...(output === undefined ? {} : { outputTokens: output }),
            },
          });
          break;
        }
        case "error": {
          const message =
            string(record(event.error).message) ?? string(event.message);
          out.push({ type: "error", message: message ?? line.trim() });
          break;
        }
      }
      return out;
    };
  },
};
