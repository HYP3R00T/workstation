// The fields of a form question, each by its kind.
import type { AskField, FormAnswer } from "@workstation/protocol";
import {
  cn,
  Input,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Textarea,
} from "@workstation/ui";
import { useId } from "react";
import { withValue } from "./form-values.ts";

/** One choice from up to this many is shown as buttons; more go in a list. */
const BUTTONS = 5;

export function FormFields({
  fields,
  values,
  disabled,
  onChange,
  onSubmit,
}: {
  fields: readonly AskField[];
  values: FormAnswer;
  disabled: boolean;
  onChange: (values: FormAnswer) => void;
  onSubmit: () => void;
}) {
  const base = useId();
  return (
    <div className="flex flex-col gap-3">
      {fields.map((field) => (
        <Field
          key={field.id}
          id={`${base}-${field.id}`}
          field={field}
          value={values[field.id]}
          disabled={disabled}
          onChange={(value) => onChange(withValue(values, field.id, value))}
          onSubmit={onSubmit}
        />
      ))}
    </div>
  );
}

type Value = FormAnswer[string] | undefined;

function Field({
  id,
  field,
  value,
  disabled,
  onChange,
  onSubmit,
}: {
  id: string;
  field: AskField;
  value: Value;
  disabled: boolean;
  onChange: (value: Value) => void;
  onSubmit: () => void;
}) {
  const options = field.options ?? [];
  const name = (
    <Label htmlFor={id} id={`${id}-name`}>
      {field.label}
      {field.optional === true ? (
        <span className="font-normal text-muted-foreground">optional</span>
      ) : null}
    </Label>
  );
  if (field.kind === "confirm")
    return (
      <div className="flex items-center justify-between gap-3">
        {name}
        <span className="flex gap-1">
          {[true, false].map((choice) => (
            <Choice
              key={String(choice)}
              label={choice ? "Yes" : "No"}
              named={`${field.label}: ${choice ? "Yes" : "No"}`}
              on={value === choice}
              disabled={disabled}
              onClick={() => onChange(choice)}
            />
          ))}
        </span>
      </div>
    );
  if (
    field.kind === "multi" ||
    (field.kind === "single" && options.length <= BUTTONS)
  ) {
    const picked = Array.isArray(value) ? value : [];
    const many = field.kind === "multi";
    return (
      <fieldset
        className="flex flex-col gap-1.5"
        aria-labelledby={`${id}-name`}
      >
        {name}
        <span className="flex flex-wrap gap-1">
          {options.map((option) => (
            <Choice
              key={option.id}
              label={option.label}
              on={many ? picked.includes(option.id) : value === option.id}
              disabled={disabled}
              onClick={() =>
                onChange(
                  !many
                    ? option.id
                    : picked.includes(option.id)
                      ? picked.filter((item) => item !== option.id)
                      : [...picked, option.id],
                )
              }
            />
          ))}
        </span>
      </fieldset>
    );
  }
  return (
    <div className="flex flex-col gap-1.5">
      {name}
      {field.kind === "single" ? (
        <Select
          value={typeof value === "string" ? value : null}
          items={options.map((option) => ({
            value: option.id,
            label: option.label,
          }))}
          disabled={disabled}
          onValueChange={(next) => onChange(next ?? undefined)}
        >
          <SelectTrigger id={id} className="w-full bg-background/60">
            <SelectValue placeholder="Choose" />
          </SelectTrigger>
          <SelectContent>
            {options.map((option) => (
              <SelectItem key={option.id} value={option.id}>
                {option.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      ) : field.kind === "long" ? (
        <Textarea
          id={id}
          rows={3}
          value={String(value ?? "")}
          disabled={disabled}
          onChange={(event) => onChange(event.target.value)}
        />
      ) : (
        <Input
          id={id}
          type={field.kind}
          step="any"
          // What is typed for a number is not one until it is done: the box keeps it.
          {...(field.kind === "number"
            ? { defaultValue: String(value ?? "") }
            : { value: String(value ?? "") })}
          disabled={disabled}
          className={cn(field.kind !== "text" && "w-48")}
          onChange={(event) =>
            onChange(
              field.kind === "number"
                ? event.target.valueAsNumber
                : event.target.value,
            )
          }
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.nativeEvent.isComposing)
              onSubmit();
          }}
        />
      )}
    </div>
  );
}

function Choice({
  label,
  named,
  on,
  disabled,
  onClick,
}: {
  label: string;
  /** Its name for a screen reader, when the label alone does not say enough. */
  named?: string;
  on: boolean;
  disabled: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-label={named}
      aria-pressed={on}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        "rounded-lg px-3 py-1.5 text-sm outline-none hover:bg-accent hover:text-accent-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50",
        on ? "bg-accent text-accent-foreground" : "bg-background/60",
      )}
    >
      {label}
    </button>
  );
}
