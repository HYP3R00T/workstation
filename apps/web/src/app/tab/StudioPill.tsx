// The pill over a studio: a message to its agent without leaving what is on screen. The text has its whole width, with the
// buttons and the model under it, as in the chat, whose message box it is. It grows down or up with the text, to four
// lines. Over it is how the agent stands, its answer or its question (PillTalk.tsx). Its left edge drags it out of the way.
import { cn } from "@workstation/ui";
import { GripVerticalIcon, PanelLeftIcon } from "lucide-react";
import {
  type KeyboardEvent,
  type PointerEvent,
  useEffect,
  useRef,
  useState,
} from "react";
import { PointButton } from "@/features/apps/studios/PointButton.tsx";
import { BoxButton } from "@/features/conversation/chat/composer/BoxButton.tsx";
import { Composer } from "@/features/conversation/chat/composer/Composer.tsx";
import { useBoxOffers } from "@/features/conversation/chat/composer/use-box-offers.ts";
import { useConversationCommands } from "@/features/conversation/chat/use-conversation-commands.ts";
import { failureText } from "@/state/conversations/run-state.ts";
import { conversationPlace } from "@/state/drafts/message-drafts.ts";
import { ComposerContext, ComposerControls } from "./conversation-parts.tsx";
import { PillTalk, pillAsks } from "./PillTalk.tsx";
import { type PillPlace, pillState, placeAt, readPlace } from "./pill.ts";
import type { Conversation } from "./talk.ts";

