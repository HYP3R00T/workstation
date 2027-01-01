// What ClaudeCode (claude-code.ts) is made with, and one request on its way through it.
import type { Logger } from "../../base/logging/logger.ts";
import type {
  Api,
  AssistantMessageEventStream,
  Model,
  SimpleStreamOptions,
} from "../engine/ai.ts";
import type { ClaudeProgram } from "./program.ts";
import { cameTo } from "./session/notes.ts";
import {
  type Block,
  blocksOf,
  type Input,
  type Request,
} from "./session/request.ts";
import { neverRan, type StepResult } from "./session/transcript.ts";
import type { Behind } from "./session/under-way.ts";

export type Options = {
  folder: string;
  /** A folder agents can read and not change, for the skills it is given. */
  shared: string;
  program: ClaudeProgram;
  shorten: (command: string) => Promise<string | undefined>;
  log: Logger;
  quietMs?: number;
};

export type Work = {
  key: string;
  conversation: number;
  request: Request;
  model: Model<Api>;
  options: SimpleStreamOptions | undefined;
  out: AssistantMessageEventStream;
  /** What went on behind the turn, and is cut off where its process has to end. */
  behind?: readonly Behind[];
};

/** How long a session without work keeps its process. A helper has mostly answered for good, and many may have run. */
export const quietFor = (helper: boolean): number =>
  helper ? 30_000 : 10 * 60_000;

export const text = (value: string): Block => ({ type: "text", text: value });

export type PictureBlock = { type: "image"; data: string; mimeType: string };

const pictures = (input: Input): Block[] =>
  blocksOf(input).filter(({ type }) => type === "image");

/** The results Claude Code does not have yet, and what was written since. */
export function untoldOf(
  fresh: readonly Input[],
  results: ReadonlyMap<string, StepResult>,
): Block[] {
  return fresh.flatMap((input): Block[] => {
    if (input.role === "user") return blocksOf(input);
    const known = results.get(input.toolCallId);
    return known !== undefined && !neverRan(known)
      ? []
      : [text(cameTo(input.toolName, input.content)), ...pictures(input)];
  });
}
