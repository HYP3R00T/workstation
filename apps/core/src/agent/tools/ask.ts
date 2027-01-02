// `ask_human`: the agent asks the owner a question and waits for the answer without holding a process. The call parks
// on a Durable signal, so the question survives a restart; the web app shows it as a card and Core delivers the
// answer with `harness.signal()`. The design is docs/develop/agents.md.

import type {
  AbilityCard,
  AskAnswer,
  AskQuestion,
} from "@workstation/protocol";
import { given } from "../../base/shared/given.ts";
import type { Context } from "../../models/engine/chord-context.ts";
import {
  type ConversationId,
  defineExtension,
  defineSignal,
  defineTool,
  type Extension,
  type ToolExecutionApi,
  type Tx,
  wrapTool,
} from "../../models/engine/durable.ts";
import {
  arr,
  bool,
  map,
  num,
  obj,
  oneOf,
  opt,
  str,
  union,
} from "../../models/engine/schema.ts";
import type { ToolGroupEntry } from "../../models/engine/tool-group.ts";
import { decisionText, parseQuestion, resultText } from "./ask-check.ts";
import { withCard } from "./card.ts";

export const ASK_TOOL = "ask_human";

/** The owner's answer, delivered to the parked call under the key `answer`. */
export const AskSignal = defineSignal({
  name: "workstation.ask-answer",
  version: 1,
  schema: obj({
    outcome: oneOf(["answered", "declined", "discuss"]),
    value: opt(
      union([
        str(),
        arr(str()),
        bool(),
        map(union([str(), num(), bool(), arr(str())])),
      ]),
    ),
    note: opt(str()),
  }),
});

/** The signal keys of what a call can wait for besides `ask_human`'s answer: a hook's question, and its tool's own. */
export const HOOK_SIGNAL = "hook";
export const OWN_SIGNAL = "own";
export type HeldBy = typeof HOOK_SIGNAL | typeof OWN_SIGNAL;
const HELD_BY: readonly HeldBy[] = [HOOK_SIGNAL, OWN_SIGNAL];

/** The id of the question that holds a call back: one answer must never serve both of a call's questions. */
export const heldId = (callId: string, by: HeldBy): string => `${callId}#${by}`;

/** The key a waiting question's answer goes to. */
export const answerKey = (askId: string): string =>
  HELD_BY.find((by) => askId.endsWith(`#${by}`)) ?? "answer";

/** The call a waiting question is about. */
export const callOf = (askId: string): string => {
  const by = answerKey(askId);
  return by === "answer" ? askId : askId.slice(0, -by.length - 1);
};

const FIELD_KINDS = [
  "text",
  "long",
  "number",
  "date",
  "single",
  "multi",
  "confirm",
] as const;

/** A choice, as every conversation may offer it. */
const option = {
  id: str(),
  label: str(),
  reason: opt(
    str({ description: "Your argument for this option, shown under it." }),
  ),
};
const CHOICES = { description: "The choices, for single and multi." };

const FIELDS = {
  title: str({ description: "The question, short." }),
  message: opt(str({ description: "Context the owner needs to answer." })),
  kind: oneOf(["text", "single", "multi", "confirm", "form"], {
    description:
      "text: a written answer; single: pick one option; multi: pick any number; confirm: yes or no; form: several fields at once.",
  }),
  fields: opt(
    arr(
      obj({
        id: str(),
        label: str(),
        kind: oneOf(FIELD_KINDS),
        options: opt(arr(obj({ id: str(), label: str() }))),
        optional: opt(bool()),
        value: opt(
          union([str(), num(), bool(), arr(str())], {
            description: "What it starts with.",
          }),
        ),
      }),
      { description: "The fields of a form. The answer is JSON by field id." },
    ),
  ),
  options: opt(arr(obj(option), CHOICES)),
  allowOther: opt(
    bool({
      description:
        "Let the owner write an answer of their own instead of picking.",
    }),
  ),
  path: opt(
    str({
      description: "A file the owner should look at before answering.",
    }),
  ),
};

/** With the fields for one who leads others: a protected action's decision, and a question of an agent it started. */
const Parameters = obj({
  ...FIELDS,
  options: opt(
    arr(
      obj({
        ...option,
        effect: opt(
          oneOf(["approve", "hold", "decline"], {
            description:
              "For a question about a protected action: approve lets it run, hold keeps it from running until a later explicit approval, decline refuses it. Leave out for an ordinary choice.",
          }),
        ),
      }),
      CHOICES,
    ),
  ),
  revision: opt(
    str({
      description:
        "The artifact revision an approval covers, such as a commit or a file hash. The answer then applies to that revision only.",
    }),
  ),
  agent: opt(
    num({
      description:
        "The background agent ID whose reported question this is. Core links the question to that agent's wait and delivers the owner's decision to it once, so do not message it yourself for this decision. A linked question does not pause you: the call returns at once and you go on.",
    }),
  ),
});

/** A coordinator's question linked to the wait of the background agent that reported it. */
export type WorkerLink = { anchor: number; child: number };

/** How Core took a linked question: held without a wait, still waiting (asked before questions stopped waiting), or refused. */
export type HeldQuestion = "held" | "waiting" | { refused: string };

/**
 * Filled in by the background agents module (which this one cannot import without a cycle): checks that a background
 * agent of this conversation is waiting on a question, and hands it the owner's decision through its message path.
 * `hold` is filled in by the conversation host: it keeps a linked question for the owner without the asking call
 * waiting on it, so the coordinator goes on working, and delivers the answer to the worker itself.
 */
