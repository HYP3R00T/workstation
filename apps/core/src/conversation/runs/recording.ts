// Writes each call of an agent's down in the record (base/storage/run-record.ts): what ran, in whose conversation, whose
// message it answers and how it ended. Calls that were refused or stopped are in it too.
import {
  ANSWERED_BY,
  type AnsweredBy,
  type AskAnswer,
  type AskQuestion,
  type QuestionInfo,
  questionKey,
} from "@workstation/protocol";
import { callOf } from "../../agent/tools/ask.ts";
import { answerSummary } from "../../agent/tools/ask-check.ts";
import { redactKeys } from "../../base/logging/redact.ts";
import { maskSecrets } from "../../base/secrets/store.ts";
import { given } from "../../base/shared/given.ts";
import type { Recorded, RunRecord } from "../../base/storage/run-record.ts";
import {
  type ConversationId,
  defineExtension,
  type HookApi,
  hook,
  ToolTask,
} from "../../models/engine/durable.ts";
import { context } from "../host/part.ts";
import type { HostParts } from "../host/parts.ts";
import { askedBy } from "../usage/spending.ts";
import type { StoredQuestion } from "../workspace/workspace.ts";
import { heldBy } from "./held-by.ts";

const PAGE = 100;
/** The longest one argument is kept, but for a command: that is kept as far as the record goes. */
const ARGUMENT = 500;
/** Diagnostics of calls that never ran, or were cut off. */
const ENDED: Record<string, "refused" | "stopped"> = {
  blocked: "refused",
  aborted: "stopped",
  abandoned: "stopped",
  interrupted: "stopped",
  restart_limit: "stopped",
};

/** A command as it is, other arguments by name. */
function wordsOf(args: Readonly<Record<string, unknown>>): string {
  return Object.entries(args)
    .map(([name, value]) => {
      const text =
        typeof value === "string" ? value : (JSON.stringify(value) ?? "");
      if (name === "command" || name === "code") return text;
      return `${name}: ${text.length > ARGUMENT ? `${text.slice(0, ARGUMENT)}… (${text.length} characters)` : text}`;
    })
    .join("\n");
}

/** Without saved secrets, and without what looks like a key. */
const clean = ({ env }: HostParts, text: string): string =>
  redactKeys(maskSecrets(text, env.secrets?.allValues() ?? {}));

/** One step of an agent's, or of a helper inside its Claude Code, with why where it did not come to its end. */
export function ran(
  parts: HostParts,
  id: number,
  step: Pick<Recorded, "asked" | "call" | "subject" | "helper"> & {
    tool: string;
    args: Readonly<Record<string, unknown>>;
    outcome: "done" | "failed" | "stopped" | "refused";
    /** What it came to. Kept only where something went wrong. */
    said: string;
  },
): void {
  const { tool, args, outcome, said, ...rest } = step;
  const by = heldBy(said, outcome);
  parts.env.record.add({
    kind: "ran",
    who: parts.store.senderOf(id).name ?? `Conversation ${id}`,
    conversationId: id,
    text: maskSecrets(wordsOf(args), parts.env.secrets?.allValues() ?? {}),
    ...{ tool, outcome, ...rest },
    ...given({
      heldBy: by,
      why:
        (outcome === "done" && by === undefined) || said.trim() === ""
          ? undefined
          : clean(parts, said),
    }),
  });
}

/** A question as it was put: its title, its message, and what could be chosen, with the reasons. */
const wholeQuestion = ({ title, message, options, fields }: AskQuestion) =>
  [
    title,
    message,
    ...(options ?? []).map(
      ({ label, reason }) =>
        `- ${label}${reason === undefined ? "" : `: ${reason}`}`,
    ),
    ...(fields ?? []).map(({ label }) => `- ${label}`),
  ]
    .filter((part) => part !== undefined)
    .join("\n");

/** Keeps a question that no longer waits. With `answer` it has all of it; else what the workspace still knows. */
function noteQuestion(
  parts: HostParts,
  item: Pick<
    StoredQuestion,
    "key" | "conversationId" | "question" | "askedAt" | "savedAt"
  >,
  resolution: NonNullable<QuestionInfo["resolution"]>,
  answer?: AskAnswer,
): void {
  const { question, conversationId, key } = item;
  // What was typed for a secret is in the answer, and never in its label.
  const secret = question.kind === "secret";
  const said =
    secret || answer?.value === undefined
      ? resolution.label
      : answerSummary(question, answer);
  const note = secret ? undefined : answer?.note?.trim() || undefined;
  parts.env.record.asked.add(
    {
      key,
      conversation: conversationId,
      who:
        parts.store.senderOf(conversationId).name ??
        `Conversation ${conversationId}`,
      at: item.askedAt,
      ended: resolution.at,
      outcome: resolution.outcome,
      text: clean(parts, wholeQuestion(question)),
      saved: item.savedAt !== undefined,
      ...given({
        answer: said === undefined ? undefined : clean(parts, said),
        note: note === undefined ? undefined : clean(parts, note),
      }),
    },
    answer !== undefined,
  );
}

