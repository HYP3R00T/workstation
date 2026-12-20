// `ask_human`: the agent asks the owner a question and waits for the answer without holding a process. The call parks
// on a Durable signal, so the question survives a restart; the web app shows it as a card and Core delivers the
// answer with `harness.signal()`. The design is docs/discovery/approvals-durable-mechanism.md, "Input requests".

import type { AskAnswer, AskQuestion } from "@workstation/protocol";
import {
  type ConversationId,
  defineExtension,
  defineSignal,
  defineTool,
  type Tx,
} from "../engine/durable.ts";
import { arr, bool, obj, oneOf, opt, str, union } from "../engine/schema.ts";
import type { ToolGroupEntry } from "./catalog.ts";

export const ASK_TOOL = "ask_human";

/** The owner's answer, delivered to the parked call under the key `answer`. */
export const AskSignal = defineSignal({
  name: "workstation.ask-answer",
  version: 1,
  schema: obj({
    outcome: oneOf(["answered", "declined", "discuss"]),
    value: opt(union([str(), arr(str()), bool()])),
    note: opt(str()),
  }),
});

const Parameters = obj({
  title: str({ description: "The question, short." }),
  message: opt(str({ description: "Context the owner needs to answer." })),
  kind: oneOf(["text", "single", "multi", "confirm"], {
    description:
      "text: a written answer; single: pick one option; multi: pick any number; confirm: yes or no.",
  }),
  options: opt(
    arr(
      obj({
        id: str(),
        label: str(),
        reason: opt(
          str({
            description: "Your argument for this option, shown under it.",
          }),
        ),
      }),
      { description: "The choices, for single and multi." },
    ),
  ),
  allowOther: opt(
    bool({
      description:
        "Let the owner write an answer of their own instead of picking.",
    }),
  ),
});

/** The question as the model wrote it, or why it cannot be asked. */
export function parseQuestion(args: unknown): AskQuestion | string {
  if (typeof args !== "object" || args === null) return "No question.";
  const a = args as Record<string, unknown>;
  const kind = a.kind;
  if (
    typeof a.title !== "string" ||
    a.title.trim() === "" ||
    (kind !== "text" &&
      kind !== "single" &&
      kind !== "multi" &&
      kind !== "confirm")
  )
    return "A question needs a title and a kind: text, single, multi or confirm.";
  const options = Array.isArray(a.options)
    ? a.options.flatMap((option) => {
        if (typeof option !== "object" || option === null) return [];
        const o = option as Record<string, unknown>;
        if (typeof o.id !== "string" || typeof o.label !== "string") return [];
        return [
          {
            id: o.id,
            label: o.label,
            ...(typeof o.reason === "string" ? { reason: o.reason } : {}),
          },
        ];
      })
    : [];
  if ((kind === "single" || kind === "multi") && options.length === 0)
    return `A ${kind} question needs options, each with an id and a label.`;
  if (new Set(options.map((option) => option.id)).size !== options.length)
    return "Option ids must differ.";
  return {
    title: a.title,
    ...(typeof a.message === "string" && a.message !== ""
      ? { message: a.message }
      : {}),
    kind,
    ...(options.length > 0 ? { options } : {}),
    ...(a.allowOther === true ? { allowOther: true } : {}),
  };
}

/** Why an answer does not fit its question, or undefined when it does. */
export function checkAnswer(
  question: AskQuestion,
  answer: AskAnswer,
): string | undefined {
  if (answer.outcome !== "answered") return undefined;
  const { value } = answer;
  const ids = new Set((question.options ?? []).map((option) => option.id));
  const other = question.allowOther === true;
  switch (question.kind) {
    case "text":
      return typeof value === "string" && value.trim() !== ""
        ? undefined
        : "Write an answer.";
    case "confirm":
      return typeof value === "boolean" ? undefined : "Answer yes or no.";
    case "single":
      return typeof value === "string" &&
        (ids.has(value) || (other && value.trim() !== ""))
        ? undefined
        : "Pick one of the options.";
    case "multi":
      return Array.isArray(value) &&
        value.length > 0 &&
        value.every((id) => ids.has(id) || (other && id.trim() !== ""))
        ? undefined
        : "Pick at least one option.";
  }
}

/** What the model reads back. */
function resultText(question: AskQuestion, answer: AskAnswer): string {
  const note =
    answer.note === undefined || answer.note.trim() === ""
      ? ""
      : `\nTheir note: ${answer.note.trim()}`;
  if (answer.outcome === "declined")
    return `The person declined to answer.${note}\nDo not ask this again unless they tell you to; go on without it or end your turn.`;
  if (answer.outcome === "discuss")
    return `The person did not answer this question: they wrote in the chat instead, and their message reaches you next.${note}\nEnd your turn now; ask again later only if the work still cannot go on without it.`;
  const label = (id: string) => {
    const option = question.options?.find((o) => o.id === id);
    return option === undefined
      ? `"${id}" (their own answer)`
      : `${option.label} (${id})`;
  };
  const { value } = answer;
  const said =
    typeof value === "boolean"
      ? value
        ? "Yes"
        : "No"
      : Array.isArray(value)
        ? value.map(label).join(", ")
        : question.kind === "single"
          ? label(value ?? "")
          : (value ?? "");
  if (question.kind === "confirm")
    return value === true
      ? `The person answered: Yes.${note}\nGo ahead now. Do not ask this again.`
      : `The person answered: No.${note}\nDo not do it, and do not ask this again.`;
  return `The person answered: ${said}.${note}\nContinue with the task. Do not ask this again.`;
}

