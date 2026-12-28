// Dictation in the message box: a click records, another writes down what was said. Nothing is sent by itself. It shows
// once there is an engine that hears, and the sound goes to that engine only.
import type { HeardText } from "@workstation/protocol";
import { cn, Hint, InputGroupButton, Spinner } from "@workstation/ui";
import { MicIcon, SquareIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { request } from "@/lib/api.ts";
import { useMedia } from "@/state/core/media.ts";
import { useUnderWay } from "@/state/drafts/typed.ts";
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
  const hears = useMedia()?.using.hears;
  const [state, setState] = useState<"idle" | "recording" | "writing">("idle");
  useUnderWay(state !== "idle");
  const recorder = useRef<MediaRecorder>(undefined);
  // Leaving the page lets the microphone go, and what was said with it.
  useEffect(
    () => () => {
      const now = recorder.current;
      if (now === undefined) return;
      now.onstop = null;
      for (const track of now.stream.getTracks()) track.stop();
    },
    [],
  );
  // A browser gives the microphone only to a page from this computer or over https.
  if (hears === undefined || !navigator.mediaDevices) return null;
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
    const end = setTimeout(() => now.stop(), MOST_MS);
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
      ? "Stop and write it down"
      : state === "writing"
        ? "Writing it down"
        : "Dictate";
  return (
    <Hint
      label={label}
      render={
        <InputGroupButton
          size="icon-xs"
          aria-label={label}
          disabled={state === "writing"}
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
