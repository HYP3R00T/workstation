// Writes each call of an agent's down in the record (../../storage/run-record.ts): what ran, in whose conversation, whose
// message it answers and how it ended. Calls that were refused or stopped are in it too.
import {
  ANSWERED_BY,
  type AnsweredBy,
  type AskAnswer,
  type AskQuestion,
  type QuestionInfo,
} from "@workstation/protocol";
import {
  type ConversationId,
  defineExtension,
  type HookApi,
  hook,
  ToolTask,
} from "../../engine/durable.ts";
import { maskSecrets } from "../../secrets/store.ts";
import { given } from "../../shared/given.ts";
import type { RunRecord } from "../../storage/run-record.ts";
import { callOf } from "../../tools/ask.ts";
import { context } from "./part.ts";
import type { HostParts } from "./parts.ts";
import { askedBy } from "./spending.ts";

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
          const all = parts.env.secrets?.allValues() ?? {};
          parts.env.record.add({
            kind: "ran",
            who: parts.store.senderOf(id).name ?? `Conversation ${id}`,
            conversationId: id,
            tool: call.name,
            text: maskSecrets(wordsOf(args), all),
            outcome:
              ENDED[code ?? ""] ??
              (result.isError === true ? "failed" : "done"),
            call: call.id,
            ...given({
              asked: await askerOf(parts, id).catch(() => undefined),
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
  { env, store }: HostParts,
  asked: {
    conversationId: number;
    callId: string;
    question: AskQuestion;
    answer: AskAnswer;
  },
  { outcome, label, by }: NonNullable<QuestionInfo["resolution"]>,
): void {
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
