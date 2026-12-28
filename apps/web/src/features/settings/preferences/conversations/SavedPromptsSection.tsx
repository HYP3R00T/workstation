// Preferences › Conversations › Saved prompts: the messages the owner keeps to send again.
import type { SavedPrompts } from "@workstation/protocol";
import { IconButton, ListRow, Section } from "@workstation/ui";
import { PencilIcon, PlusIcon, Trash2Icon } from "lucide-react";
import { useState } from "react";
import { ConfirmDialog, type ConfirmSpec } from "@/components/dialogs.tsx";
import { useFetched } from "@/lib/use-fetched.ts";
import {
  askedPrompt,
  promptChanges,
  removePrompt,
} from "@/state/settings/saved-prompts.ts";

export function SavedPromptsSection() {
  const prompts = useFetched<SavedPrompts>(
    "/api/saved-prompts",
    0,
    promptChanges.use(),
  ).value?.prompts;
  const [asking, setAsking] = useState<ConfirmSpec>();
  return (
    <Section
      title="Saved prompts"
      info="Type / and the name in the message box to put one in."
      actions={
        <IconButton
          label="New prompt"
          onClick={() => askedPrompt.set({ text: "" })}
        >
          <PlusIcon />
        </IconButton>
      }
    >
      {prompts?.length === 0 ? (
        <p className="px-2 text-xs text-muted-foreground">
          None yet. Save one here, or from a message you sent.
        </p>
      ) : null}
      {prompts?.map(({ name, text }) => (
        <ListRow
          key={name}
          title={`/${name}`}
          meta={<span className="font-sans">{text.split("\n", 1)[0]}</span>}
          actions={
            <>
              <IconButton
                label={`Change ${name}`}
                onClick={() => askedPrompt.set({ text, was: name })}
              >
                <PencilIcon />
              </IconButton>
              <IconButton
                label={`Delete ${name}`}
                onClick={() =>
                  setAsking({
                    title: `Delete "${name}"?`,
                    description: "It cannot be undone.",
                    confirm: "Delete",
                    run: () => removePrompt(name),
                  })
                }
              >
                <Trash2Icon />
              </IconButton>
            </>
          }
        />
      ))}
      <ConfirmDialog spec={asking} onClose={() => setAsking(undefined)} />
    </Section>
  );
}
