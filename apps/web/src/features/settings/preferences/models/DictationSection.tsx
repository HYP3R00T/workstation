// Preferences › Models & providers › Dictation: the switch for the microphone in the message box, and the speech model
// it writes with, to download and to remove.
import {
  Button,
  ErrorLine,
  Section,
  SettingsGroup,
  SettingsRow,
} from "@workstation/ui";
import { useState } from "react";
import { DeclaredRows } from "@/components/settings/DeclaredRows.tsx";
import { SpeechDownload } from "@/features/conversation/media/SpeechDownload.tsx";
import { setBuiltInSpeech, sizeOf, useMedia } from "@/state/core/media.ts";
import { usePreferences } from "@/state/settings/preferences.tsx";

export function DictationSection() {
  const on = usePreferences().value("dictation.on") === true;
  const info = useMedia();
  const model = info?.builtIn;
  const [problem, setProblem] = useState<string>();
  const set = async (next: boolean) => setProblem(await setBuiltInSpeech(next));
  const getting = model?.getting !== undefined;
  const other =
    info?.using.hears === undefined || info.using.hears === "built-in"
      ? undefined
      : info.engines.find(({ id }) => id === info.using.hears)?.name;
  const said = problem ?? model?.problem;
  return (
    <Section title="Dictation">
      <SettingsGroup>
        <DeclaredRows keys={["dictation.on"]} />
        {model === undefined ? null : (
          <SettingsRow
            label="Speech model"
            indent
            info="Parakeet Unified 0.6B by NVIDIA (NVIDIA Open Model License), from huggingface.co. English only. It runs on this computer, and what you say stays here."
            hint={
              said !== undefined ? (
                <ErrorLine>{said}</ErrorLine>
              ) : getting ? (
                <SpeechDownload />
              ) : other !== undefined ? (
                `${other} is used now`
              ) : model.on ? (
                `Ready, ${sizeOf(model.bytes)}`
              ) : on ? (
                "Needed for dictation"
              ) : undefined
            }
          >
            {getting ? (
              <Button
                size="sm"
                variant="outline"
                onClick={() => void set(false)}
              >
                Cancel
              </Button>
            ) : model.on ? (
              <Button
                size="sm"
                variant="outline"
                onClick={() => void set(false)}
              >
                Delete
              </Button>
            ) : (
              <Button size="sm" onClick={() => void set(true)}>
                Download {sizeOf(model.bytes)}
              </Button>
            )}
          </SettingsRow>
        )}
      </SettingsGroup>
    </Section>
  );
}
