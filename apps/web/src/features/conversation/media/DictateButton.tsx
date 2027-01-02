// Dictation in the message box: a click records, and the next one stops and puts what was said in the box. It never sends
// the message. Enter stops it too, and Escape drops it. The sound goes only to the engine that hears. Until dictation is
// switched on and has a model, the button leads to the setting.
import type { HeardText } from "@workstation/protocol";
import { cn, Hint, InputGroupButton, Spinner } from "@workstation/ui";
import { MicIcon, SquareIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { request } from "@/lib/api.ts";
import { useMedia } from "@/state/core/media.ts";
import { useUnderWay } from "@/state/drafts/typed.ts";
import { usePreferences } from "@/state/settings/preferences.tsx";
import { SetUpDictation } from "./SetUpDictation.tsx";
import { speechOf } from "./wav.ts";

/** What Core takes at once is a little more. */
const MOST_MS = 30 * 60_000;

export function DictateButton({
  onText,
  onProblem,
}: {
  onText: (text: string) => void;
  onProblem: (problem: string | undefined) => void;
}) {
  const { using, builtIn } = useMedia() ?? {};
  const hears = using?.hears;
  const on = usePreferences().value("dictation.on") === true;
  const [state, setState] = useState<"idle" | "recording" | "writing">("idle");
  useUnderWay(state !== "idle");
  const recorder = useRef<MediaRecorder>(undefined);
  const drop = () => {
    const now = recorder.current;
    if (now === undefined) return;
    recorder.current = undefined;
    now.onstop = null;
    now.stop();
    for (const track of now.stream.getTracks()) track.stop();
    setState("idle");
  };
  const dropNow = useRef(drop);
  dropNow.current = drop;
  // Leaving the page lets the microphone go, and what was said with it.
  useEffect(() => () => dropNow.current(), []);
  // Wherever the cursor is: an Enter in the box would send what was typed without what is being said.
  useEffect(() => {
    if (state === "idle") return;
    const onKey = (event: KeyboardEvent) => {
      const { key } = event;
      if (event.isComposing) return;
      // While it is written down there is nothing left to drop.
      if (key !== "Enter" && (key !== "Escape" || state === "writing")) return;
      event.preventDefault();
      event.stopPropagation();
      if (event.repeat) return;
      if (key === "Enter") recorder.current?.stop();
      else dropNow.current();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [state]);
  // A browser gives the microphone only to a page from this computer or over https.
  if (!navigator.mediaDevices) return null;
  if (state === "idle" && (!on || hears === undefined))
    return hears === undefined && builtIn === undefined ? null : (
      <SetUpDictation on={on} speech={builtIn} />
    );
  const start = async () => {
    onProblem(undefined);
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (error) {
      onProblem(
        (error as DOMException).name === "NotFoundError"
          ? "There is no microphone."
          : "The browser does not allow the microphone.",
      );
      return;
    }
    const parts: Blob[] = [];
    const now = new MediaRecorder(stream);
    recorder.current = now;
    now.ondataavailable = ({ data }) => void parts.push(data);
    const end = setTimeout(() => {
      if (now.state !== "inactive") now.stop();
    }, MOST_MS);
    now.onstop = async () => {
      clearTimeout(end);
      recorder.current = undefined;
      for (const track of stream.getTracks()) track.stop();
      setState("writing");
      try {
        const answer = await request<HeardText>(
          "POST",
          "/api/media/hear",
          await speechOf(new Blob(parts, { type: now.mimeType })),
        );
        if (!answer.ok) onProblem(answer.problem);
        else if (answer.value.text === "") onProblem("Nothing was heard.");
        else onText(answer.value.text);
      } catch {
        onProblem("Nothing was heard.");
      }
      setState("idle");
    };
    now.start();
    setState("recording");
  };
  const label =
    state === "recording"
      ? "Stop, and put the text in the box\nEscape drops it"
      : state === "writing"
        ? "Writing down what you said"
        : "Dictate";
  return (
    <Hint
      label={label}
      render={
        <InputGroupButton
          size="icon-xs"
          aria-label={label}
          disabled={state === "writing"}
          // The cursor stays in the box, so that the next Enter is for the message.
          onMouseDown={(event) => event.preventDefault()}
          onClick={() =>
            state === "recording" ? recorder.current?.stop() : void start()
          }
          className={cn(
            "size-7 rounded-full",
            state === "recording" &&
              "animate-pulse text-destructive hover:text-destructive",
          )}
        />
      }
    >
      {state === "writing" ? (
        <Spinner />
      ) : state === "recording" ? (
        <SquareIcon className="size-3 fill-current" />
      ) : (
        <MicIcon />
      )}
    </Hint>
  );
}
