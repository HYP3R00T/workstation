// The pill over a studio: a message to its agent without leaving what is on screen. It grows with what is typed, up to
// four lines, says in one line how the agent stands, and is dragged out of the way by its left edge. Its message box is the chat's own. The answers are in the
// whole chat, which its first button opens.
import { cn, IconButton, StatusIcon, STATUS as WORK } from "@workstation/ui";
import { GripVerticalIcon, PanelLeftIcon } from "lucide-react";
import {
  type KeyboardEvent,
  type PointerEvent,
  useEffect,
  useRef,
  useState,
} from "react";
import { Composer } from "@/features/chat/Composer.tsx";
import { handOverFiles } from "@/features/chat/use-attached.ts";
import { useBoxOffers } from "@/features/chat/use-box-offers.ts";
import { useConversationCommands } from "@/features/chat/use-conversation-commands.ts";
import { PointButton } from "@/features/studios/PointButton.tsx";
import { handOverText } from "@/state/prefill.ts";
import { failureText } from "@/state/run-state.ts";
import { typedNow } from "@/state/typed.ts";
import type { Conversation } from "./App.tsx";
import { type PillPlace, pillState, placeAt, readPlace } from "./pill.ts";

const PLACE_KEY = "workstation.studio.pill";
/** From this many letters on, the pill is wider. */
const LONG = 36;

export function StudioPill({
  conversation,
  ready,
  problem: cannot,
  name,
  onOpenChat,
}: {
  conversation: Conversation;
  /** Whether the conversation is the studio's yet. */
  ready: boolean;
  problem: string | undefined;
  /** Who gets the message. */
  name: string;
  onOpenChat: () => void;
}) {
  const { live, items, send, stop } = conversation;
  const [text, setText] = useState("");
  const [problem, setProblem] = useState<string>();
  const [place, setPlace] = useState<PillPlace>(() =>
    readPlace(localStorage.getItem(PLACE_KEY)),
  );
  const [dragging, setDragging] = useState(false);
  /** An answer came while the pill was here, and nothing was sent since. */
  const [answered, setAnswered] = useState(false);
  const wasBusy = useRef(live.busy);
  useEffect(() => {
    if (wasBusy.current !== live.busy) setAnswered(!live.busy);
    wasBusy.current = live.busy;
  }, [live.busy]);
  const pill = useRef<HTMLDivElement>(null);
  const offers = useBoxOffers(conversation, true);
  useConversationCommands(conversation, true, setProblem);

  const openChat = () => {
    handOverText(typedNow());
    handOverFiles();
    onOpenChat();
  };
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
  const state = pillState({ live, items, answered, stopped, problem: wrong });
  const wide = text.length > LONG || text.includes("\n");
  return (
    <>
      {/* Over the studio's frame, which would take the pointer when it is dragged there. */}
      {dragging ? <div className="fixed inset-0 z-10 cursor-grabbing" /> : null}
      <section
        ref={pill}
        aria-label={`Message ${name}`}
        data-dragging={dragging || undefined}
        style={{
          // Its width in a variable, so that it stays whole inside the studio wherever it was put.
          ["--w" as string]: `min(${wide ? 600 : 460}px, 100% - 24px)`,
          width: "var(--w)",
          left: `clamp(12px, ${place.x * 100}% - var(--w) / 2, 100% - var(--w) - 12px)`,
          [place.edge]: `min(${place.off}px, 50%)`,
        }}
        className="absolute z-10 flex rounded-[22px] bg-popover p-1.5 text-popover-foreground shadow-[0_8px_30px_rgb(0_0_0/0.28)] ring-1 ring-foreground/12 transition-[width,left] duration-(--motion-duration) data-dragging:transition-none"
      >
        {/* The whole left edge, so that it is in the middle however high the pill is. */}
        <button
          type="button"
          data-grip=""
          aria-label="Move the message box"
          onPointerDown={drag}
          onKeyDown={nudge}
          className="grid w-6 shrink-0 cursor-grab touch-none place-items-center rounded-l-2xl text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring active:cursor-grabbing [&_svg]:size-4"
        >
          <GripVerticalIcon />
        </button>
        <div className="flex min-w-0 flex-1 flex-col">
          {state === undefined ? null : (
            <button
              type="button"
              onClick={openChat}
              className="flex min-w-0 items-center gap-2 rounded-lg px-2.5 py-1 text-left text-xs outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"
            >
              <StatusIcon status={state.status} dot />
              <span
                aria-live="polite"
                className={cn("truncate", WORK[state.status].text)}
              >
                {state.text}
              </span>
            </button>
          )}
          <Composer
            row={{
              start: (
                <>
                  <IconButton label="Open the whole chat" onClick={openChat}>
                    <PanelLeftIcon />
                  </IconButton>
                  <PointButton />
                </>
              ),
              below: place.edge === "top",
              wait: !ready,
              onText: setText,
            }}
            attachments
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
      </section>
    </>
  );
}