const PLACE_KEY = "workstation.studio.pill";
export function StudioPill({
  conversation,
  ready,
  problem: cannot,
  name,
  onOpenChat,
  onOpenSteps,
}: {
  conversation: Conversation;
  /** Whether the conversation is the studio's yet. */
  ready: boolean;
  problem: string | undefined;
  /** Who gets the message. */
  name: string;
  onOpenChat: () => void;
  onOpenSteps: () => void;
}) {
  const { live, items, send, stop } = conversation;
  const [problem, setProblem] = useState<string>();
  const [place, setPlace] = useState<PillPlace>(() =>
    readPlace(localStorage.getItem(PLACE_KEY)),
  );
  const [dragging, setDragging] = useState(false);
  /** An answer came while the pill was here, and nothing was sent since. */
  const [answered, setAnswered] = useState(false);
  const [reading, setReading] = useState(false);
  const wasBusy = useRef(live.busy);
  useEffect(() => {
    if (wasBusy.current !== live.busy) setAnswered(!live.busy);
    wasBusy.current = live.busy;
  }, [live.busy]);
  const pill = useRef<HTMLDivElement>(null);
  const offers = useBoxOffers(conversation, true);
  useConversationCommands(conversation, true, setProblem);

  const move = (next: PillPlace, done: boolean) => {
    setPlace(next);
    if (done) localStorage.setItem(PLACE_KEY, JSON.stringify(next));
  };
  const drag = (event: PointerEvent<HTMLButtonElement>) => {
    const around = pill.current?.parentElement?.getBoundingClientRect();
    const box = pill.current?.getBoundingClientRect();
    if (around === undefined || box === undefined || event.button !== 0) return;
    const grip = event.currentTarget;
    setDragging(true);
    grip.setPointerCapture(event.pointerId);
    const dx = event.clientX - box.left;
    const dy = event.clientY - box.top;
    let last = place;
    grip.onpointermove = ({ clientX, clientY }) => {
      last = placeAt(
        {
          x: clientX - dx - around.left,
          y: clientY - dy - around.top,
          width: box.width,
          height: box.height,
        },
        around,
      );
      move(last, false);
    };
    grip.onlostpointercapture = () => {
      grip.onpointermove = null;
      grip.onlostpointercapture = null;
      setDragging(false);
      move(last, true);
    };
  };
  const nudge = (event: KeyboardEvent) => {
    const x = { ArrowLeft: -0.05, ArrowRight: 0.05 }[event.key];
    const up = { ArrowUp: 24, ArrowDown: -24 }[event.key];
    if (x === undefined && up === undefined) return;
    event.preventDefault();
    const step = place.edge === "bottom" ? (up ?? 0) : -(up ?? 0);
    move(
      {
        ...place,
        x: Math.min(1, Math.max(0, place.x + (x ?? 0))),
        off: Math.max(8, place.off + step),
      },
      true,
    );
  };

  const wrong =
    problem ??
    cannot ??
    (conversation.status === "offline"
      ? "Core does not answer. Messages wait until it is back."
      : live.failure !== undefined &&
          live.failure.reason !== "reset" &&
          live.failure.reason !== "aborted"
        ? failureText(live.failure.reason)
        : undefined);
  const stopped = live.failure?.reason === "aborted";
  const asks = pillAsks(conversation);
  const state = pillState({
    live: { busy: live.busy, asks },
    items,
    answered,
    stopped,
    problem: wrong,
  });
  return (
    <>
      {/* Over the studio's frame, which would take the pointer when it is dragged there. */}
      {dragging ? <div className="fixed inset-0 z-10 cursor-grabbing" /> : null}
      <section
        ref={pill}
        aria-label={`Message ${name}`}
        style={{
          // Its width in a variable, so that it stays whole inside the studio wherever it was put.
          ["--w" as string]: `min(600px, 100% - 24px)`,
          width: "var(--w)",
          left: `clamp(12px, ${place.x * 100}% - var(--w) / 2, 100% - var(--w) - 12px)`,
          [place.edge]: `min(${place.off}px, 50%)`,
          maxHeight: `calc(100% - min(${place.off}px, 50%) - 8px)`,
        }}
        className="absolute z-10 flex flex-col rounded-[22px] bg-popover p-1.5 pl-5 text-popover-foreground shadow-[0_8px_30px_rgb(0_0_0/0.28)] ring-1 ring-foreground/12"
      >
        {/* The whole left edge, so that it is in the middle however high the pill is. */}
        <button
          type="button"
          data-grip=""
          aria-label="Move the message box"
          onPointerDown={drag}
          // Else the browser drags or selects text instead, and takes the pointer. The focus is for the arrow keys.
          onMouseDown={(event) => {
            event.preventDefault();
            event.currentTarget.focus();
          }}
          onKeyDown={nudge}
          className="absolute inset-y-0 left-0 grid w-5 cursor-grab touch-none place-items-center rounded-l-[22px] text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring active:cursor-grabbing [&_svg]:size-4"
        >
          <GripVerticalIcon />
        </button>
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          {state === undefined ? null : (
            <PillTalk
              conversation={conversation}
              state={state}
              ask={asks[0]}
              offers={offers}
              reading={reading}
              onReading={setReading}
              onOpenChat={onOpenChat}
              onOpenSteps={onOpenSteps}
            />
          )}
          {/* As wide as the pill, so that a list opened from the box is too, and lies over an answer above it. Its own
              edge lies over the grip and lets the pointer through to it. */}
          <div
            className={cn(
              "pointer-events-none relative -mr-1.5 -mb-1.5 -ml-5 shrink-0 pr-1.5 pb-1.5 pl-5 *:pointer-events-auto",
              state === undefined && "-mt-1.5 pt-1.5",
            )}
          >
            <Composer
              inside={{
                start: (
                  <>
                    <BoxButton label="Open the whole chat" onClick={onOpenChat}>
                      <PanelLeftIcon />
                    </BoxButton>
                    <PointButton className="rounded-full" />
                    <ComposerContext
                      conversation={conversation}
                      id={conversation.conversationId}
                    />
                  </>
                ),
                below: place.edge === "top",
              }}
              // Until then it may still be the conversation from before.
              place={
                ready && conversation.selected !== undefined
                  ? conversationPlace(conversation.selected)
                  : undefined
              }
              wait={!ready}
              attachments
              controls={
                <ComposerControls
                  conversation={conversation}
                  id={conversation.conversationId}
                />
              }
              busy={live.busy}
              placeholder={`Message ${name}…`}
              skills={offers.skills}
              agents={offers.agents}
              activeAgent={offers.agentName}
              onAgent={offers.switchAgent}
              pathScope={offers.pathScope}
              blind={offers.blind}
              onSend={(message, mode, carried) => {
                setProblem(undefined);
                setAnswered(false);
                void send(message, mode, carried).then(setProblem);
              }}
              onStop={stop}
              {...(live.failure !== undefined &&
              !live.busy &&
              live.failure.reason !== "reset"
                ? {
                    onContinue: () =>
                      void conversation.continueAnswer().then(setProblem),
                  }
                : {})}
            />
          </div>
        </div>
      </section>
    </>
  );
}
