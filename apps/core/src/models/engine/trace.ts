// A conversation's entries as runs: what each one asked, called and spent, and when. Everything comes from what Durable
// stores anyway, so there is nothing to record, and old runs can be read like new ones.
import type { RunTrace, TraceStep } from "@workstation/protocol";
import { given } from "../../base/shared/given.ts";
import type { EntryRecord } from "./durable.ts";
import { toItem } from "./mapping.ts";

/** When the task that wrote an entry ran. */
export type TaskTimes = ReadonlyMap<
  number,
  { startedAt?: number | undefined; endedAt?: number | undefined }
>;

const LINE = 200;
/** `text` on one line, cut short. */
export const oneLine = (text: string) => {
  const line = text.replace(/\s+/g, " ").trim();
  return line.length > LINE ? `${line.slice(0, LINE - 1)}…` : line;
};

/** The runs in these entries, oldest first; both in the order they were written. One without a start is left out. */
export function runsOf(
  conversationId: number,
  entries: readonly EntryRecord[],
  times: TaskTimes,
): RunTrace[] {
  const runs: RunTrace[] = [];
  let run: RunTrace | undefined;
  /** The model asked for tools, so what comes next still belongs to the run. */
  let open = false;
  let end = 0;
  const close = () => {
    if (run !== undefined) run.ms = Math.max(0, end - run.at);
  };
  const calls = new Map<string, { text: string; at: number }>();
  for (const entry of entries) {
    const item = toItem(entry, true);
    const message = entry.model?.[0];
    if (item === undefined) continue;
    const task = times.get(Number(entry.byTaskId));
    if (item.kind === "user") {
      const at = message?.timestamp ?? end;
      if (run !== undefined && (open || run.steps.length === 0)) {
        run.steps.push({
          kind: "note",
          name: "message",
          at,
          text: oneLine(item.text.text),
        });
        continue;
      }
      close();
      const previous = runs.at(-1)?.id;
      run = {
        id: item.id,
        conversationId,
        text: oneLine(item.text.text),
        at,
        ms: 0,
        steps: [],
        ...given({ previous }),
      };
      end = at;
      runs.push(run);
      continue;
    }
    if (run === undefined) continue;
    let step: TraceStep;
    if (item.kind === "assistant") {
      if (message?.role !== "assistant") continue;
      for (const block of message.content)
        if (block.type === "toolCall")
          calls.set(block.id, {
            text: oneLine(JSON.stringify(block.arguments)),
            at: message.timestamp + (message.durationMs ?? 0),
          });
      open = item.stopReason === "toolUse";
      const words = item.blocks.flatMap((block) =>
        block.type === "text" ? [block.text.text] : [],
      );
      const { usage } = message;
      step = {
        kind: "model",
        name: message.model,
        at: message.timestamp,
        ...given({
          ms:
            message.durationMs ??
            (task?.endedAt === undefined
              ? undefined
              : Math.max(0, task.endedAt - message.timestamp)),
          text: oneLine(words.join(" ")) || undefined,
          error:
            item.error ??
            (item.stopReason === "aborted" ? "Stopped." : undefined),
        }),
        input: usage.input + usage.cacheRead + usage.cacheWrite,
        cached: usage.cacheRead,
        output: usage.output,
        cost: usage.cost.total,
      };
    } else if (item.kind === "toolResult") {
      const call = calls.get(item.callId);
      step = {
        kind: "tool",
        name: item.name,
        at: task?.startedAt ?? call?.at ?? message?.timestamp ?? end,
        size: item.output.length,
        ...given({
          ms: item.durationMs,
          text: call?.text,
          error: item.isError ? oneLine(item.output.text) : undefined,
          conversationId: item.conversationId,
        }),
      };
    } else {
      step = {
        kind: "note",
        name: item.entryKind.replace(/^\w+\./, ""),
        at: message?.timestamp ?? end,
        text: oneLine(item.text),
      };
    }
    run.steps.push(step);
    end = Math.max(end, step.at + (step.ms ?? 0));
  }
  close();
  return runs;
}

export const when = (at: number) => new Date(at).toISOString().slice(0, 19);
export const took = (ms: number | undefined) =>
  ms === undefined ? "" : ms < 1000 ? `${ms}ms` : `${(ms / 1000).toFixed(1)}s`;

const sum = (run: RunTrace, of: "input" | "cached" | "output") =>
  run.steps.reduce((total, step) => total + (step[of] ?? 0), 0);

/** A run in one line, for an agent. */
export function showRun(run: RunTrace): string {
  const failed = run.steps.filter((step) => step.error !== undefined).length;
  const tools = run.steps.filter((step) => step.kind === "tool").length;
  return `run ${run.id}  ${when(run.at)}  ${took(run.ms)}  ${run.steps.length - tools} model steps, ${tools} tool calls${failed === 0 ? "" : `, ${failed} failed`}  tokens in ${sum(run, "input")} (cached ${sum(run, "cached")}), out ${sum(run, "output")}  "${run.text}"`;
}

/** A step for an agent: when it began, what it was, and what came of it. */
export function showStep(step: TraceStep, start: number): string {
  const facts = [
    `+${took(Math.max(0, step.at - start))}`,
    step.kind === "model" ? `model ${step.name}` : step.name,
    took(step.ms),
    step.input === undefined
      ? ""
      : `in ${step.input} (cached ${step.cached}), out ${step.output}`,
    step.size === undefined ? "" : `gave ${step.size} characters`,
    step.conversationId === undefined
      ? ""
      : `conversation ${step.conversationId}`,
  ].filter((fact) => fact !== "");
  return [
    facts.join("  "),
    ...(step.text === undefined ? [] : [`    ${step.text}`]),
    ...(step.error === undefined ? [] : [`    Failed: ${step.error}`]),
  ].join("\n");
}
