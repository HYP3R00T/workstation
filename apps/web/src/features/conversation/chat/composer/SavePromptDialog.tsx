// Keeps a text as a prompt, or changes one. Mounted once; opens when `askedPrompt` is set.
import { promptName } from "@workstation/protocol";
import { useMemo } from "react";
import { FormDialog } from "@/components/dialogs.tsx";
import { askedPrompt, savePrompt } from "@/state/settings/saved-prompts.ts";

/** A name from its first words, to keep or type over. */
const named = (text: string) =>
  promptName(text.trim().split(/\s+/).slice(0, 3).join(" "));

export function SavePromptDialog() {
  const asked = askedPrompt.use();
  const spec = useMemo(() => {
    if (asked === undefined) return undefined;
    const { text, was } = asked;
    return {
      title: was === undefined ? "Save a prompt" : "Change a prompt",
      keep: `prompt:${was ?? ""}`,
      submit: "Save",
      fields: [
        {
          id: "name",
          label: "Name, typed after /",
          value: was ?? named(text),
        },
        { id: "text", label: "Text", value: text, multiline: true },
      ],
      run: ({ name = "", text = "" }: Record<string, string>) =>
        savePrompt({ name, text, ...(was === undefined ? {} : { was }) }),
    };
  }, [asked]);
  return <FormDialog spec={spec} onClose={() => askedPrompt.set(undefined)} />;
}
