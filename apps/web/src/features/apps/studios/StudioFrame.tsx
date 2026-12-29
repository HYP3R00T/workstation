// A studio's screen, widget or card, drawn in a frame of its own (frame.ts). It shows once it is drawn, so it never
// flashes. A screen the person left may stay loaded out of sight (kept-studios.ts): it is paused then, and what it says
// is not acted on.
import type { PagePart } from "@workstation/protocol";
import { Button, ErrorLine } from "@workstation/ui";
import {
  type ReactNode,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { call } from "@/lib/api.ts";
import { DEFAULT_FONT } from "@/lib/fonts.ts";
import { notify } from "@/state/news/notice.ts";
import { usePreferences } from "@/state/settings/preferences.tsx";
import { connect, lookNow } from "./frame.ts";
import type { FromFrame, StudioPart } from "./frame-words.ts";
import { drop } from "./kept-studios.ts";
import {
  type LoadedStudio,
  listen,
  openStudio,
  openStudioConversation,
} from "./runtime.ts";
import {
  asPart,
  pick,
  pointingNow,
  setPointing,
  usePointing,
} from "./selection.ts";
import { takeFrame } from "./spare-frame.ts";
import { goBackOrForward, onTurn, trails } from "./trails.ts";

/** How long a frame may stay empty before the app says so. It is drawn all the same when it comes later. */
const LATE_MS = 10_000;
/** How often Core hears that a screen is still open. */
const LOOK_MS = 5 * 60_000;

/** Whether the person is doing something now: a frame's own code cannot press the app's keys or open pages. */
const pressing = () => navigator.userActivation?.isActive !== false;

export function StudioFrame(props: {
  studio: LoadedStudio;
  part: StudioPart;
  /** Whether the person sees it. */
  shown?: boolean;
  /** Drawn instead when it fails. */
  fallback?: ReactNode;
}) {
  const { info, run } = props.studio;
  const [attempt, setAttempt] = useState(0);
  // Other screens are another page: a frame says that it is there once, to whoever opened it.
  return (
    <Frame
      key={`${info.id} ${run} ${attempt}`}
      retry={() => setAttempt(attempt + 1)}
      {...props}
    />
  );
}

function Frame({
  studio: { info, web },
  part,
  shown = true,
  fallback,
  retry,
}: Parameters<typeof StudioFrame>[0] & { retry: () => void }) {
  const place = useRef<HTMLDivElement>(null);
  const [frame, setFrame] = useState<HTMLIFrameElement>();
  const link = useRef<ReturnType<typeof connect>>(undefined);
  const values = usePreferences().preferences?.values;
  const uiFont = String(values?.["appearance.uiFont"] ?? DEFAULT_FONT.ui);
  const codeFont = String(values?.["appearance.codeFont"] ?? DEFAULT_FONT.code);
  const [drawn, setDrawn] = useState(false);
  const [height, setHeight] = useState<number>();
  const [problem, setProblem] = useState<string>();
  const [late, setLate] = useState<string>();
  const latest = useRef({ info, part, uiFont, codeFont, shown });
  latest.current = { info, part, uiFont, codeFont, shown };
  /** What its screen last said is selected: it goes along when the person points at something there. */
  const selection = useRef<Selected>(undefined);
  const { kind } = part;
  const { id } = info;
  // Before the next screen can say what is selected on it.
  // biome-ignore lint/correctness/useExhaustiveDependencies: another screen is the trigger
  useLayoutEffect(() => {
    selection.current = undefined;
  }, [part.id]);

  const log = useCallback(
    (message: string) =>
      void call("POST", "/api/client-errors", {
        where: `studio ${id}, ${kind}`,
        message,
      }),
    [id, kind],
  );

  // A studio that nobody looks at rests: this says that someone does.
  useEffect(() => {
    if (!shown) return;
    const look = () => {
      if (document.visibilityState === "visible")
        void call("POST", `/api/studios/${id}/open`);
    };
    look();
    const timer = setInterval(look, LOOK_MS);
    document.addEventListener("visibilitychange", look);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", look);
    };
  }, [id, shown]);

  // Before it is painted, so that whoever finds the screen finds its frame, too.
  useLayoutEffect(() => {
    if (place.current === null || web === undefined) return;
    const { frame: element, ready } = takeFrame(place.current, kind);
    element.style.visibility = "hidden";
    const hear = (said: Parameters<Parameters<typeof connect>[2]>[0]) => {
      if (said.say === "select") selection.current = said;
      if (!latest.current.shown) {
        // Out of sight it moves nobody anywhere. One that breaks there opens anew.
        if (said.say === "failed") drop(id);
        if (!["drawn", "height", "error", "moved"].includes(said.say)) return;
      }
      switch (said.say) {
        case "drawn":
          return setDrawn(true);
        case "height":
          return setHeight(said.height);
        case "failed":
          log(said.problem);
          return setProblem(said.problem);
        case "open":
          return openStudio({
            studio: id,
            screen: String(said.screen),
            params: said.params ?? {},
          });
        case "conversation":
          return openStudioConversation(
            id,
            Number(said.id),
            draftFrom(said.draft, element),
          );
        case "picked":
          return picked(latest.current, said.part, selection.current);
        case "link":
          if (/^https?:/.test(said.url) && pressing())
            window.open(said.url, "_blank", "noopener,noreferrer");
          return;
        case "used":
          if (kind === "screen") trails.use(id);
          return;
        case "side":
          if (pressing()) goBackOrForward(said.by === 1 ? 1 : -1);
          return;
        case "moved":
          if (kind === "screen") trails.moved(id, Number(said.to));
          return;
        case "back":
          if (kind === "screen") trails.goIn(id, Number(said.by));
          return;
        case "key": {
          if (!pressing() || !(said.ctrlKey || said.metaKey)) return;
          const { say, ...key } = said;
          document.body.dispatchEvent(
            new KeyboardEvent("keydown", {
              ...key,
              bubbles: true,
              cancelable: true,
            }),
          );
          return;
        }
        case "error":
          void call("POST", "/api/client-errors", {
            where: said.where,
            message: said.message,
            stack: said.stack,
          });
      }
    };
    const made = connect(
      element,
      () => {
        const now = latest.current;
        return {
          studio: now.info,
          web,
          look: lookNow(now.uiFont, now.codeFont),
          part: now.part,
        };
      },
      hear,
      ready,
    );
    link.current = made;
    const noTurn =
      kind === "screen"
        ? onTurn(id, (to) => made.tell({ say: "go", to }))
        : undefined;
    setFrame(element);
    const stop = listen(id, (type, data) =>
      made.tell({ say: "event", type, data }),
    );
    return () => {
      stop();
      noTurn?.();
      made.end();
      element.remove();
    };
  }, [id, web, kind, log]);

  useEffect(() => {
    if (drawn || problem !== undefined) return;
    const timer = setTimeout(() => {
      const message = link.current?.waits() ?? "It has nothing to draw.";
      setLate(message);
      log(message);
    }, LATE_MS);
    return () => clearTimeout(timer);
  }, [drawn, problem, log]);

  // Last of what is told on leaving, and first on coming back.
  useEffect(() => link.current?.show(shown), [shown]);

  const mark = JSON.stringify(part);
  // biome-ignore lint/correctness/useExhaustiveDependencies: the mark is the part's contents
  useEffect(() => link.current?.tell({ say: "part", part }), [mark]);
  useEffect(() => link.current?.tell({ say: "studio", studio: info }), [info]);
  useEffect(() => {
    const tell = () =>
      link.current?.tell({ say: "look", look: lookNow(uiFont, codeFont) });
    tell();
    const observer = new MutationObserver(tell);
    observer.observe(document.documentElement, {
      attributeFilter: ["class", "style", "data-motion"],
    });
    return () => observer.disconnect();
  }, [uiFont, codeFont]);

  const pointing = usePointing() && kind !== "card" && drawn && shown;
  useEffect(
    () => link.current?.tell({ say: "point", on: pointing }),
    [pointing],
  );

  const trouble = problem ?? (drawn ? undefined : late);
  const notice =
    trouble === undefined
      ? null
      : (fallback ?? (
          <div className="flex items-center gap-3 p-4">
            <ErrorLine className="text-sm">{trouble}</ErrorLine>
            <Button size="sm" variant="outline" onClick={retry}>
              Retry
            </Button>
          </div>
        ));
  const empty = notice !== null;
  useEffect(() => {
    if (frame === undefined) return;
    frame.title = info.name;
    // A little wider than its place, with the same room inside: what sticks out of a list, such as the ground under
    // the row the pointer is on, is not cut off.
    frame.className = kind === "screen" ? "block w-full" : "-mx-2 block";
    if (kind !== "screen") frame.style.width = "calc(100% + 1rem)";
    frame.style.height = empty
      ? "0"
      : kind === "card"
        ? `${height ?? 0}px`
        : "100%";
    frame.style.visibility = drawn ? "visible" : "hidden";
    frame.style.colorScheme = document.documentElement.style.colorScheme;
  });
  if (problem !== undefined) return notice;
  return (
    <>
      {notice}
      <div ref={place} className="contents" />
    </>
  );
}

