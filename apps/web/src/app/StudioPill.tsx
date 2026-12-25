// The pill over a studio: a message to its agent without leaving what is on screen. It grows with what is typed, up to
// four lines, says in one line how the agent stands, and is dragged out of the way by its handle. The answers are in the
// whole chat, which its first button opens.
import {
  Button,
  cn,
  IconButton,
  StatusIcon,
  STATUS as WORK,
} from "@workstation/ui";
import {
  ArrowUpIcon,
  GripVerticalIcon,
  PanelLeftIcon,
  SquareIcon,
} from "lucide-react";
import {
  type KeyboardEvent,
  type PointerEvent,
  useEffect,
  useRef,
  useState,
} from "react";
import { Removable } from "@/features/chat/AttachedRow.tsx";
import { PointButton } from "@/features/studios/PointButton.tsx";
import { SelectionChip } from "@/features/studios/SelectionChip.tsx";
import { dropSelection, useSelection } from "@/features/studios/selection.ts";
import { usePreferences } from "@/state/preferences.tsx";
import { handOverText, onPrefill, takePrefill } from "@/state/prefill.ts";
import { failureText } from "@/state/run-state.ts";
import { useKeepTyped } from "@/state/typed.ts";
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
  useKeepTyped(text);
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
  const pill = useRef<HTMLFormElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const selection = useSelection();
  const withModifier =
    usePreferences().value("appearance.sendWith") === "mod-enter";

  // Words left for the next message box, such as those typed in the chat before it was closed.
  useEffect(() => {
    const take = () => {
      const left = takePrefill();
      if (left !== undefined)
        setText((now) => (now.trim() === "" ? left : `${left}\n\n${now}`));
    };
    take();
    return onPrefill(take);
  }, []);
  // Something was pointed at: the words about it come next.
  useEffect(() => {
    if (selection !== undefined) field.current?.focus({ preventScroll: true });
  }, [selection]);

  const openChat = () => {
    handOverText(text);
    onOpenChat();
  };
  const submit = () => {
    const message = text.trim();
    if (message === "" || !ready) return;
    // Commands and agents have their lists in the whole chat.
    if (/^[/#]/.test(message)) return openChat();
    setText("");
    setProblem(undefined);
    setAnswered(false);
    dropSelection();
    void send(
      message,
      live.busy ? "steer" : undefined,
      selection === undefined ? undefined : { selection },
    ).then(setProblem);
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
    if (event.shiftKey || (event.ctrlKey || event.metaKey) !== withModifier)
      return;
    event.preventDefault();
    submit();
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
      : live.failure !== undefined && live.failure.reason !== "reset"
        ? failureText(live.failure.reason)
        : undefined);
  const state = pillState({ live, items, answered, problem: wrong });
  const wide = text.length > LONG || text.includes("\n");
  const stops = live.busy && text.trim() === "";
  return (
    <>
      {/* Over the studio's frame, which would take the pointer when it is dragged there. */}
      {dragging ? <div className="fixed inset-0 z-10 cursor-grabbing" /> : null}
      <form
        ref={pill}
        aria-label={`Message ${name}`}
        data-dragging={dragging || undefined}
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
        style={{
          // Its width in a variable, so that it stays whole inside the studio wherever it was put.
          ["--w" as string]: `min(${wide ? 600 : 460}px, 100% - 24px)`,
          width: "var(--w)",
          left: `clamp(12px, ${place.x * 100}% - var(--w) / 2, 100% - var(--w) - 12px)`,
          [place.edge]: `min(${place.off}px, 50%)`,
        }}
        className="absolute z-10 flex flex-col rounded-[22px] bg-popover p-1.5 text-popover-foreground shadow-[0_8px_30px_rgb(0_0_0/0.28)] ring-1 ring-foreground/12 transition-[width,left] duration-(--motion-duration) data-dragging:transition-none"
      >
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
        {selection === undefined ? null : (
          <div className="px-2 pt-1.5 pb-0.5">
            <Removable label="Leave out the selection" onRemove={dropSelection}>
              <SelectionChip selection={selection} />
            </Removable>
          </div>
        )}
        <div className="flex items-end gap-0.5">
          <button
            type="button"
            data-grip=""
            aria-label="Move the message box"
            onPointerDown={drag}
            onKeyDown={nudge}
            className="grid h-8 w-5 shrink-0 cursor-grab touch-none place-items-center rounded-md text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring active:cursor-grabbing [&_svg]:size-4"
          >
            <GripVerticalIcon />
          </button>
          <IconButton label="Open the whole chat" onClick={openChat}>
            <PanelLeftIcon />
          </IconButton>
          <PointButton />
          {/* Four lines of 20px; then it scrolls. */}
          <textarea
            ref={field}
            rows={1}
            value={text}
            aria-label={`Message ${name}`}
            placeholder={`Message ${name}…`}
            onChange={(event) => setText(event.target.value)}
            onKeyDown={onKeyDown}
            className="field-sizing-content my-1.5 max-h-20 min-h-5 min-w-0 flex-1 resize-none bg-transparent px-2 text-sm leading-5 outline-none placeholder:truncate placeholder:text-muted-foreground max-sm:text-base"
          />
          <Button
            type={stops ? "button" : "submit"}
            size="icon-sm"
            aria-label={stops ? "Stop" : "Send"}
            disabled={!stops && (!ready || text.trim() === "")}
            onClick={stops ? () => void stop().then(setProblem) : undefined}
            className="rounded-full"
          >
            {stops ? <SquareIcon className="fill-current" /> : <ArrowUpIcon />}
          </Button>
        </div>
      </form>
    </>
  );
}
