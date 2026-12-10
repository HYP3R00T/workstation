// A scripted stand-in for a real model, so Core can be run and tested with no login anywhere.
//
// It answers from what the conversation's last user message says, the same way every time, so a retry after a crash
// writes the same answer again:
// - a message containing "tool" makes it call the `stub_report` tool, which streams a long output slowly, then answer;
// - a message containing "short" gets a one-line answer;
// - anything else gets a long answer, streamed at `tokensPerSecond`.
import type { Message } from "@earendil-works/pi-ai";
import {
  type FauxResponseFactory,
  fauxAssistantMessage,
  fauxProvider,
  fauxText,
  fauxToolCall,
} from "@earendil-works/pi-ai/providers/faux";
import { defineExtension, defineTool } from "@earendil-works/pi-durable";
import { num, obj } from "@earendil-works/pi-schema";

export const STUB_PROVIDER = "stub";
export const STUB_MODEL = "stub-1";

const PARAGRAPH =
  "This is the stub model writing a long answer, so that streaming, paging and recovery can be seen and tested " +
  "without a real provider. Each paragraph is the same length and says which one it is, which makes a cut-off " +
  "answer easy to spot. Nothing here comes from a real model.";

export function longAnswer(prompt: string, paragraphs = 12): string {
  const parts = [`You wrote: "${prompt.slice(0, 200)}".`];
  for (let index = 1; index <= paragraphs; index++)
    parts.push(`Paragraph ${index} of ${paragraphs}. ${PARAGRAPH}`);
  return parts.join("\n\n");
}

function textOf(message: Message): string {
  if (typeof message.content === "string") return message.content;
  return message.content
    .map((block) => (block.type === "text" ? block.text : ""))
    .join("");
}

/** The message the stub answers: the newest one that is not an assistant message a crash or an error cut off. */
function lastPrompt(messages: readonly Message[]): Message | undefined {
  for (let index = messages.length - 1; index >= 0; index--) {
    const message = messages[index];
    if (message === undefined) continue;
    if (
      message.role === "assistant" &&
      (message.stopReason === "aborted" || message.stopReason === "error")
    )
      continue;
    return message;
  }
  return undefined;
}

const answer: FauxResponseFactory = (context) => {
  const last = lastPrompt(context.messages);
  if (last?.role === "toolResult") {
    const lines = textOf(last).split("\n").filter(Boolean).length;
    return fauxAssistantMessage(
      `The report tool finished and printed ${lines} lines. ${PARAGRAPH}`,
    );
  }
  if (last?.role !== "user")
    return fauxAssistantMessage(
      "There is nothing for the stub model to answer.",
    );
  const prompt = textOf(last);
  if (/\btool\b/i.test(prompt)) {
    return fauxAssistantMessage(
      [
        fauxText("Running the report tool."),
        fauxToolCall("stub_report", { lines: 400 }),
      ],
      {
        stopReason: "toolUse",
      },
    );
  }
  if (/\bshort\b/i.test(prompt))
    return fauxAssistantMessage(`Short answer to: ${prompt.slice(0, 200)}`);
  return fauxAssistantMessage(longAnswer(prompt));
};

export function createStubProvider(options: { tokensPerSecond: number }) {
  const faux = fauxProvider({
    provider: STUB_PROVIDER,
    models: [{ id: STUB_MODEL, name: "Stub model" }],
    ...(options.tokensPerSecond > 0
      ? { tokensPerSecond: options.tokensPerSecond }
      : {}),
  });
  // The faux provider answers from a queue. Keep one step in it, always: each step queues the next before it answers.
  const step: FauxResponseFactory = (...args) => {
    faux.appendResponses([step]);
    return answer(...args);
  };
  faux.setResponses([step]);
  return { ...faux.provider, name: "Stub model" };
}

/** A tool that prints numbered lines slowly: a long output, for previews and for crashes in the middle of a tool. */
export function createStubTools(options: { lineDelayMs: number }) {
  const report = defineTool({
    name: "stub_report",
    description: "Print a numbered report of the given number of lines.",
    parameters: obj({ lines: num() }),
    replay: "safe",
    execute: async (args, api) => {
      const lines = Math.max(1, Math.min(5000, Math.floor(args.lines)));
      for (let line = 1; line <= lines; line++) {
        api.output(
          `line ${String(line).padStart(4, "0")}: the stub tool reports progress on its long task\n`,
        );
        if (options.lineDelayMs > 0)
          await new Promise((resolve) =>
            setTimeout(resolve, options.lineDelayMs),
          );
      }
      return {};
    },
  });
  return defineExtension({ name: "workstation-stub", tools: [report] });
}
