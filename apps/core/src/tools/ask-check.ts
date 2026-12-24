// What a question may be and what answers it: both are checked here, and an answer is put in words for the agent, for
// the owner's record and for the lists.
import type {
  AskAnswer,
  AskField,
  AskQuestion,
  FormAnswer,
} from "@workstation/protocol";
import { AskField as AskFieldShape } from "@workstation/protocol";

/** A form's fields as the model wrote them, or what is wrong with them. */
function parseFields(value: unknown): AskField[] | string {
  if (!Array.isArray(value) || value.length === 0 || value.length > 30)
    return "A form needs 1 to 30 fields, each with an id, a label and a kind.";
  const fields: AskField[] = [];
  for (const item of value as unknown[]) {
    const parsed = AskFieldShape.safeParse(item);
    if (!parsed.success)
      return `A field is not right: ${parsed.error.issues[0]?.path.join(".")}: ${parsed.error.issues[0]?.message}`;
    const field = parsed.data;
    const options = field.options ?? [];
    if ((field.kind === "single" || field.kind === "multi") && !options.length)
      return `Field ${field.id} needs options.`;
    if (new Set(options.map((option) => option.id)).size !== options.length)
      return `The option ids of field ${field.id} must differ.`;
    // A start value that does not fit is left out: the owner fills it in.
    if (field.value !== undefined && fieldProblem(field, field.value))
      delete field.value;
    fields.push(field);
  }
  if (new Set(fields.map((field) => field.id)).size !== fields.length)
    return "Field ids must differ.";
  return fields;
}

/** Why a value does not fit its field, or undefined when it does. */
function fieldProblem(
  field: AskField,
  value: FormAnswer[string] | undefined,
): string | undefined {
  const empty =
    value === undefined ||
    (typeof value === "string" && value.trim() === "") ||
    (Array.isArray(value) && value.length === 0);
  if (empty)
    return field.optional === true ? undefined : `Fill in ${field.label}.`;
  const ids = new Set((field.options ?? []).map((option) => option.id));
  const fits = {
    text: typeof value === "string",
    long: typeof value === "string",
    number: typeof value === "number" && Number.isFinite(value),
    date: typeof value === "string" && /^\d{4}-\d\d-\d\d$/.test(value),
    single: typeof value === "string" && ids.has(value),
    multi: Array.isArray(value) && value.every((id) => ids.has(id)),
    confirm: typeof value === "boolean",
  }[field.kind];
  return fits ? undefined : `${field.label} is not right.`;
}

