// A single question to a model through Claude Code, for Core's own small jobs such as naming a conversation: no tools, no
// saved session, and none of Claude Code's own instructions, so it costs little more than its words.
import { spawn } from "node:child_process";
import { tmpdir } from "node:os";
import { createInterface } from "node:readline";
import type { Logger } from "../../../base/logging/logger.ts";
import { held } from "../../../safety/fence/hold.ts";
import type {
  Api,
  AssistantMessageEventStream,
  Model,
  SimpleStreamOptions,
} from "../../engine/ai.ts";
import { effortOf, tellLimits } from "../models.ts";
import type { Answering } from "../program.ts";
import { emptyAnswer, finish, sayWhole, whyFailed } from "./answer.ts";
import { type Block, blocksOf, type Request, wordsOf } from "./request.ts";

type OneShot = {
  command: string;
  env: Record<string, string>;
  cwd: string;
  model: string;
  effort: string | undefined;
  system: string;
  content: Block[];
  signal: AbortSignal | undefined;
  /** Told what it says of the plan's limits. */
  onLimits?: (info: Record<string, unknown>) => void;
};
export type Reply = {
  text: string;
  failed: boolean;
  usage: Record<string, number>;
};

export function askOnce(asked: OneShot): Promise<Reply> {
  return new Promise((resolve, reject) => {
    const [program, args] = held([
      asked.command,
      [
        "-p",
        ...["--input-format", "stream-json"],
        ...["--output-format", "stream-json"],
        "--verbose",
        ...["--tools", ""],
        ...["--setting-sources", ""],
        "--strict-mcp-config",
        "--disable-slash-commands",
        "--no-session-persistence",
        ...[
          "--system-prompt",
          asked.system.trim() === "" ? "Answer briefly." : asked.system,
        ],
        ...["--model", asked.model],
        ...(asked.effort === undefined ? [] : ["--effort", asked.effort]),
      ],
    ]);
    const child = spawn(program, args, {
      cwd: asked.cwd,
      env: { ...asked.env, CLAUDE_CODE_DISABLE_AUTO_MEMORY: "1" },
      stdio: ["pipe", "pipe", "pipe"],
    });
    let reply: Reply | undefined;
    let errors = "";
    const stop = () => child.kill("SIGTERM");
    asked.signal?.addEventListener("abort", stop, { once: true });
    child.stdin.on("error", () => {});
    child.stderr.on("data", (part: Buffer) => {
      errors = (errors + part.toString("utf8")).slice(-2000);
    });
    createInterface({ input: child.stdout }).on("line", (line) => {
      if (!line.startsWith('{"') || !/"(result|rate_limit_event)"/.test(line))
        return;
      const said = JSON.parse(line) as {
        type: string;
        result?: string;
        is_error?: boolean;
        usage?: Record<string, number>;
        rate_limit_info?: Record<string, unknown>;
      };
      if (said.type === "rate_limit_event")
        asked.onLimits?.(said.rate_limit_info ?? {});
      if (said.type !== "result") return;
      reply = {
        text: said.result ?? "",
        failed: said.is_error === true,
        usage: said.usage ?? {},
      };
      child.stdin.end();
    });
    child.on("error", reject);
    child.on("close", () => {
      asked.signal?.removeEventListener("abort", stop);
      if (reply !== undefined) resolve(reply);
      else
        reject(new Error(errors.trim() || "Claude Code ended with no answer."));
    });
    child.stdin.write(
      `${JSON.stringify({ type: "user", message: { role: "user", content: asked.content }, parent_tool_use_id: null })}\n`,
    );
  });
}

/** One of Core's own small questions, such as a title: a process of its own, which nothing is saved of. */
export async function answerOnce(
  { command, env, account }: Answering,
  model: Model<Api>,
  request: Request,
  options: SimpleStreamOptions | undefined,
  out: AssistantMessageEventStream,
  log: Logger,
): Promise<void> {
  const reply = await askOnce({
    command,
    env,
    cwd: tmpdir(),
    model: model.id,
    effort: effortOf(model, options),
    system: request.instructions,
    content: request.messages.flatMap((message): Block[] =>
      message.role === "system"
        ? []
        : message.role === "assistant"
          ? [{ type: "text", text: wordsOf(message.content) }]
          : blocksOf(message),
    ),
    signal: options?.signal,
    onLimits: (info) => tellLimits(info, account, model, options, log),
  });
  const answer = emptyAnswer(model);
  const { usage } = answer;
  usage.input = reply.usage.input_tokens ?? 0;
  usage.output = reply.usage.output_tokens ?? 0;
  usage.cacheRead = reply.usage.cache_read_input_tokens ?? 0;
  usage.cacheWrite = reply.usage.cache_creation_input_tokens ?? 0;
  usage.totalTokens =
    usage.input + usage.output + usage.cacheRead + usage.cacheWrite;
  if (reply.failed) return finish(out, answer, "error", whyFailed(reply.text));
  sayWhole(out, answer, reply.text);
  finish(out, answer, "stop");
}
