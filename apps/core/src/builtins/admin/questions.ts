// admin_questions: the questions waiting for the owner, answered only with the owner's words.

import type { AskAnswer, AskQuestion } from "@workstation/protocol";
import { obj, oneOf, opt, str } from "../../engine/schema.ts";
import { readOwnerRequest } from "../../tools/agent/owner-request.ts";
import { adminTool } from "./tool.ts";

/** The owner's words as an answer value: an option by its id or label, yes or no, or the text itself. */
function answerFrom(
  question: AskQuestion,
  raw: string,
): { value: NonNullable<AskAnswer["value"]> } | { error: string } {
  const said = raw.trim();
  const plain = said.toLowerCase();
  if (said === "") return { error: "Give the owner's answer." };
  switch (question.kind) {
    case "text":
      return { value: said };
    case "confirm":
      if (["yes", "y", "true"].includes(plain)) return { value: true };
      if (["no", "n", "false"].includes(plain)) return { value: false };
      return { error: "This question takes yes or no." };
    case "single": {
      const option = question.options?.find(
        (item) =>
          item.id.toLowerCase() === plain || item.label.toLowerCase() === plain,
      );
      if (option !== undefined) return { value: option.id };
      return {
        error: `Name one option exactly: ${(question.options ?? []).map((item) => `${item.id} (${item.label})`).join(", ")}.`,
      };
    }
    default:
      return { error: "This question is answered on its card." };
  }
}

export const adminQuestions = adminTool({
  name: "admin_questions",
  globalOnly: true,
  label: "Questions",
  summary:
    "List, save for later, reopen or answer the owner's questions from projects.",
  description:
    "The owner's questions from projects and workers, shared with their cards. list: the waiting and saved ones with their keys. save: set one aside when the owner says they will answer later (nothing reaches the work). reopen: bring a saved one back. answer: submit the owner's explicit answer from their current message, only when both the question and the answer are unambiguous; with several plausible questions, list them and let the owner choose. A vague acknowledgement is not an answer. Only for the global coordinator.",
  parameters: obj({
    action: oneOf(["list", "save", "reopen", "answer"]),
    key: opt(str({ description: "save, reopen, answer: the question's key." })),
    value: opt(
      str({
        description:
          "answer: an option's id or label, yes or no, or the written answer, as the owner gave it.",
      }),
    ),
  }),
  replay: "safe",
  act: async (args, w, ops, api, context) => {
    const open = (w.workspace.questions ?? []).filter(
      (item) => item.state !== "resolved",
    );
    if (args.action === "list") {
      if (open.length === 0) return "No questions are waiting.";
      return open
        .map((item) => {
          const where = [item.projectName, item.origin.title]
            .filter((part) => part !== undefined && part !== "")
            .join(" · ");
          const choices =
            item.question.options === undefined
              ? item.question.kind === "confirm"
                ? " Choices: yes, no."
                : ""
              : ` Choices: ${item.question.options.map((option) => `${option.id} (${option.label})`).join(", ")}.`;
          return `${item.key} [${item.state}] ${where}: ${item.title}${choices}`;
        })
        .join("\n");
    }
    const found = open.find((item) => item.key === args.key?.trim());
    if (found === undefined) {
      const resolved = (w.workspace.questions ?? []).find(
        (item) => item.key === args.key?.trim(),
      );
      throw new Error(
        resolved === undefined
          ? "No such question. Use action list for the keys."
          : "That question is no longer waiting.",
      );
    }
    if (args.action === "save" || args.action === "reopen") {
      await ops.host.questions.saveQuestion(
        found.conversationId,
        found.callId,
        args.action === "save",
      );
      return args.action === "save"
        ? `Saved "${found.title}" for later. Nothing was sent to the work; it stays waiting under Saved questions.`
        : `Reopened "${found.title}". It waits for an answer.`;
    }
    // An answer is the owner's own: it needs their message right before this call, quoted to the waiting work.
    const owner = await readOwnerRequest(api, context);
    if (owner === undefined)
      throw new Error(
        "Only the owner's own current message can answer a question. Ask them to answer on the card.",
      );
    if (found.question.cardOnly === true)
      throw new Error(
        "Only the person's own click on its card answers this one. Tell them where it is.",
      );
    const parsed = answerFrom(found.question, args.value ?? "");
    if ("error" in parsed) throw new Error(parsed.error);
    await ops.host.questions.answer(
      found.conversationId,
      {
        callId: found.callId,
        answer: {
          outcome: "answered",
          value: parsed.value,
          note: `Answered in Athena. The owner's words: "${owner.text.slice(0, 500)}"`,
        },
      },
      { ...owner.by, client: "message" },
    );
    return `Answered "${found.title}". The waiting work resumes with it.`;
  },
});