export const workerDecisions: {
  link: (
    api: ToolExecutionApi,
    anchor: number,
    context: Context,
  ) => Promise<WorkerLink | string>;
  forward: (
    api: ToolExecutionApi,
    link: WorkerLink,
    decision: { conversationId: number; text: string },
    context: Context,
  ) => Promise<void>;
  hold: (question: {
    conversationId: number;
    callId: string;
    question: AskQuestion;
    link: WorkerLink;
  }) => Promise<HeldQuestion>;
} = {
  link: async () => "Background agents are not available here.",
  forward: async () => {},
  hold: async () => "waiting",
};

/** The background agent a question's arguments link it to, if any. */
export function linkedAgent(args: unknown): number | undefined {
  if (typeof args !== "object" || args === null) return undefined;
  const agent = (args as Record<string, unknown>).agent;
  return typeof agent === "number" && Number.isInteger(agent) && agent > 0
    ? agent
    : undefined;
}

/** A question's identity: kind, title, message and options, so a reworded question counts as new. */
function sameQuestion(a: AskQuestion, b: AskQuestion): boolean {
  const norm = (q: AskQuestion) =>
    JSON.stringify([
      q.kind,
      q.title.trim().toLowerCase(),
      (q.message ?? "").trim().toLowerCase(),
      (q.options ?? []).map((option) => [option.id, option.label]),
      (q.fields ?? []).map((field) => [field.id, field.label]),
    ]);
  return norm(a) === norm(b);
}

/** How far back to look: entries, newest first, until the person's last message. */
const LOOK_BACK = 200;

/**
 * The text an identical question got since the person's last message, or undefined. Only answered results count: a
 * question that failed or was declined may be asked again after they say so.
 */
async function answeredBefore(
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

const CARD: AbilityCard = {
  use: "A choice that is the person's, or a step that cannot be undone.",
  avoid:
    "What you can find out or safely decide yourself, or whether to go on with what they asked for.",
};

export const askTool = defineTool({
  name: ASK_TOOL,
  description: withCard(
    'Ask the person on a card they answer with a press, and wait for the answer. Ask here, not in the text of your reply, whenever you need an answer to go on: confirm for yes or no, single to pick one, multi to pick several, text for words of their own, form for several questions at once, never one card after another. When you can name the likely answers, give them as options, your recommendation first, each with a short reason, such as: kind single, title "Where should exports be saved?", options "Downloads" (reason: "where you look for them today") and "The project\'s folder" (reason: "stays with the work, but shows up in git"). Once they answer, act on it; they can also decline, or reply in the chat. Never ask for a password or key here: ask_secret does that.',
    CARD,
  ),
  parameters: Parameters,
  // The call runs again when the answer arrives, and only reads what was stored.
  replay: "safe",
  async execute(args, api, context) {
    const question = parseQuestion(args);
    if (typeof question === "string")
      return { output: [{ type: "text", text: question }], isError: true };
    // A question a background agent reported is linked to that agent's wait before the owner sees it.
    const agent = linkedAgent(args);
    let link: WorkerLink | undefined;
    if (agent !== undefined) {
      const remembered = await api.memo<WorkerLink | null>(
        "worker-link",
        context,
      );
      if (remembered === undefined) {
        const found = await workerDecisions.link(api, agent, context);
        if (typeof found === "string")
          return { output: [{ type: "text", text: found }], isError: true };
        link = (await api.memo("worker-link", found, context)) ?? found;
      } else link = remembered ?? undefined;
    }
    const state = await api.readSignal(AskSignal, "answer", context);
    if (state?.kind === "value") {
      const answer = state.value as AskAnswer;
      const text = resultText(question, answer);
      if (link === undefined || answer.outcome === "discuss")
        return {
          output: [{ type: "text", text }],
          // For a run of steps, which asks for itself (made/flow.ts).
          details: {
            outcome: answer.outcome,
            ...given({ value: answer.value, note: answer.note }),
          },
        };
      // The decision goes to the worker that is waiting on it, once: the task key keeps a rerun from sending it again.
      await workerDecisions.forward(
        api,
        link,
        {
          conversationId: Number(api.conversationId),
          text: decisionText(question, answer),
        },
        context,
      );
      return {
        output: [
          {
            type: "text",
            text: `${text}\nCore delivered this decision to background agent ${link.anchor}, which resumes with it; its report comes back to you as a message. Do not message it again for this decision.`,
          },
        ],
      };
    }
    if (state !== undefined)
      return {
        output: [{ type: "text", text: "The question expired unanswered." }],
        isError: true,
      };
    // A linked question does not hold the coordinator: Core keeps it for the owner and hands the answer to the worker,
    // so the coordinator's own work, Athena's handoffs and other workers' reports go on meanwhile.
    if (link !== undefined) {
      const held = await workerDecisions.hold({
        conversationId: Number(api.conversationId),
        callId: api.callId,
        question,
        link,
      });
      if (typeof held === "object")
        return {
          output: [{ type: "text", text: held.refused }],
          isError: true,
        };
      if (held === "held")
        return {
          output: [
            {
              type: "text",
              text: `Asked the owner: the question card waits in Athena and in this project, and you do not wait on it. When they answer, Core delivers the decision to background agent ${link.anchor} once, and its report comes back to you as a message. Do not message it about this decision, and do not ask this again. Go on with other work, or end your turn.`,
            },
          ],
        };
      return { kind: "sleep", signals: [AskSignal.key("answer")] };
    }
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

/**
 * The same tool without those fields, for a conversation that leads no others. Open, so that a question asked before
 * with one of them can still be answered.
 */
const plainAsk: Extension = defineExtension({
  name: "workstation-ask-plain",
  wraps: [
    wrapTool(askTool, (tool) => ({
      ...tool,
      parameters: obj(FIELDS, { open: true }) as typeof tool.parameters,
    })),
  ],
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
        card: CARD,
      },
    ],
    extension,
    plain: plainAsk,
    registrations: [askTool],
  };
}
