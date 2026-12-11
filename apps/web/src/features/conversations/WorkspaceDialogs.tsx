// The dialogs that change the workspace: a form for names, folders and instructions, and a confirmation for deletes.
import { type FormEvent, useEffect, useState } from "react";
import { Button } from "@/components/ui/button.tsx";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";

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
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (spec === undefined) return;
    setBusy(true);
    const result = await spec.run(values);
    setBusy(false);
    if (result === undefined) onClose();
    else setProblem(result);
  };
  return (
    <Dialog
      open={spec !== undefined}
      onOpenChange={(open) => !open && onClose()}
    >
      <DialogContent className="sm:max-w-md">
        {spec === undefined ? null : (
          <form onSubmit={submit} className="grid gap-4">
            <DialogHeader>
              <DialogTitle>{spec.title}</DialogTitle>
              {spec.description === undefined ? null : (
                <DialogDescription>{spec.description}</DialogDescription>
              )}
            </DialogHeader>
            {spec.fields.map((field, index) => {
              const id = `workspace-field-${field.id}`;
              const control = {
                id,
                value: values[field.id] ?? "",
                placeholder: field.placeholder,
                required: field.optional !== true,
                autoFocus: index === 0,
                onChange: (
                  event: React.ChangeEvent<
                    HTMLInputElement | HTMLTextAreaElement
                  >,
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
                    <p className="text-xs text-muted-foreground">
                      {field.hint}
                    </p>
                  )}
                </div>
              );
            })}
            {problem === undefined ? null : (
              <p role="alert" className="text-sm text-destructive">
                {problem}
              </p>
            )}
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={onClose}>
                Cancel
              </Button>
              <Button type="submit" disabled={busy}>
                {spec.submit}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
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
    <Dialog
      open={spec !== undefined}
      onOpenChange={(open) => !open && onClose()}
    >
      <DialogContent>
        {spec === undefined ? null : (
          <>
            <DialogHeader>
              <DialogTitle>{spec.title}</DialogTitle>
              <DialogDescription>{spec.description}</DialogDescription>
            </DialogHeader>
            {problem === undefined ? null : (
              <p role="alert" className="text-sm text-destructive">
                {problem}
              </p>
            )}
            <DialogFooter>
              <Button variant="ghost" onClick={onClose}>
                Cancel
              </Button>
              <Button
                variant="destructive"
                disabled={busy}
                onClick={async () => {
                  setBusy(true);
                  const result = await spec.run();
                  setBusy(false);
                  if (result === undefined) onClose();
                  else setProblem(result);
                }}
              >
                {spec.confirm}
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
