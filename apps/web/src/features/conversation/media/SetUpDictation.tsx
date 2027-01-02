// The microphone in the message box while it cannot write: a click says what is missing and leads to the setting.
import type { BuiltInSpeech } from "@workstation/protocol";
import {
  Button,
  Hint,
  InputGroupButton,
  Popover,
  PopoverContent,
  PopoverTrigger,
  Spinner,
} from "@workstation/ui";
import { MicIcon } from "lucide-react";
import { useState } from "react";
import { speechSize } from "@/state/core/media.ts";
import { revealSetting } from "@/state/settings/reveal.ts";
import { useShell } from "@/state/window/shell.ts";

export function SetUpDictation({
  on,
  speech,
}: {
  /** It is switched on, and only the model is missing. */
  on: boolean;
  speech: BuiltInSpeech | undefined;
}) {
  const [open, setOpen] = useState(false);
  const shell = useShell();
  const getting = on && speech?.getting !== undefined;
  const label = getting
    ? "The speech model is downloading"
    : "Set up dictation";
  const said = getting
    ? `The speech model is downloading, ${speechSize(speech)}. Then you can dictate.`
    : on
      ? "Dictation is on. It still needs its speech model."
      : "Dictation is off. Switch it on to speak instead of typing.";
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <Hint
        label={label}
        disabled={open}
        render={
          <PopoverTrigger
            render={
              <InputGroupButton
                size="icon-xs"
                aria-label={label}
                className="size-7 rounded-full text-muted-foreground"
              />
            }
          />
        }
      >
        {getting ? <Spinner /> : <MicIcon />}
      </Hint>
      <PopoverContent
        side="top"
        align="end"
        sideOffset={8}
        aria-label="Dictation"
        className="w-72 gap-3"
      >
        <p className="text-sm">{said}</p>
        <Button
          size="sm"
          variant={getting ? "outline" : "default"}
          className="self-end"
          onClick={() => {
            setOpen(false);
            shell.openPreferences("providers");
            revealSetting("dictation.on");
          }}
        >
          {getting ? "Show" : "Set up dictation"}
        </Button>
      </PopoverContent>
    </Popover>
  );
}
