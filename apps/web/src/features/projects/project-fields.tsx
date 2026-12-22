// The fields of a project's settings.

import type { AgentDefCatalog } from "@workstation/protocol";
import { InfoTip, Input, Textarea } from "@workstation/ui";
import { type ReactNode, useEffect, useId, useState } from "react";
import { SettingSelect } from "@/features/preferences/layout.tsx";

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
/** The agents a new conversation can start as: usable, switched on, and not ones that only run as a child. */
export function startChoices(
  catalog: AgentDefCatalog | undefined,
  current: string | undefined,
): { value: string; label: string }[] {
  const names = (catalog?.agents ?? [])
    .filter(
      (agent) =>
        agent.scope !== "builtin" &&
        agent.status === "ok" &&
        agent.enabled &&
        agent.mode !== "ask",
    )
    .map((agent) => agent.name);
  // A choice whose agent is gone stays in the list, so it can be seen and changed.
  if (current !== undefined && current !== "none" && !names.includes(current))
    names.push(current);
  return names.map((name) => ({ value: name, label: name }));
}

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
  label,
  info,
  value,
  multiline = false,
  onSave,
  onDraft,
}: {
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
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  const save = () => {
    if (draft !== value) onSave(draft);
  };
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
          value={draft}
          rows={5}
          onChange={(event) => {
            setDraft(event.target.value);
            onDraft?.(event.target.value);
          }}
          onBlur={save}
        />
      ) : (
        <Input
          id={id}
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          onBlur={save}
          onKeyDown={(event) => {
            if (event.key === "Enter") save();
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
