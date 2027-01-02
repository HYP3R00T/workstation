// The microphone in the message box before there is anything that hears: a click says what is needed and gets it.
import type { BuiltInSpeech } from "@workstation/protocol";
import {
  Button,
  ErrorLine,
  Hint,
  InputGroupButton,
  Popover,
  PopoverContent,
  PopoverTrigger,
  Spinner,
} from "@workstation/ui";
import { MicIcon } from "lucide-react";
import { useState } from "react";
import { setBuiltInSpeech, speechSize } from "@/state/core/media.ts";

export function GetSpeech({ speech }: { speech: BuiltInSpeech }) {
  const [open, setOpen] = useState(false);
  const [problem, setProblem] = useState<string>();
  const getting = speech.getting !== undefined;
  const label = getting
    ? `Getting the speech model: ${speechSize(speech)}`
    : "Dictate";
  const set = async (on: boolean) => setProblem(await setBuiltInSpeech(on));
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
                className="size-7 rounded-full"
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
        aria-label="Get dictation"
        className="w-72 gap-3"
      >
        <p className="text-sm">
          Dictation needs a speech model,{" "}
          {speechSize({ ...speech, getting: undefined })} once from
          huggingface.co. It understands English, and what you say stays on this
          computer.
        </p>
        <ErrorLine>{problem ?? speech.problem}</ErrorLine>
        <div className="flex items-center justify-end gap-2">
          {getting ? (
            <>
              <span role="status" className="text-xs text-muted-foreground">
                {speechSize(speech)}
              </span>
              <Button size="sm" variant="ghost" onClick={() => void set(false)}>
                Cancel
              </Button>
            </>
          ) : (
            <Button size="sm" onClick={() => void set(true)}>
              Get it
            </Button>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}
