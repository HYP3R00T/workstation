// What was filled in for a question, and the answer it makes.
import type {
  AskAnswer,
  AskField,
  AskQuestion,
  FormAnswer,
} from "@workstation/protocol";

export type Filled = {
  /** `text`. */
  text: string;
  /** `single` and `multi`: option IDs. */
  picked: readonly string[];
  /** `single` and `multi`: an answer of the owner's own. */
  other: string;
  /** `confirm`. */
  yes: boolean | undefined;
  /** `form`. */
  form: FormAnswer;
};

export const empty = (question: AskQuestion): Filled => ({
  text: "",
  picked: [],
  other: "",
  yes: undefined,
  form: Object.fromEntries(
    (question.fields ?? []).flatMap(({ id, value }) =>
      value === undefined ? [] : [[id, value]],
    ),
  ),
});

const missing = ({ id, kind, optional }: AskField, form: FormAnswer) => {
  const value = form[id];
  if (kind === "number" && value !== undefined && !Number.isFinite(value))
    return true;
  if (optional === true) return false;
  return (
    value === undefined ||
    value === "" ||
    (Array.isArray(value) && value.length === 0)
  );
};

/** Undefined while there is nothing to send yet. */
export function answerFrom(
  question: AskQuestion,
  { text, picked, other, yes, form }: Filled,
): AskAnswer["value"] | undefined {
  const own = other.trim();
  switch (question.kind) {
    case "text":
      return text.trim() || undefined;
    case "confirm":
      return yes;
    case "single":
      return own !== "" ? own : picked[0];
    case "multi": {
      const all = own === "" ? picked : [...picked, own];
      return all.length === 0 ? undefined : [...all];
    }
    case "form":
      return (question.fields ?? []).some((field) => missing(field, form))
        ? undefined
        : form;
    case "secret":
      return undefined;
  }
}
