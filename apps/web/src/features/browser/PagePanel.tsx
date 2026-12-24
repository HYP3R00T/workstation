// The page an agent has open, beside the conversation: the person sees it live, uses it, and points at what they mean.
// What they point at goes with their next message, as a label over the message box.
import {
  PAGE_SIZES,
  PAGE_STUDIO,
  type PageBox,
  type PagePart,
  type PageState,
} from "@workstation/protocol";
import { IconButton, Input, Segmented } from "@workstation/ui";
import {
  ArrowLeftIcon,
  MonitorIcon,
  MousePointerClickIcon,
  RotateCwIcon,
  SmartphoneIcon,
  TabletIcon,
  XIcon,
} from "lucide-react";
import {
  type PointerEvent,
  type ReactNode,
  useEffect,
  useRef,
  useState,
} from "react";
import {
  pick,
  select,
  usePicks,
  useSelection,
} from "@/features/studios/selection.ts";
import { useShell } from "@/state/shell.ts";
import { act, pointAt, useLivePage } from "./page.ts";

const ICONS: Record<PageState["size"], ReactNode> = {
  desktop: <MonitorIcon />,
  tablet: <TabletIcon />,
  phone: <SmartphoneIcon />,
};
const NAMES = { desktop: "Desktop", tablet: "Tablet", phone: "Phone" } as const;

/** Moving this far with the button down marks an area. */
const DRAG = 6;
const NAMED_KEYS =
  /^(Enter|Tab|Escape|Backspace|Delete|Home|End|PageUp|PageDown|Arrow\w+)$/;

export function PagePanel({ conversationId }: { conversationId: number }) {
  const { state, frame } = useLivePage(conversationId);
  const [typed, setTyped] = useState<string>();
  const [problem, setProblem] = useState<string>();
  const [picking, setPicking] = useState(false);
  const selection = useSelection();
  const open = state?.open === true;
  const shell = useRef(useShell());
  useEffect(() => {
    const { widen } = shell.current;
    widen(true);
    return () => widen(false);
  }, []);
  const url = state?.url ?? "";
  const run = (what: Parameters<typeof act>[1]) =>
    void act(conversationId, what).then(setProblem);

  const picks = usePicks();
  const here = selection?.studio === PAGE_STUDIO && selection.screen === url;
  // On another page they are not there.
  // biome-ignore lint/correctness/useExhaustiveDependencies: leaving the page is the reason.
  useEffect(() => () => select(undefined), [url, conversationId]);

  return (
    <div className="flex h-full min-h-0 flex-col gap-2">
      <form
        className="flex items-center gap-1"
        onSubmit={(event) => {
          event.preventDefault();
          if (typed !== undefined && typed.trim() !== "")
            run({ do: "open", url: typed });
          setTyped(undefined);
        }}
      >
        <IconButton
          label="Back"
          disabled={!open}
          onClick={() => run({ do: "back" })}
        >
          <ArrowLeftIcon />
        </IconButton>
        <IconButton
          label="Reload"
          disabled={!open}
          onClick={() => run({ do: "reload" })}
        >
          <RotateCwIcon />
        </IconButton>
        <Input
          aria-label="Address"
          placeholder="localhost:3000"
          className="h-8 min-w-0 flex-1"
          value={typed ?? url}
          onChange={(event) => setTyped(event.target.value)}
          onBlur={() => typed === "" && setTyped(undefined)}
        />
        <IconButton
          label="Point at something"
          aria-pressed={picking}
          className={picking ? "bg-foreground/15" : ""}
          disabled={!open}
          onClick={() => setPicking(!picking)}
        >
          <MousePointerClickIcon />
        </IconButton>
      </form>
      {problem === undefined ? null : (
        <p role="alert" className="text-xs text-destructive">
          {problem}
        </p>
      )}
      {!open ? (
        <p className="py-6 text-center text-xs text-muted-foreground">
          No page is open
        </p>
      ) : (
        <>
          <View
            conversationId={conversationId}
            state={state}
            frame={frame}
            picking={picking}
            picks={here ? picks : []}
            onPick={(part) => pick(PAGE_STUDIO, url, part)}
            onProblem={setProblem}
          />
          <div className="flex items-center justify-between">
            <Segmented
              iconsOnly
              label="Window"
              value={state.size}
              onChange={(size) => run({ do: "size", size })}
              options={PAGE_SIZES.map((size) => ({
                value: size,
                label: NAMES[size],
                icon: ICONS[size],
              }))}
            />
            <IconButton
              label="Close the page"
              onClick={() => run({ do: "close" })}
            >
              <XIcon />
            </IconButton>
          </div>
        </>
      )}
    </div>
  );
}

