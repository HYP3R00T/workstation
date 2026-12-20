// Preferences, Personalization: the base every conversation, coordinator and agent starts from, like ChatGPT's. On the
// left, how they talk (a style and four traits) and what they know about you; on the right, the sections this makes,
// as every agent reads them before anything else. Memory is not built yet: its row says so.
import {
  mergeSections,
  PERSONAL_TRAITS,
  type Personalization,
  type PersonalStyle,
  personalSections,
  type TraitLevel,
  type UpdatePersonalization,
  type Workspace,
} from "@workstation/protocol";
import {
  ComingSoonRow,
  Input,
  Label,
  SettingsGroup,
  SettingsRow,
  ToggleGroup,
  ToggleGroupItem,
} from "@workstation/ui";
import { useState } from "react";
import { call } from "@/lib/api.ts";
import { Part, Said, Told, useDraft, Words } from "./parts.tsx";

export const STYLE_OPTIONS: {
  value: PersonalStyle;
  label: string;
  line: string;
}[] = [
  { value: "default", label: "Default", line: "Each agent's own voice." },
  {
    value: "efficient",
    label: "Efficient",
    line: "Short answers, no small talk.",
  },
  {
    value: "friendly",
    label: "Friendly",
    line: "Warm and relaxed, never gushing.",
  },
  {
    value: "professional",
    label: "Professional",
    line: "Precise and measured, no jokes.",
  },
  { value: "candid", label: "Candid", line: "Direct, says when it disagrees." },
];

const LEVELS: { value: TraitLevel; label: string }[] = [
  { value: "less", label: "Less" },
  { value: "default", label: "Default" },
  { value: "more", label: "More" },
];

/** Saves part of the personalization; the page updates when the workspace comes back. */
export function savePersonalization(
  patch: UpdatePersonalization,
): Promise<string | undefined> {
  return call("PATCH", "/api/personalization", patch);
}

export function PersonalizationPage({
  workspace,
}: {
  workspace: Workspace | undefined;
}) {
  const personal: Personalization = workspace?.personalization ?? {};
  const [problem, setProblem] = useState<string>();
  const save = async (patch: UpdatePersonalization) =>
    setProblem(await savePersonalization(patch));
  const style = personal.style ?? "default";
  const sections = personalSections(personal);
  return (
    <div className="grid items-start gap-8 lg:grid-cols-2">
      <div className="grid min-w-0 gap-6">
        <div className="grid gap-2">
          <Label>Style</Label>
          <ToggleGroup
            variant="segmented"
            aria-label="Style"
            value={[style]}
            onValueChange={(next) => {
              const picked = next[0];
              if (picked !== undefined) void save({ style: picked });
            }}
            className="self-start"
          >
            {STYLE_OPTIONS.map((option) => (
              <ToggleGroupItem key={option.value} value={option.value}>
                {option.label}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
          <p className="text-xs text-muted-foreground">
            {STYLE_OPTIONS.find((option) => option.value === style)?.line}
          </p>
        </div>
        <SettingsGroup>
          {PERSONAL_TRAITS.map((trait) => (
            <SettingsRow key={trait.id} label={trait.title}>
              <ToggleGroup
                variant="segmented"
                aria-label={trait.title}
                value={[personal.traits?.[trait.id] ?? "default"]}
                onValueChange={(next) => {
                  const level = next[0];
                  if (level !== undefined)
                    void save({ traits: { [trait.id]: level } });
                }}
              >
                {LEVELS.map((level) => (
                  <ToggleGroupItem key={level.value} value={level.value}>
                    {level.label}
                  </ToggleGroupItem>
                ))}
              </ToggleGroup>
            </SettingsRow>
          ))}
        </SettingsGroup>
        <div className="grid gap-3">
          <Label>About you</Label>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field
              id="personal-nickname"
              label="What should agents call you?"
              saved={personal.nickname ?? ""}
              maxLength={60}
              placeholder="Nickname"
              onSave={(nickname) => void save({ nickname })}
            />
            <Field
              id="personal-occupation"
              label="What do you do?"
              saved={personal.occupation ?? ""}
              maxLength={120}
              placeholder="Occupation"
              onSave={(occupation) => void save({ occupation })}
            />
          </div>
          <div className="rounded-xl bg-card px-4 pt-3 pb-2">
            <Words
              label="More about you"
              saved={personal.about ?? ""}
              placeholder="Interests, how you work, what you want agents to keep in mind"
              onSave={(about) => void save({ about })}
            />
          </div>
        </div>
        {problem === undefined ? null : (
          <p role="alert" className="text-sm text-destructive">
            {problem}
          </p>
        )}
        <SettingsGroup>
          <ComingSoonRow
            label="Memory"
            hint="Agents remembering you between conversations."
          />
        </SettingsGroup>
      </div>
      <Told
        title="What every agent is told"
        info="Every conversation, coordinator and Athena reads this first."
        text={mergeSections(sections)}
      >
        {sections.map((section) => (
          <Part key={section.id} title={section.title} quiet>
            <Said
              text={section.text}
              empty={section.id === "style" ? "Default voice." : "Nothing yet."}
            />
          </Part>
        ))}
      </Told>
    </div>
  );
}

/** A short text field, saved when the cursor leaves it. */
function Field({
  id,
  label,
  saved,
  maxLength,
  placeholder,
  onSave,
}: {
  id: string;
  label: string;
  saved: string;
  maxLength: number;
  placeholder: string;
  onSave: (text: string) => void;
}) {
  const { draft, setDraft, focus, blur } = useDraft(saved);
  return (
    <div className="grid gap-1.5">
      <Label htmlFor={id} className="text-xs text-muted-foreground">
        {label}
      </Label>
      <Input
        id={id}
        value={draft}
        maxLength={maxLength}
        placeholder={placeholder}
        onFocus={focus}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={() => {
          blur();
          if (draft.trim() !== saved) onSave(draft.trim());
        }}
        onKeyDown={(event) => {
          if (event.key === "Enter") event.currentTarget.blur();
        }}
      />
    </div>
  );
}
