// The button under an answer that reads it aloud, there once there is an engine that speaks. One answer at a time.
import { IconButton, Spinner } from "@workstation/ui";
import { SquareIcon, Volume2Icon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { pageHeaders } from "@/lib/page-key.ts";
import { useMedia } from "@/state/core/media.ts";
import { spoken } from "./spoken.ts";

/** Stops what is being read now. */
let stopLast = () => {};

export function ReadAloud({ text }: { text: string }) {
  const speaks = useMedia()?.using.speaks;
  const [state, setState] = useState<"idle" | "making" | "reading">("idle");
  const [problem, setProblem] = useState<string>();
  const stop = useRef(() => {});
  useEffect(() => () => stop.current(), []);
  if (speaks === undefined) return null;
  const start = async () => {
    stopLast();
    setProblem(undefined);
    setState("making");
    const gone = new AbortController();
    let address: string | undefined;
    const sound = new Audio();
    const end = () => {
      gone.abort();
      sound.pause();
      if (address !== undefined) URL.revokeObjectURL(address);
      address = undefined;
      setState("idle");
    };
    stop.current = end;
    stopLast = end;
    sound.onended = end;
    try {
      const answer = await fetch("/api/media/speak", {
        method: "POST",
        headers: { ...pageHeaders(), "content-type": "application/json" },
        body: JSON.stringify({ text: spoken(text) }),
        signal: gone.signal,
      });
      if (!answer.ok)
        throw new Error(((await answer.json()) as { error: string }).error);
      address = URL.createObjectURL(await answer.blob());
      sound.src = address;
      if (gone.signal.aborted) return end();
      await sound.play();
      setState("reading");
    } catch (error) {
      if (gone.signal.aborted) return;
      end();
      setProblem((error as Error).message);
    }
  };
  return (
    <IconButton
      className="text-muted-foreground"
      label={problem ?? (state === "idle" ? "Read aloud" : "Stop reading")}
      onClick={() => (state === "idle" ? void start() : stop.current())}
    >
      {state === "idle" ? (
        <Volume2Icon
          className={problem === undefined ? "" : "text-destructive"}
        />
      ) : state === "making" ? (
        <Spinner />
      ) : (
        <SquareIcon className="size-3 fill-current" />
      )}
    </IconButton>
  );
}