/** A question's identity: kind, title, message and options, so a reworded question counts as new. */
function sameQuestion(a: AskQuestion, b: AskQuestion): boolean {
  const norm = (q: AskQuestion) =>
    JSON.stringify([
      q.kind,
      q.title.trim().toLowerCase(),
      (q.message ?? "").trim().toLowerCase(),
      (q.options ?? []).map((option) => [option.id, option.label]),
    ]);
  return norm(a) === norm(b);
}

/** How far back to look: entries, newest first, until the person's last message. */
const LOOK_BACK = 200;

/**
 * The text an identical question got since the person's last message, or undefined. Only answered results count: a
 * question that failed or was declined may be asked again after they say so.
 */
export async function answeredBefore(
  tx: Tx,
  conversationId: ConversationId,
  callId: string,
  question: AskQuestion,
): Promise<string | undefined> {
  const { items } = await tx.scanEntries(
    { conversationId, order: "descending" },
    LOOK_BACK,
  );
  const results = new Map<string, string>();
  for (const entry of items) {
    const message = entry.model?.[0] as
      | {
          role?: string;
          toolCallId?: string;
          toolName?: string;
          isError?: boolean;
          content?: unknown;
        }
      | undefined;
    if (message?.role === "user") return undefined;
    if (
      message?.role === "toolResult" &&
      message.toolName === ASK_TOOL &&
      message.isError !== true &&
      message.toolCallId !== undefined
    ) {
      const text = Array.isArray(message.content)
        ? message.content
            .map((block: { type?: string; text?: string }) =>
              block.type === "text" ? (block.text ?? "") : "",
            )
            .join("")
        : "";
      if (/^The person answered:/.test(text))
        results.set(message.toolCallId, text.split("\n")[0] ?? text);
    }
    if (message?.role === "assistant" && Array.isArray(message.content))
      for (const block of message.content as {
        type?: string;
        id?: string;
        name?: string;
        arguments?: unknown;
      }[]) {
        if (
          block.type !== "toolCall" ||
          block.name !== ASK_TOOL ||
          block.id === callId ||
          block.id === undefined
        )
          continue;
        const answered = results.get(block.id);
        if (answered === undefined) continue;
        const asked = parseQuestion(block.arguments);
        if (typeof asked !== "string" && sameQuestion(asked, question))
          return answered;
      }
  }
  return undefined;
}

export const askTool = defineTool({
  name: ASK_TOOL,
  description:
    "Pause work you have already started and hold it until the person answers: free text, one or several of your options (give each a reason), or yes or no. It is for the middle of a task, when the work cannot go on without a decision that is theirs. It is not how you talk to the person: your reply is, and ending your turn hands them the conversation. Once they answer, act on it. They can decline, or reply in the chat instead.",
  parameters: Parameters,
  // The call runs again when the answer arrives, and only reads what was stored.
  replay: "safe",
  async execute(args, api, context) {
    const question = parseQuestion(args);
    if (typeof question === "string")
      return { output: [{ type: "text", text: question }], isError: true };
    const state = await api.readSignal(AskSignal, "answer", context);
    if (state?.kind === "value")
      return {
        output: [
          {
            type: "text",
            text: resultText(question, state.value as AskAnswer),
          },
        ],
      };
    if (state !== undefined)
      return {
        output: [{ type: "text", text: "The question expired unanswered." }],
        isError: true,
      };
    // The same question already answered since the person's last message: answer it from there, without asking again.
    const earlier = await api.commit(
      (tx) => answeredBefore(tx, api.conversationId, api.callId, question),
      context,
    );
    if (earlier !== undefined)
      return {
        output: [
          {
            type: "text",
            text: `You already asked this, and the answer stands. ${earlier}\nProceed.`,
          },
        ],
      };
    return { kind: "sleep", signals: [AskSignal.key("answer")] };
  },
});

/** The question tool as a group, on by default: it only asks, and the owner can always decline. */
export function askGroup(): ToolGroupEntry {
  const extension = defineExtension({
    name: "workstation-ask",
    tools: [askTool],
  });
  return {
    id: "ask",
    name: "Questions",
    description: "Ask you a question and wait for your answer.",
    kind: "builtin",
    needsFolder: false,
    tools: [
      {
        name: ASK_TOOL,
        label: "Ask you",
        description:
          "Ask a question: written, pick one, pick several, or yes or no.",
        enabledByDefault: true,
      },
    ],
    extension,
    registrations: [askTool],
  };
}
