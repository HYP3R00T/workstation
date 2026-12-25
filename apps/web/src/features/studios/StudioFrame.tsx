// A studio's screen, widget or card, drawn in a frame of its own (frame.ts). It shows once it is drawn, so it never
// flashes.
import type { PagePart } from "@workstation/protocol";
import { Button, ErrorLine } from "@workstation/ui";
import {
  type ReactNode,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { call } from "@/lib/api.ts";
import { DEFAULT_FONT } from "@/lib/fonts.ts";
import { notify } from "@/state/notice.ts";
import { usePreferences } from "@/state/preferences.tsx";
import { connect, FRAME, lookNow } from "./frame.ts";
import type { FromFrame, StudioPart } from "./frame-words.ts";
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
  select,
  setPointing,
  usePointing,
} from "./selection.ts";

/** How long a frame may stay empty before the app says so. It is drawn all the same when it comes later. */
const LATE_MS = 10_000;
/** How often Core hears that a screen is still open. */
const LOOK_MS = 5 * 60_000;

/** Whether the person is doing something now: a frame's own code cannot press the app's keys or open pages. */
const pressing = () => navigator.userActivation?.isActive !== false;

export function StudioFrame(props: {
  studio: LoadedStudio;
  part: StudioPart;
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
  fallback,
  retry,
}: Parameters<typeof StudioFrame>[0] & { retry: () => void }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const link = useRef<ReturnType<typeof connect>>(undefined);
  const values = usePreferences().preferences?.values;
  const uiFont = String(values?.["appearance.uiFont"] ?? DEFAULT_FONT.ui);
  const codeFont = String(values?.["appearance.codeFont"] ?? DEFAULT_FONT.code);
  const [drawn, setDrawn] = useState(false);
  const [height, setHeight] = useState<number>();
  const [problem, setProblem] = useState<string>();
  const [late, setLate] = useState<string>();
  const latest = useRef({ info, part, uiFont, codeFont });
  latest.current = { info, part, uiFont, codeFont };
  const { kind } = part;
  const { id } = info;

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
  }, [id]);

  useEffect(() => {
    const element = frame.current;
    if (element === null || web === undefined) return;
    const hear = (said: Parameters<Parameters<typeof connect>[2]>[0]) => {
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
        case "select":
          if (kind === "screen") selected(latest.current, said);
          return;
        case "picked":
          return picked(latest.current, said.part);
        case "link":
          if (/^https?:/.test(said.url) && pressing())
            window.open(said.url, "_blank", "noopener,noreferrer");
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
    );
    link.current = made;
    const stop = listen(id, (type, data) =>
      made.tell({ say: "event", type, data }),
    );
    return () => {
      stop();
      made.end();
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

  const pointing = usePointing() && kind !== "card" && drawn;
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
  if (problem !== undefined) return notice;
  return (
    <>
      {notice}
      <iframe
        ref={frame}
        {...FRAME}
        // Core's `studio_screen` tool finds the screen's page by this name.
        name={`studio-${kind}`}
        title={info.name}
        referrerPolicy="no-referrer"
        // A little wider than its place, with the same room inside: what sticks out of a list, such as the ground under
        // the row the pointer is on, is not cut off.
        className={kind === "screen" ? "block w-full" : "-mx-2 block"}
        style={{
          ...(kind === "screen" ? {} : { width: "calc(100% + 1rem)" }),
          height:
            notice !== null ? 0 : kind === "card" ? (height ?? 0) : "100%",
          visibility: drawn ? "visible" : "hidden",
          colorScheme: document.documentElement.style.colorScheme,
        }}
      />
    </>
  );
}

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

/** What the person pointed at in it, while they point; a frame cannot say so by itself. */
function picked(
  { info, part }: { info: LoadedStudio["info"]; part: StudioPart },
  what: PagePart | undefined,
): void {
  if (what === undefined) setPointing(false);
  else if (pointingNow() && pressing())
    pick(
      info.id,
      part.kind === "widget" ? `${part.id} (a widget)` : part.id,
      asPart(what),
    );
}

/** What the screen says is selected, for the person's next message. */
function selected(
  { info, part }: { info: LoadedStudio["info"]; part: StudioPart },
  { selection }: Extract<FromFrame, { say: "select" }>,
): void {
  select(
    selection === undefined
      ? undefined
      : {
          studio: info.id,
          screen: part.id,
          label: String(selection.label).slice(0, 200) || info.name,
          ...(selection.detail === undefined
            ? {}
            : { detail: String(selection.detail).slice(0, 20_000) }),
        },
  );
}
