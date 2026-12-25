// The fields of a project's settings.

import { InfoTip, Input, Textarea } from "@workstation/ui";
import { type ReactNode, useId, useState } from "react";
import { SettingSelect } from "@/components/settings/layout.tsx";
import { useSavedText } from "@/state/drafts.ts";

const MACHINE = "machine";

export function Group({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <section aria-label={title} className="flex flex-col gap-2">
      <h3 className="text-sm font-semibold">{title}</h3>
      {children}
    </section>
  );
}

/** A select whose first choice follows the machine's value. */
export function Choice({
  label,
  value,
  machine,
  options,
  onChange,
}: {
  label: string;
  value: string | undefined;
  machine: string | undefined;
  options: { value: string; label: string }[];
  onChange: (value: string | null) => void;
}) {
  return (
    <SettingSelect
      label={label}
      value={value ?? MACHINE}
      items={[
        { value: MACHINE, label: `Machine (${machine ?? "default"})` },
        ...options,
      ]}
      onChange={(next) => onChange(next === MACHINE ? null : next)}
    />
  );
}

/** Text saved when the field loses focus, if it changed. Empty removes it. */
export function TextSetting({
  place,
  label,
  info,
  value,
  multiline = false,
  onSave,
  onDraft,
}: {
  /** Names this text among all, to keep what is typed until it is saved. */
  place: string;
  label: string;
  /** A line or two behind an info button beside the label. */
  info?: string;
  value: string;
  multiline?: boolean;
  onSave: (value: string) => void;
  /** What is being typed, before it is saved. */
  onDraft?: (value: string) => void;
}) {
  const id = useId();
  const { text, setText, ...leaving } = useSavedText(place, value, onSave);
  return (
    <div className="flex flex-col gap-1.5 text-sm">
      <span className="inline-flex items-center gap-1">
        <label htmlFor={id}>{label}</label>
        {info === undefined ? null : (
          <InfoTip label={`About ${label}`}>{info}</InfoTip>
        )}
      </span>
      {multiline ? (
        <Textarea
          id={id}
          value={text}
          rows={5}
          {...leaving}
          onChange={(event) => {
            setText(event.target.value);
            onDraft?.(event.target.value);
          }}
        />
      ) : (
        <Input
          id={id}
          value={text}
          {...leaving}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") event.currentTarget.blur();
          }}
        />
      )}
    </div>
  );
}

/** The project's name, saved when the field loses focus; an empty name goes back to the saved one. */
export function NameField({
  value,
  onSave,
}: {
  value: string;
  onSave: (name: string) => void;
}) {
  const [draft, setDraft] = useState(value);
  const save = () => {
    const next = draft.trim();
    if (next === "") setDraft(value);
    else if (next !== value) onSave(next);
  };
  return (
    <Input
      aria-label="Project name"
      value={draft}
      maxLength={80}
      className="h-9 flex-1 text-base font-medium"
      onChange={(event) => setDraft(event.target.value)}
      onBlur={save}
      onKeyDown={(event) => {
        if (event.key === "Enter") event.currentTarget.blur();
      }}
    />
  );
}
