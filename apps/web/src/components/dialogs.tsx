// The dialogs that change the workspace: a form for names, folders and instructions, and a confirmation for deletes.

import type { ConversationInfo } from "@workstation/protocol";
import { DialogShell, Input, Label, Switch, Textarea } from "@workstation/ui";
import { useEffect, useId, useState } from "react";
import { useFormDraft } from "@/state/drafts/drafts.ts";
import { workspaceApi } from "@/state/workspace/workspace.ts";

export type Field = {
  id: string;
  label: string;
  value: string;
  placeholder?: string;
  /** A plain sentence under the field. */
  hint?: string;
  multiline?: boolean;
  optional?: boolean;
  /** Typed unseen, such as a key. */
  secret?: boolean;
};

export type FormSpec = {
  title: string;
  description?: string;
  /** What it is about. With it, what is typed is kept until it is saved or cancelled, but for secrets. */
  keep?: string;
  fields: Field[];
  submit: string;
  /** Resolves to a problem to show, or undefined to close. */
  run: (values: Record<string, string>) => Promise<string | undefined>;
};

export type ConfirmSpec = {
  title: string;
  description: string;
  confirm: string;
  /** A switch in the dialog, such as "Also delete its folder"; `run` gets whether it was on. */
  option?: { label: string; hint?: string; checked?: boolean };
  /** Nothing is lost for good by it, so its button is not red. */
  harmless?: boolean;
  run: (option: boolean) => Promise<string | undefined>;
};

const NOTHING: Record<string, string> = {};

export function FormDialog({
  spec,
  onClose,
}: {
  spec: FormSpec | undefined;
  onClose: () => void;
}) {
  const [secrets, setSecrets] = useState<Record<string, string>>({});
  const [typed, setTyped] = useState<Record<string, string>>({});
  const start = JSON.stringify(spec?.fields ?? []);
  const [kept, setKept, dropKept] = useFormDraft<Record<string, string>>(
    `form:${spec?.keep}`,
    NOTHING,
    start,
  );
  const isKept = spec?.keep !== undefined;
  const values: Record<string, string> = {
    ...Object.fromEntries(
      (spec?.fields ?? []).map((field) => [field.id, field.value]),
    ),
    ...(isKept ? kept : typed),
    ...secrets,
  };
  const change = (field: Field, value: string) =>
    (field.secret === true ? setSecrets : isKept ? setKept : setTyped)(
      (now) => ({ ...now, [field.id]: value }),
    );
  const [problem, setProblem] = useState<string>();
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (spec === undefined) return;
    setSecrets({});
    setTyped({});
    setProblem(undefined);
    setBusy(false);
  }, [spec]);
  const cancel = () => {
    if (isKept) dropKept();
    onClose();
  };
  const submit = async () => {
    if (spec === undefined) return;
    setBusy(true);
    const result = await spec.run(values);
    setBusy(false);
    if (result === undefined) cancel();
    else setProblem(result);
  };
  return (
    <DialogShell
      open={spec !== undefined}
      onClose={onClose}
      onCancel={cancel}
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
          ) => change(field, event.target.value),
        };
        return (
          <div key={field.id} className="grid gap-1.5">
            <Label htmlFor={id}>{field.label}</Label>
            {field.multiline ? (
              <Textarea {...control} rows={5} />
            ) : (
              <Input
                {...control}
                {...(field.secret === true
                  ? { type: "password", autoComplete: "off" }
                  : {})}
              />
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
  const [option, setOption] = useState(spec?.option?.checked ?? false);
  const optionId = useId();
  // A new question starts clean.
  const [shown, setShown] = useState(spec);
  if (shown !== spec) {
    setShown(spec);
    setProblem(undefined);
    setBusy(false);
    setOption(spec?.option?.checked ?? false);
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
      destructive={spec?.harmless !== true}
      busy={busy}
      {...(problem === undefined ? {} : { error: problem })}
      onSubmit={async () => {
        if (spec === undefined) return;
        setBusy(true);
        const result = await spec.run(option);
        setBusy(false);
        if (result === undefined) onClose();
        else setProblem(result);
      }}
    >
      {spec?.option === undefined ? undefined : (
        <div className="flex items-start gap-3 text-sm">
          <Switch
            id={optionId}
            checked={option}
            onCheckedChange={setOption}
            className="mt-0.5"
          />
          <Label
            htmlFor={optionId}
            className="flex flex-col items-start gap-0.5 font-normal"
          >
            {spec.option.label}
            {spec.option.hint === undefined ? null : (
              <span className="text-xs break-all text-muted-foreground">
                {spec.option.hint}
              </span>
            )}
          </Label>
        </div>
      )}
    </DialogShell>
  );
}

/**
 * Asking before a conversation is deleted, everywhere it can be: a conversation with its own folder under the
 * Workstation folder offers to delete that folder too, off unless switched on.
 */
export function deleteSpec(
  conversation: Pick<ConversationInfo, "id" | "title" | "folder">,
): ConfirmSpec {
  return {
    title: `Delete "${conversation.title}"?`,
    description:
      conversation.folder === undefined
        ? "It cannot be undone. Files stay."
        : "It cannot be undone.",
    confirm: "Delete",
    ...(conversation.folder === undefined
      ? {}
      : {
          option: {
            label: "Also delete its folder",
            hint: `${conversation.folder} (outputs and scratch)`,
          },
        }),
    run: (files) => workspaceApi.deleteConversation(conversation.id, files),
  };
}
