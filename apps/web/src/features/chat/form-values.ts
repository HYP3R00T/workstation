// What a form question holds while it is filled in.
import type { AskField, FormAnswer } from "@workstation/protocol";

export function startValues(fields: readonly AskField[] = []): FormAnswer {
  const values: FormAnswer = {};
  for (const field of fields)
    if (field.value !== undefined) values[field.id] = field.value;
  return values;
}

/** The form with one field changed; an emptied field is left out. */
export function withValue(
  values: FormAnswer,
  id: string,
  value: FormAnswer[string] | undefined,
): FormAnswer {
  const { [id]: _was, ...rest } = values;
  const empty =
    value === undefined ||
    value === "" ||
    (typeof value === "number" && Number.isNaN(value)) ||
    (Array.isArray(value) && value.length === 0);
  return empty ? rest : { ...rest, [id]: value };
}

export const formComplete = (
  fields: readonly AskField[] = [],
  values: FormAnswer,
): boolean =>
  fields.every((field) => {
    const value = values[field.id];
    return (
      field.optional === true ||
      (typeof value === "string" ? value.trim() !== "" : value !== undefined)
    );
  });
