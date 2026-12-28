// The page of an artifact, in a frame that can reach neither Workstation nor the network (http/apart.ts in Core). It
// tells only what the person points at in it, and that they pressed Escape.
import { ARTIFACT_STUDIO } from "@workstation/protocol";
import inPage from "@workstation/protocol/in-page?raw";
import inPagePick from "@workstation/protocol/in-page-pick?raw";
import { Button } from "@workstation/ui";
import { useEffect, useRef, useState } from "react";
import {
  asPart,
  pick,
  pointingNow,
  setPointing,
  usePointing,
} from "@/features/apps/studios/selection.ts";

const PICKER = `${inPage}\n${inPagePick}`;

export function ArtifactFrame({
  src,
  title,
  screen,
  phone,
  dark,
  links,
  onEscape,
  onPicked,
}: {
  src: string;
  title: string;
  /** What the agent is told about where the person pointed. */
  screen: string;
  phone: boolean;
  /** It is drawn for a dark app. */
  dark: boolean;
  /** What it links to opens in the browser: only where no code of an agent's runs in it. */
  links: boolean;
  onEscape: () => void;
  onPicked: () => void;
}) {
  const frame = useRef<HTMLIFrameElement>(null);
  const [ready, setReady] = useState(false);
  const loads = useRef(0);
  const [left, setLeft] = useState(false);
  const act = useRef({ onEscape, onPicked });
  act.current = { onEscape, onPicked };
  const pointing = usePointing();
  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.source !== frame.current?.contentWindow) return;
      const said = Object(event.data) as Record<string, unknown>;
      if (said.ready === true) setReady(true);
      if (said.part === null) setPointing(false);
      if (said.escape === true) {
        if (pointingNow()) setPointing(false);
        else act.current.onEscape();
      }
      if (
        links &&
        typeof said.open === "string" &&
        /^(https?|mailto):/.test(said.open) &&
        !pointingNow() &&
        navigator.userActivation.isActive
      )
        window.open(said.open, "_blank", "noopener,noreferrer");
      // Only what the person really pressed, and only while they point.
      if (said.part && pointingNow() && navigator.userActivation.isActive) {
        pick(ARTIFACT_STUDIO, screen, asPart(said.part));
        act.current.onPicked();
      }
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [screen, links]);
  const taught = useRef(false);
  useEffect(() => {
    if (!ready || (!pointing && !taught.current)) return;
    // It has an origin of its own that no address names.
    frame.current?.contentWindow?.postMessage(
      { pick: pointing, ...(taught.current ? {} : { code: PICKER }) },
      "*",
    );
    taught.current = true;
  }, [ready, pointing]);
  if (left)
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-3 text-sm text-muted-foreground">
        It tried to open another page.
        <Button
          size="sm"
          variant="secondary"
          onClick={() => {
            loads.current = 0;
            taught.current = false;
            setReady(false);
            setLeft(false);
          }}
        >
          Show it again
        </Button>
      </div>
    );
  return (
    <div
      className={`flex min-h-0 flex-1 justify-center overflow-auto ${phone ? "bg-muted p-4" : ""}`}
    >
      <iframe
        ref={frame}
        title={title}
        src={src}
        sandbox="allow-scripts allow-forms"
        referrerPolicy="no-referrer"
        // A page that sets no background is read on white, as in a browser.
        className={`shrink-0 ${dark ? "[color-scheme:dark]" : "bg-white [color-scheme:light]"} ${phone ? "my-auto h-[844px] max-h-full w-[390px] max-w-full rounded-2xl" : "size-full"}`}
        onLoad={() => {
          loads.current += 1;
          if (loads.current > 1) setLeft(true);
        }}
      />
    </div>
  );
}
