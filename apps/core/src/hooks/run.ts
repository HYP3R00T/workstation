// Runs one hook on one step, and reads what it wants done. Whatever goes wrong is thrown: the caller writes it down and
// the step goes on without the hook.
import { spawn } from "node:child_process";
import type { HookEffect, HookEvent } from "@workstation/protocol";
import type { Asked, Decided } from "../providers/decisions.ts";
import { type DecisionHook, type Hook, mayDo } from "./file.ts";

/** The step as a hook gets it: a command as JSON on its input, a decision as the text it judges. */
export type HookInput = {
  event: HookEvent;
  conversation?: { id: number; title?: string; project?: string };
  /** The folder the conversation works in. */
  folder?: string;
  /** Set when the step is a helper's. */
  helper?: true;
  /** The message, the helper's task, or the last answer. */
  text?: string;
  /** Who sent the message: owner, agent, schedule or system. */
  from?: string;
  tool?: string;
  arguments?: Record<string, unknown>;
  result?: string;
  failed?: boolean;
};

export type Effects = {
  add?: string;
  /** The new text, or a tool call's new arguments. */
  change?: string | Record<string, unknown>;
  stop?: string;
  ask?: string;
};

export type RunWith = {
  /** Where a command runs. */
  cwd: string;
  decide: (asked: Asked) => Promise<Decided | { error: string }>;
  signal?: AbortSignal | undefined;
};

const MOST_OUTPUT = 200_000;
const MOST_TEXT = 20_000;

const cut = (text: string) =>
  text.length > MOST_TEXT ? `${text.slice(0, MOST_TEXT)}…` : text;

export async function runHook(
  hook: Hook,
  input: HookInput,
  { cwd, decide, signal }: RunWith,
): Promise<Effects> {
  if (hook.action === "text") return { add: hook.body };
  const limit = AbortSignal.timeout(hook.timeoutMs);
  const either =
    signal === undefined ? limit : AbortSignal.any([limit, signal]);
  const late = new Promise<never>((_, reject) => {
    either.addEventListener("abort", () =>
      reject(
        new Error(
          limit.aborted
            ? `It took longer than ${hook.timeoutMs / 1000} s.`
            : "The turn was stopped.",
        ),
      ),
    );
  });
  // Whichever loses the race may still fail later, with nobody waiting for it.
  late.catch(() => {});
  const effects = await Promise.race([
    hook.action === "decision"
      ? judge(hook, input, decide, either)
      : runCommand(hook, input, cwd, either),
    late,
  ]);
  for (const effect of Object.keys(effects) as HookEffect[])
    if (!mayDo(hook.event, effect))
      throw new Error(`A hook on ${hook.event} cannot ${effect}.`);
  return effects;
}

async function judge(
  hook: DecisionHook,
  input: HookInput,
  decide: RunWith["decide"],
  signal: AbortSignal,
): Promise<Effects> {
  const { event: _event, conversation: _conversation, ...step } = input;
  const decided = await decide({
    about: input.tool === undefined ? (input.text ?? "") : JSON.stringify(step),
    questions: {
      hook: {
        type: "bool",
        instructions: hook.body,
        criteria: { true: "yes", false: "no" },
      },
    },
    signal,
  });
  if ("error" in decided) throw new Error(decided.error);
  const answer = decided.answers.hook;
  return answer?.type === "bool" && answer.answer
    ? { [hook.then]: hook.say }
    : {};
}

/** What a command's output asks for: a JSON object of effects, else text to add. */
export function readOutput(output: string): Effects {
  const text = output.trim();
  if (text === "") return {};
  let said: unknown;
  try {
    said = JSON.parse(text);
  } catch {
    return { add: cut(text) };
  }
  if (typeof said !== "object" || said === null || Array.isArray(said))
    return { add: cut(text) };
  const effects: Effects = {};
  for (const [key, value] of Object.entries(said)) {
    if (value === null || value === undefined) continue;
    if (key === "change") {
      if (typeof value !== "string" && typeof value !== "object")
        throw new Error('"change" is the new text or the new arguments.');
      effects.change = value as string | Record<string, unknown>;
    } else if (key === "add" || key === "stop" || key === "ask") {
      if (typeof value !== "string") throw new Error(`"${key}" is a text.`);
      if (value.trim() !== "") effects[key] = cut(value.trim());
    } else throw new Error(`It answered "${key}", which means nothing here.`);
  }
  return effects;
}

/** Exit code 2 stops the step, with what the command wrote as the reason; any other failure is the hook's own. */
function runCommand(
  hook: Hook,
  input: HookInput,
  cwd: string,
  signal: AbortSignal,
): Promise<Effects> {
  return new Promise((resolve, reject) => {
    // A group of its own, so what it started ends with it.
    const child = spawn("bash", ["-c", hook.body], { cwd, detached: true });
    const end = () => {
      if (child.pid === undefined) return;
      try {
        process.kill(-child.pid, "SIGKILL");
      } catch {
        // It ended already.
      }
    };
    signal.addEventListener("abort", end);
    if (signal.aborted) end();
    let out = "";
    let err = "";
    child.stdout.setEncoding("utf8").on("data", (text: string) => {
      if (out.length < MOST_OUTPUT) out += text;
    });
    child.stderr.setEncoding("utf8").on("data", (text: string) => {
      if (err.length < MOST_OUTPUT) err += text;
    });
    child.stdin.on("error", () => {}); // It need not read its input.
    child.stdin.end(`${JSON.stringify(input)}\n`);
    child.on("error", reject);
    child.on("exit", end);
    child.on("close", (code) => {
      signal.removeEventListener("abort", end);
      if (code === 2) {
        resolve({ stop: cut(err.trim() || out.trim() || "It said no.") });
        return;
      }
      if (code !== 0) {
        reject(
          new Error(
            `It ended with code ${code}${err.trim() === "" ? "" : `: ${cut(err.trim())}`}`,
          ),
        );
        return;
      }
      try {
        resolve(readOutput(out));
      } catch (error) {
        reject(error as Error);
      }
    });
  });
}
