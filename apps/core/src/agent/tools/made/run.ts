// Runs a tool's script once, inside the fence as every command of an agent, with nothing but its input and the project's
// secrets.
import { dirname } from "node:path";
import { endedWith, runProgram } from "../../../safety/fence/bash.ts";
import type { MadeToolFile } from "./file.ts";

const MOST_TEXT = 50_000;

/** How each language gets the script, with `input` ready in it. */
const PROGRAMS: Record<
  MadeToolFile["run"],
  (body: string) => [program: string, args: string[]]
> = {
  bash: (body) => ["bash", ["-c", body]],
  node: (body) => [
    process.execPath,
    [
      "--input-type=module",
      "-e",
      `const input = JSON.parse(process.env.INPUT);\n${body}`,
    ],
  ],
  python: (body) => [
    "python3",
    ["-c", `import json, os\ninput = json.loads(os.environ["INPUT"])\n${body}`],
  ],
};

const plain = (value: unknown) =>
  typeof value === "string" ? value : JSON.stringify(value);

const cut = (text: string) =>
  text.length > MOST_TEXT
    ? `${text.slice(0, MOST_TEXT)}\n… cut at ${MOST_TEXT / 1000} KB`
    : text;

export type ToolRun = { text: string; failed: boolean };

export async function runTool(
  tool: MadeToolFile,
  input: Record<string, unknown>,
  {
    path,
    cwd,
    env,
    signal,
  }: {
    /** Its file, whose folder the script knows as TOOL_DIR. */
    path: string;
    cwd: string;
    env: Readonly<Record<string, string>>;
    signal?: AbortSignal | undefined;
  },
): Promise<ToolRun> {
  const limit = AbortSignal.timeout(tool.timeoutMs);
  const [program, args] = PROGRAMS[tool.run](tool.body);
  const { code, out, err } = await runProgram(program, args, {
    cwd,
    signal: signal === undefined ? limit : AbortSignal.any([limit, signal]),
    env: {
      ...env,
      ...Object.fromEntries(
        Object.entries(input).map(([key, value]) => [
          `INPUT_${key.toUpperCase()}`,
          plain(value),
        ]),
      ),
      INPUT: JSON.stringify(input),
      TOOL_DIR: dirname(path),
    },
  });
  if (limit.aborted)
    return {
      text: `It took longer than ${tool.timeoutMs / 1000} s and was stopped.`,
      failed: true,
    };
  if (code !== 0)
    return {
      text: cut([endedWith(code, err.trim()), out.trim()].join("\n").trim()),
      failed: true,
    };
  return { text: cut(out.trim()) || "Done.", failed: false };
}