const isForm = (value: AskAnswer["value"]): value is FormAnswer =>
  typeof value === "object" && !Array.isArray(value);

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
      kind !== "confirm" &&
      kind !== "form")
  )
    return "A question needs a title and a kind: text, single, multi, confirm or form.";
  const fields = kind === "form" ? parseFields(a.fields) : undefined;
  if (typeof fields === "string") return fields;
  const options = Array.isArray(a.options)
    ? a.options.flatMap((option) => {
        if (typeof option !== "object" || option === null) return [];
        const o = option as Record<string, unknown>;
        if (typeof o.id !== "string" || typeof o.label !== "string") return [];
        const effect =
          o.effect === "approve" ||
          o.effect === "hold" ||
          o.effect === "decline"
            ? (o.effect as "approve" | "hold" | "decline")
            : undefined;
        return [
          {
            id: o.id,
            label: o.label,
            ...(typeof o.reason === "string" ? { reason: o.reason } : {}),
            ...(effect === undefined ? {} : { effect }),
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
    ...(fields === undefined ? {} : { fields }),
    ...(a.allowOther === true ? { allowOther: true } : {}),
    ...(typeof a.revision === "string" && a.revision.trim() !== ""
      ? { revision: a.revision.trim() }
      : {}),
    ...(typeof a.path === "string" && a.path.trim() !== ""
      ? { link: { path: a.path.trim() } }
      : {}),
  };
}

/** The answer in a few words, as the owner gave it: for a card's resolved state and a worker's decision. */
export function answerSummary(
  question: AskQuestion,
  answer: AskAnswer,
): string {
  if (answer.outcome === "declined") return "Declined";
  if (answer.outcome === "discuss") return "Replied in the chat instead";
  const { value } = answer;
  const label = (id: string) =>
    question.options?.find((option) => option.id === id)?.label ?? id;
  if (question.kind === "secret") return "Saved";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (isForm(value)) return JSON.stringify(value);
  if (Array.isArray(value)) return value.map(label).join(", ");
  return question.kind === "text" ? (value ?? "") : label(value ?? "");
}

/** The effect of the options an answer picked: approve, hold or decline, as the question marked them. */
function effectsOf(
  question: AskQuestion,
  answer: AskAnswer,
): Set<"approve" | "hold" | "decline"> {
  const { value } = answer;
  return new Set(
    (Array.isArray(value) ? value : [value]).flatMap((id) => {
      const effect = question.options?.find((o) => o.id === id)?.effect;
      return effect === undefined ? [] : [effect];
    }),
  );
}

/**
 * The owner's decision as the worker waiting on it reads it: the question, the answer in a few words, their note, and
 * what the answer means when it does not approve, so a hold or a refusal is never read as a go-ahead.
 */
export function decisionText(question: AskQuestion, answer: AskAnswer): string {
  const note =
    answer.note === undefined || answer.note.trim() === ""
      ? ""
      : ` (note: ${answer.note.trim()})`;
  const said = `${question.title}: ${answerSummary(question, answer)}${note}`;
  const effects = effectsOf(question, answer);
  const meaning =
    answer.outcome === "declined" || effects.has("decline")
      ? "This refuses the action: do not do it."
      : effects.has("hold")
        ? "This is a hold, not an approval: do not run the protected action. It may run only after a later, explicit approval of this same action."
        : question.kind === "confirm" && answer.value === false
          ? "The answer is no: do not do it."
          : question.revision !== undefined
            ? `This answer covers revision ${question.revision} only: a different revision needs a new decision.`
            : undefined;
  return meaning === undefined ? said : `${said}\n${meaning}`;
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
    // Core kept what was typed before it comes here, and says only that it did.
    case "secret":
      return value === true ? undefined : "Give it in its own card.";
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
    case "form": {
      if (!isForm(value)) return "Fill in the form.";
      const fields = question.fields ?? [];
      if (Object.keys(value).some((id) => !fields.some((f) => f.id === id)))
        return "The form has no such field.";
      for (const field of fields) {
        const problem = fieldProblem(
          field,
          Object.hasOwn(value, field.id) ? value[field.id] : undefined,
        );
        if (problem !== undefined) return problem;
      }
      return undefined;
    }
  }
}

/** What the model reads back. */
export function resultText(question: AskQuestion, answer: AskAnswer): string {
  const note =
    answer.note === undefined || answer.note.trim() === ""
      ? ""
      : `\nTheir note: ${answer.note.trim()}`;
  if (answer.outcome === "declined")
    return `The person declined.${note}\nDo not take the action this question was about, and do not ask this again unless they tell you to; go on without it or end your turn.`;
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
      : isForm(value)
        ? JSON.stringify(value)
        : Array.isArray(value)
          ? value.map(label).join(", ")
          : question.kind === "single"
            ? label(value ?? "")
            : (value ?? "");
  const bound =
    question.revision === undefined
      ? ""
      : `\nThis answer covers revision ${question.revision} only: a different revision needs a new question.`;
  if (question.kind === "confirm")
    return value === true
      ? `The person answered: Yes.${note}${bound}\nGo ahead now. Do not ask this again.`
      : `The person answered: No.${note}\nDo not do it, and do not ask this again.`;
  const effects = effectsOf(question, answer);
  if (effects.has("decline"))
    return `The person answered: ${said}.${note}\nThis refuses the action: do not do it, and do not ask this again.`;
  if (effects.has("hold"))
    return `The person answered: ${said}.${note}\nThis is a hold, not an approval: do not run the protected action. It may run only after a later, explicit approval of this same action.`;
  return `The person answered: ${said}.${note}${bound}\nContinue with the task. Do not ask this again.`;
}
