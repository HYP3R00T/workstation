// The tools the scripted model calls, for tests and drills.
import { defineExtension, defineTool } from "../engine/durable.ts";
import { num, obj, str } from "../engine/schema.ts";
import type { ToolGroupEntry } from "../tools/catalog.ts";

/** A tool that prints numbered lines slowly: a long output, for previews and for crashes in the middle of a tool. */
function createStubTools(options: { lineDelayMs: number }) {
  const report = defineTool({
    name: "stub_report",
    description: "Print a numbered report of the given number of lines.",
    parameters: obj({ lines: num() }),
    replay: "safe",
    execute: async (args, api, context) => {
      const lines = Math.max(1, Math.min(5000, Math.floor(args.lines)));
      for (let line = 1; line <= lines; line++) {
        api.output(
          `line ${String(line).padStart(4, "0")}: the stub tool reports progress on its long task\n`,
        );
        context.abortSignal?.throwIfAborted();
        if (options.lineDelayMs > 0)
          await new Promise((resolve) =>
            setTimeout(resolve, options.lineDelayMs),
          );
      }
      return {};
    },
  });
  const fail = defineTool({
    name: "stub_fail",
    description:
      "Always fails with the given reason, for trying a failed tool card.",
    parameters: obj({ reason: str() }),
    replay: "safe",
    execute: async (args) => {
      throw new Error(args.reason);
    },
  });
  return defineExtension({ name: "workstation-stub", tools: [report, fail] });
}

/** The stub tools as a tool group, off by default: they are for trying the interface. `$ui-showcase` switches them on. */
export function createStubToolGroup(options: {
  lineDelayMs: number;
}): ToolGroupEntry {
  const extension = createStubTools(options);
  const registrations = extension.tools ?? [];
  return {
    id: "stub",
    name: "Test tools",
    description:
      "A slow report and a failing call, for trying how tool cards look without a real model.",
    kind: "builtin",
    needsFolder: false,
    tools: registrations.map((tool) => ({
      name: tool.name,
      label: tool.name === "stub_fail" ? "Failing call" : "Report",
      description: tool.description,
      enabledByDefault: false,
    })),
    extension,
    registrations,
  };
}