/** Writes down the questions that no longer wait, before the workspace forgets them; one that is there stays as it is. */
export function settledQuestions(parts: HostParts): () => void {
  let seen: readonly StoredQuestion[] | undefined;
  return () => {
    const { questions } = parts.store.state;
    if (questions === undefined || questions === seen) return;
    seen = questions;
    for (const item of questions)
      if (
        item.resolution !== undefined &&
        !parts.env.record.asked.has(item.key)
      )
        noteQuestion(parts, item, item.resolution);
  };
}

export function recordPoints(host: () => HostParts | undefined) {
  /** Who asked for the run under way, for one too long to read back to its start at every call. */
  const asking = new Map<number, { since: number; name: string | undefined }>();

  /** A call's arguments as it runs with them, which a hook may have changed. */
  const running = new Map<string, Readonly<Record<string, unknown>>>();

  async function askerOf(parts: HostParts, id: number) {
    const since = parts.runs.activity.get(id)?.since ?? 0;
    const entries = await parts.env.harness.commit(
      (tx) =>
        tx.scanEntries(
          { conversationId: id as ConversationId, order: "descending" },
          PAGE,
        ),
      context,
    );
    const { source, whole } = askedBy(entries.items);
    const known = asking.get(id);
    if (
      source === undefined &&
      !whole &&
      known !== undefined &&
      known.since === since
    )
      return known.name;
    const name =
      source === undefined
        ? undefined
        : source.kind === "owner"
          ? "You"
          : (source.name ?? source.id ?? source.kind);
    asking.set(id, { since, name });
    return name;
  }

  return defineExtension({
    name: "workstation-record",
    hooks: [
      hook(ToolTask, {
        beforeTool: (call, api) => {
          running.set(`${api.conversationId}:${call.id}`, call.arguments);
          return undefined;
        },
        afterTool: async (call, result, api: HookApi) => {
          const parts = host();
          if (parts === undefined) return undefined;
          const id = Number(api.conversationId);
          const key = `${id}:${call.id}`;
          const args = running.get(key) ?? call.arguments;
          running.delete(key);
          const code = result.diagnostics?.find(
            (item) => ENDED[item.code ?? ""] !== undefined,
          )?.code;
          const outcome =
            ENDED[code ?? ""] ?? (result.isError === true ? "failed" : "done");
          const asked = await askerOf(parts, id).catch(() => undefined);
          const said = [
            ...(result.output ?? []).map((part) =>
              part.type === "text" ? part.text : "",
            ),
            ...(result.diagnostics ?? []).map(({ message }) => message),
            // What Claude Code was told beside the result.
            parts.env.claude?.code.notedOn(call.id) ?? "",
          ].filter((text) => text !== "");
          ran(parts, id, {
            ...{ tool: call.name, args, outcome, said: said.join("\n") },
            ...given({
              asked,
              call: call.id,
              subject: parts.env.tools.agreedAs(call.name),
            }),
          });
          return undefined;
        },
      }),
    ],
  });
}

/** "Given in: desktop app, signed in 2026-12-23 21:06 (3fa9…)". */
export const givenIn = ({
  client,
  session,
  signedInAt,
}: AnsweredBy): string => {
  const from = `Given in: ${ANSWERED_BY[client]}`;
  if (session === undefined || signedInAt === undefined) return from;
  const at = new Date(signedInAt).toLocaleString("sv").slice(0, 16);
  return `${from}, signed in ${at} (${session})`;
};

/** The owner's answer to a question, with what was asked. What was typed for a secret is not in its label. */
export function answered(
  parts: HostParts,
  asked: {
    conversationId: number;
    callId: string;
    question: AskQuestion;
    answer: AskAnswer;
    askedAt?: number | undefined;
    savedAt?: number | undefined;
  },
  resolution: NonNullable<QuestionInfo["resolution"]>,
): void {
  const { env, store } = parts;
  const { outcome, label, by } = resolution;
  const { savedAt } = asked;
  noteQuestion(
    parts,
    {
      ...{ key: questionKey(asked), question: asked.question },
      ...{ conversationId: asked.conversationId },
      askedAt: asked.askedAt ?? resolution.at,
      ...given({ savedAt }),
    },
    resolution,
    asked.answer,
  );
  if (outcome !== "answered" && outcome !== "declined") return;
  const { conversationId, question } = asked;
  env.record.add({
    kind: outcome === "answered" && asked.answer.value !== false ? "yes" : "no",
    who: "You",
    conversationId,
    text: [
      question.title,
      question.message,
      `Answer: ${label}`,
      by && givenIn(by),
    ]
      .filter((part) => part !== undefined)
      .join("\n"),
    call: callOf(asked.callId),
    ...given({ asked: store.senderOf(conversationId).name }),
  });
}

/** What the owner changed about what agents and studios may do. */
export function changed(
  record: RunRecord,
  what: string,
  to: unknown,
  by: AnsweredBy,
): void {
  record.add({
    kind: "yes",
    who: "You",
    text: `Set ${what} to ${typeof to === "string" ? to : (JSON.stringify(to) ?? "nothing")}\n${givenIn(by)}`,
  });
}
