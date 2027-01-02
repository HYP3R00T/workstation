// The first-run step for dictation: switched on, the speech model downloads behind the walk, which goes on meanwhile.
import { ErrorLine, Label, Switch } from "@workstation/ui";
import { useState } from "react";
import { SpeechDownload } from "@/features/conversation/media/SpeechDownload.tsx";
import { setBuiltInSpeech, sizeOf, useMedia } from "@/state/core/media.ts";
import { usePreferences } from "@/state/settings/preferences.tsx";

export function DictationBody() {
  const preferences = usePreferences();
  const on = preferences.value("dictation.on") === true;
  const model = useMedia()?.builtIn;
  const [problem, setProblem] = useState<string>();
  if (model === undefined) return null;
  const getting = model.getting !== undefined;
  const set = async (next: boolean) => {
    void preferences.set("dictation.on", next);
    // A model that is there stays, whatever is chosen here.
    if (!model.on) setProblem(await setBuiltInSpeech(next));
  };
  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-4">
        <Label htmlFor="first-dictation">Dictation</Label>
        <Switch
          id="first-dictation"
          checked={on}
          onCheckedChange={(next) => void set(next)}
        />
      </div>
      {getting ? (
        <>
          <SpeechDownload />
          <p className="text-sm text-muted-foreground">
            You can go on. You are told when it is ready.
          </p>
        </>
      ) : (
        <p className="text-sm text-muted-foreground">
          {model.on
            ? "The speech model is on this computer."
            : `Downloads a speech model of ${sizeOf(model.bytes)}.`}
        </p>
      )}
      <ErrorLine>{problem ?? model.problem}</ErrorLine>
    </div>
  );
}
