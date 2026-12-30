// The coordinator's face in the title bar of its conversation: glad when it opens, and it reads along while you type.
import type { Workspace } from "@workstation/protocol";
import { useEffect, useRef } from "react";
import { type FaceHandle, LiveFace } from "@/components/faces/LiveFace.tsx";
import { presenceOf, visited } from "./coordinator-mood.ts";
import { useJoy, useNews } from "./use-face.ts";

/** This many letters bring its eyes from the start of a line to the end. */
const LINE = 80;

/** Its conversation is on screen, so nothing in it is unread. */
const NOTHING: ReadonlySet<number> = new Set();

export function CoordinatorFace({ workspace }: { workspace: Workspace }) {
  const { profile } = workspace;
  const now = Date.now();
  const presence = presenceOf(workspace, { unread: NOTHING, visit: now, now });
  const { mood } = presence;
  const root = useRef<HTMLSpanElement>(null);
  const face = useRef<FaceHandle>(null);
  const [joy, greet] = useJoy();
  useNews(face, presence);
  useEffect(() => {
    greet(1);
    visited();
    return visited;
  }, [greet]);
  useEffect(() => {
    // The conversation this title bar is of: another one may be open beside it.
    const chat = root.current?.closest("header")?.parentElement;
    if (mood === "working" || chat == null) return;
    const listening = new AbortController();
    chat.addEventListener(
      "input",
      ({ target }) => {
        if (!(target instanceof HTMLElement)) return;
        const letters = (target.textContent ?? "").length % LINE;
        face.current?.look((letters / LINE) * 1.4 - 0.4, 0.9);
      },
      { passive: true, signal: listening.signal },
    );
    return () => listening.abort();
  }, [mood]);
  return (
    <span ref={root} className="flex shrink-0">
      <LiveFace
        ref={face}
        avatar={profile.avatar}
        color={profile.color}
        mood={joy ? "joy" : mood === "calm" ? "attentive" : mood}
      />
    </span>
  );
}