function View({
  conversationId,
  state,
  frame,
  picking,
  picks,
  onPick,
  onProblem,
}: {
  conversationId: number;
  state: PageState;
  frame: string | undefined;
  picking: boolean;
  picks: readonly PagePart[];
  onPick: (part: PagePart) => void;
  onProblem: (problem: string | undefined) => void;
}) {
  const area = useRef<HTMLDivElement>(null);
  const [over, setOver] = useState<PagePart>();
  const [drag, setDrag] = useState<PageBox>();
  const from = useRef<{ x: number; y: number }>(undefined);
  const asking = useRef(false);
  const rolled = useRef(0);
  const run = (what: Parameters<typeof act>[1]) =>
    void act(conversationId, what).then(onProblem);
  useEffect(() => {
    if (!picking) setOver(undefined);
  }, [picking]);

  /** Where in the page the pointer is. */
  const at = (event: { clientX: number; clientY: number }) => {
    const box = area.current?.getBoundingClientRect();
    if (box === undefined) return { x: 0, y: 0 };
    return {
      x: ((event.clientX - box.left) / box.width) * state.width,
      y: ((event.clientY - box.top) / box.height) * state.height,
    };
  };
  const between = (
    a: { x: number; y: number },
    b: { x: number; y: number },
  ): PageBox => ({
    x: Math.min(a.x, b.x),
    y: Math.min(a.y, b.y),
    width: Math.abs(a.x - b.x),
    height: Math.abs(a.y - b.y),
  });

  const move = (event: PointerEvent) => {
    if (!picking) return;
    const here = at(event);
    if (from.current !== undefined) {
      const box = between(from.current, here);
      setDrag(Math.max(box.width, box.height) > DRAG ? box : undefined);
      return;
    }
    // One question at a time: the pointer moves faster than answers come.
    if (asking.current) return;
    asking.current = true;
    void pointAt(conversationId, here)
      .then(setOver)
      .finally(() => {
        asking.current = false;
      });
  };
  const up = (event: PointerEvent) => {
    const start = from.current;
    from.current = undefined;
    setDrag(undefined);
    if (start === undefined) return;
    const here = at(event);
    if (!picking) return run({ do: "press", ...here });
    const box = between(start, here);
    void pointAt(conversationId, {
      ...(Math.max(box.width, box.height) > DRAG ? box : here),
      keep: true,
    }).then((part) => part && onPick(part));
  };

  // React's own wheel listener cannot keep the panel around it from scrolling too.
  // biome-ignore lint/correctness/useExhaustiveDependencies: it reads the size of the page when used.
  useEffect(() => {
    const element = area.current;
    if (element === null) return;
    const wheel = (event: WheelEvent) => {
      event.preventDefault();
      const waiting = rolled.current !== 0;
      rolled.current += event.deltaY;
      if (waiting) return;
      const here = at(event);
      setTimeout(() => {
        const by = rolled.current;
        rolled.current = 0;
        setOver(undefined);
        run({ do: "scroll", ...here, by });
      }, 60);
    };
    element.addEventListener("wheel", wheel, { passive: false });
    return () => element.removeEventListener("wheel", wheel);
  }, [conversationId, state.width]);

  const mark = (box: PageBox, name: string, strong: boolean, key: string) => (
    <div
      key={key}
      className={`pointer-events-none absolute rounded-xs outline-2 outline-primary ${strong ? "" : "bg-primary/10"}`}
      style={{
        left: `${(box.x / state.width) * 100}%`,
        top: `${(box.y / state.height) * 100}%`,
        width: `${(box.width / state.width) * 100}%`,
        height: `${(box.height / state.height) * 100}%`,
      }}
    >
      {name === "" ? null : (
        <span
          className={`absolute left-0 max-w-60 truncate rounded-sm bg-primary px-1 text-[0.6875rem] whitespace-nowrap text-primary-foreground ${box.y > 40 ? "bottom-full mb-0.5" : "top-full mt-0.5"}`}
        >
          {name}
        </span>
      )}
    </div>
  );

  return (
    <div className="flex min-h-0 flex-1 items-start justify-center overflow-hidden">
      {/* biome-ignore lint/a11y/noNoninteractiveTabindex: keys typed here go to the page. */}
      <div
        ref={area}
        role="application"
        aria-label={state.title || state.url}
        // biome-ignore lint/a11y/noNoninteractiveTabindex: keys typed here go to the page.
        tabIndex={0}
        className={`relative max-h-full w-full overflow-hidden rounded-lg bg-muted outline-none focus-visible:ring-2 focus-visible:ring-ring ${picking ? "cursor-crosshair" : ""}`}
        style={{
          aspectRatio: `${state.width} / ${state.height}`,
          // As wide as the panel, or as its height leaves room for.
          width: `min(100%, calc((100dvh - 15rem) * ${state.width / state.height}))`,
        }}
        onPointerDown={(event) => {
          if (event.button !== 0) return;
          from.current = at(event);
          event.currentTarget.setPointerCapture(event.pointerId);
        }}
        onPointerMove={move}
        onPointerUp={up}
        onPointerLeave={() => setOver(undefined)}
        onKeyDown={(event) => {
          if (event.ctrlKey || event.metaKey || event.altKey) return;
          if (NAMED_KEYS.test(event.key)) run({ do: "key", key: event.key });
          else if (event.key.length === 1) run({ do: "type", text: event.key });
          else return;
          event.preventDefault();
        }}
      >
        {frame === undefined ? null : (
          <img
            src={frame}
            alt=""
            draggable={false}
            className="size-full select-none"
          />
        )}
        {picks.map((part, at) =>
          mark(part.box, String(at + 1), true, `${at} ${part.label}`),
        )}
        {drag !== undefined
          ? mark(drag, "", false, "drag")
          : picking && over !== undefined
            ? mark(
                over.box,
                `${over.label} ${Math.round(over.box.width)}×${Math.round(over.box.height)}`,
                false,
                "over",
              )
            : null}
      </div>
    </div>
  );
}
