// Preferences › Models & providers › Dictation: the switch for the microphone in the message box, and the speech model
// it writes with, to download and to remove.
import type { BuiltInSpeech } from "@workstation/protocol";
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
import {
  setBuiltInSpeech,
  sizeOf,
  testSpeech,
  useMedia,
} from "@/state/core/media.ts";
import { usePreferences } from "@/state/settings/preferences.tsx";
import { ranOn } from "./runs-on.ts";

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
        {model?.on ? <LastRun speech={model} /> : null}
      </SettingsGroup>
    </Section>
  );
}

/** What the last dictation ran on, and a test that says it without speaking. */
function LastRun({ speech }: { speech: BuiltInSpeech }) {
  const [testing, setTesting] = useState(false);
  const [problem, setProblem] = useState<string>();
  const test = async () => {
    setTesting(true);
    setProblem(await testSpeech());
    setTesting(false);
  };
  return (
    <SettingsRow
      label="Runs on"
      indent
      info="The graphics card is used when it is quicker than the processor. It is tried behind the first dictation, which can take half a minute once. When it fails, the processor takes over by itself. The test hears a few seconds of noise."
      hint={
        problem !== undefined ? (
          <ErrorLine>{problem}</ErrorLine>
        ) : (
          <span role="status">
            {testing
              ? "Testing. The first time, a graphics card can take half a minute."
              : ranOn(speech)}
          </span>
        )
      }
    >
      <Button
        size="sm"
        variant="outline"
        disabled={testing}
        onClick={() => void test()}
      >
        Test
      </Button>
    </SettingsRow>
  );
}
