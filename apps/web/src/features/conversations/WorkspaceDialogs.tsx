// The dialogs that change the workspace: a form for names, folders and instructions, and a confirmation for deletes.

import { DialogShell, Input, Label, Textarea } from "@workstation/ui";
import { useEffect, useState } from "react";

export type Field = {
  id: string;
  label: string;
  value: string;
  placeholder?: string;
  /** A plain sentence under the field. */
  hint?: string;
  multiline?: boolean;
  optional?: boolean;
};

export type FormSpec = {
  title: string;
  description?: string;
  fields: Field[];
  submit: string;
  /** Resolves to a problem to show, or undefined to close. */
  run: (values: Record<string, string>) => Promise<string | undefined>;
};

export type ConfirmSpec = {
  title: string;
  description: string;
  confirm: string;
  run: () => Promise<string | undefined>;
};

export function FormDialog({
  spec,
  onClose,
}: {
  spec: FormSpec | undefined;
  onClose: () => void;
}) {
  const [values, setValues] = useState<Record<string, string>>({});
  const [problem, setProblem] = useState<string>();
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    setValues(
      Object.fromEntries(
        (spec?.fields ?? []).map((field) => [field.id, field.value]),
      ),
    );
    setProblem(undefined);
    setBusy(false);
  }, [spec]);
  const submit = async () => {
    if (spec === undefined) return;
    setBusy(true);
    const result = await spec.run(values);
    setBusy(false);
    if (result === undefined) onClose();
    else setProblem(result);
  };
  return (
    <DialogShell
      open={spec !== undefined}
      onClose={onClose}
      size="md"
      title={spec?.title ?? ""}
      {...(spec?.description === undefined
        ? {}
        : { description: spec.description })}
      submitLabel={spec?.submit ?? "Save"}
      busy={busy}
      {...(problem === undefined ? {} : { error: problem })}
      onSubmit={submit}
    >
      {spec?.fields.map((field, index) => {
        const id = `workspace-field-${field.id}`;
        const control = {
          id,
          value: values[field.id] ?? "",
          placeholder: field.placeholder,
          required: field.optional !== true,
          autoFocus: index === 0,
          onChange: (
            event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>,
          ) =>
            setValues((current) => ({
              ...current,
              [field.id]: event.target.value,
            })),
        };
        return (
          <div key={field.id} className="grid gap-1.5">
            <Label htmlFor={id}>{field.label}</Label>
            {field.multiline ? (
              <Textarea {...control} rows={5} />
            ) : (
              <Input {...control} />
            )}
            {field.hint === undefined ? null : (
              <p className="text-xs text-muted-foreground">{field.hint}</p>
            )}
          </div>
        );
      })}
    </DialogShell>
  );
}

export function ConfirmDialog({
  spec,
  onClose,
}: {
  spec: ConfirmSpec | undefined;
  onClose: () => void;
}) {
  const [problem, setProblem] = useState<string>();
  const [busy, setBusy] = useState(false);
  // A new question starts clean.
  const [shown, setShown] = useState(spec);
  if (shown !== spec) {
    setShown(spec);
    setProblem(undefined);
    setBusy(false);
  }
  return (
    <DialogShell
      open={spec !== undefined}
      onClose={onClose}
      size="sm"
      title={spec?.title ?? ""}
      {...(spec?.description === undefined
        ? {}
        : { description: spec.description })}
      submitLabel={spec?.confirm ?? "Confirm"}
      destructive
      busy={busy}
      {...(problem === undefined ? {} : { error: problem })}
      onSubmit={async () => {
        if (spec === undefined) return;
        setBusy(true);
        const result = await spec.run();
        setBusy(false);
        if (result === undefined) onClose();
        else setProblem(result);
      }}
    />
  );
}
