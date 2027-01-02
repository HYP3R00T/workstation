// The top of Home's left half: the assistant's large face, one line on where to start, and her message box. Her eyes
// follow the pointer over all of Home, open wider while the box is in use, and she is glad to be pointed at.
import type { ProviderState, Workspace } from "@workstation/protocol";
import { Button, cn, Hint } from "@workstation/ui";
import { useRef, useState } from "react";
import { type FaceHandle, LiveFace } from "@/components/faces/LiveFace.tsx";
import { presenceOf } from "@/features/conversation/conversation-list/coordinator-mood.ts";
import {
  useGaze,
  useJoy,
  useNews,
} from "@/features/conversation/conversation-list/use-face.ts";
import { useUnreadSet } from "@/state/conversations/run-state.ts";
import { threadButton } from "@/state/conversations/threads-ahead.ts";
import { HOME, useMessageDraft } from "@/state/drafts/message-drafts.ts";
import { ATHENA } from "@/state/window/tab-moves.ts";
import { asksBehind, openSpace } from "@/state/window/tabs.ts";
import { ON_DEMAND } from "./HomeCard.tsx";
import { HomeComposer } from "./HomeComposer.tsx";

/** What the two buttons write. The first is finished by the person. */
const PARK = "Park this: ";
const PARKED = "We are caught up. What did we park?";

export function Athena({
  workspace,
  providers,
  line,
  why,
  onOpen,
}: {
  workspace: Workspace;
  providers: ProviderState | undefined;
  line: string;
  why: string;
  onOpen: (id: number) => void;
}) {
  const { profile, coordinator } = workspace;
  const now = Date.now();
  // Who looks at Home is here: she does not sleep.
  const presence = presenceOf(workspace, {
    unread: useUnreadSet(),
    visit: now,
    now,
  });
  const { mood } = presence;
  const face = useRef<FaceHandle>(null);
  const button = useRef<HTMLButtonElement>(null);
  const composer = useRef<HTMLDivElement>(null);
  const [over, setOver] = useState(false);
  const [writing, setWriting] = useState(false);
  const [joy, greet] = useJoy();
  useNews(face, presence);
  useGaze(face, {
    area: () => button.current?.closest<HTMLElement>("[data-home]"),
    middle: () => {
      const place = button.current?.getBoundingClientRect();
      return (
        place && {
          x: place.left + place.width / 2,
          y: place.top + place.height / 2,
        }
      );
    },
    follows: mood !== "working" && !joy && !over,
    rest: mood === "working" ? undefined : 0,
  });
  const [, setText] = useMessageDraft(HOME);
  const ahead = threadButton(coordinator);
  const say = (text: string) => {
    setText(text);
    const box = composer.current?.querySelector("textarea");
    box?.focus();
    // Once the text is in it.
    requestAnimationFrame(() =>
      box?.setSelectionRange(text.length, text.length),
    );
  };
  return (
    <section
      aria-label={profile.name}
      className="group/section flex flex-col items-center px-5 pt-8 pb-6 text-center"
    >
      <Hint
        label={`Open ${profile.name}`}
        render={
          <button
            ref={button}
            type="button"
            aria-label={`Open ${profile.name}`}
            {...ahead}
            onPointerEnter={() => {
              ahead.onPointerEnter();
              setOver(true);
              greet(1);
              face.current?.look(0, 0);
              face.current?.hop();
            }}
            onPointerLeave={() => {
              ahead.onPointerLeave();
              setOver(false);
            }}
            onClick={(event) => openSpace(ATHENA, asksBehind(event))}
            className="rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
        }
      >
        <LiveFace
          ref={face}
          avatar={profile.avatar}
          color={profile.color}
          mood={
            joy || (over && mood === "calm")
              ? "joy"
              : mood === "calm" && writing
                ? "attentive"
                : mood
          }
          className="size-21"
        />
      </Hint>
      <h1 className="mt-4 text-[28px] leading-tight font-medium tracking-tight text-balance">
        {line}
      </h1>
      <p className="mt-1.5 max-w-md text-[15px] text-muted-foreground text-pretty">
        {why}
      </p>
      {/* biome-ignore lint/a11y/noStaticElementInteractions: it only hears that the box inside is in use. */}
      <div
        ref={composer}
        className="mt-5 w-full max-w-xl text-left"
        onFocus={() => setWriting(true)}
        onBlur={() => setWriting(false)}
      >
        <HomeComposer
          workspace={workspace}
          providers={providers}
          onOpen={onOpen}
        />
      </div>
      <div className="mt-3 flex flex-wrap justify-center gap-2">
        {[
          ["Park an idea", PARK],
          ["What did we park?", PARKED],
        ].map(([label = "", text = ""]) => (
          <Button
            key={label}
            variant="ghost"
            size="sm"
            className={cn("text-muted-foreground", ON_DEMAND)}
            onClick={() => say(text)}
          >
            {label}
          </Button>
        ))}
      </div>
    </section>
  );
}