type Selected = Extract<FromFrame, { say: "select" }> | undefined;

/**
 * What a studio wants in the person's message box. Once sent it is their own word, so it is put there only by a press in
 * the studio, never while they type elsewhere, as in that very box.
 */
function draftFrom(
  draft: string | undefined,
  frame: HTMLIFrameElement,
): string | undefined {
  if (draft === undefined) return undefined;
  if (pressing() && document.activeElement === frame)
    return String(draft).slice(0, 100_000);
  notify({ text: "Press it again to have its text in the message box." });
  return undefined;
}

/**
 * What the person pointed at in it, while they point; a frame cannot say so by itself. What the screen says is selected
 * is added for the agent, as the part alone may not tell which item or moment it belongs to.
 */
function picked(
  { info, part }: { info: LoadedStudio["info"]; part: StudioPart },
  what: PagePart | undefined,
  said: Selected,
): void {
  if (what === undefined) setPointing(false);
  if (what === undefined || !pointingNow() || !pressing()) return;
  const found = asPart(what);
  const { label, detail = "" } = said?.selection ?? {};
  if (label !== undefined)
    found.detail = `${found.detail}\nSelected on the screen: ${String(label).slice(0, 200)}\n${String(detail).slice(0, 5_000)}`;
  pick(
    info.id,
    part.kind === "widget" ? `${part.id} (a widget)` : part.id,
    found,
  );
}
