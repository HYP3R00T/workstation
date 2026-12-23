// One of the owner's own widgets: a page an agent wrote, in a frame that can reach neither Workstation nor the network
// (widgets/page.ts and http/apart.ts in Core). The frame is given its data, the theme's colours and what it asks to
// read of Workstation (widget-reads.ts), and hands back what the person did in it. An answer or a link counts only while
// the person is really pressing something, so a page cannot send or open any by itself.
import { type OwnWidget, WIDGET_STUDIO } from "@workstation/protocol";
import inPage from "@workstation/protocol/in-page?raw";
import inPagePick from "@workstation/protocol/in-page-pick?raw";
import type { StudioWidgetProps } from "@workstation/studio-api";
import { Button } from "@workstation/ui";
import { useCallback, useEffect, useRef, useState } from "react";
import { readable } from "@/features/studios/frame-paths.ts";
import {
  asPart,
  pick,
  pointingNow,
  setPointing,
  usePointing,
} from "@/features/studios/selection.ts";
import { call } from "@/lib/api.ts";
import { setIdle } from "./idle.ts";
import { useWidgetData, useWidgetState, widgetPath } from "./surfaces.ts";
import { go, useWidgetReads } from "./widget-reads.ts";

/** Added to a widget's page once the person points at things in it. */
const PICKER = `${inPage}\n${inPagePick}`;

const COLORS = [
  "foreground",
  "muted",
  "muted-foreground",
  "border",
  "primary",
  "primary-foreground",
  "secondary",
  "secondary-foreground",
  "ring",
  "accent",
  "info",
  "success",
  "warning",
  "destructive",
  ...[1, 2, 3, 4, 5, 6].map((at) => `chart-${at}`),
].map((name) => `--${name}`);
/** The least time between two answers. */
const APART_MS = 500;

const themeColors = () => {
  const style = getComputedStyle(document.documentElement);
  return Object.fromEntries(
    COLORS.map((name) => [name, style.getPropertyValue(name)]),
  );
};

const themeNow = () => {
  const root = document.documentElement;
  return {
    dark: root.classList.contains("dark"),
    mark: `${root.className} ${root.style.cssText}`,
  };
};

/** Whether the app is dark, followed through its theme changes; `mark` changes with any of them. */
function useTheme(): { dark: boolean; mark: string } {
  const [theme, setTheme] = useState(themeNow);
  useEffect(() => {
    const observer = new MutationObserver(() => setTheme(themeNow()));
    observer.observe(document.documentElement, {
      attributeFilter: ["class", "style"],
    });
    return () => observer.disconnect();
  }, []);
  return theme;
}

export function OwnWidgetView({
  id,
  projectId,
}: { id: string } & StudioWidgetProps) {
  const info = useWidgetState()?.own.find((item) => item.id === id);
  const theme = useTheme();
  if (info === undefined) return null;
  if (info.withheld !== undefined)
    return <p className="text-xs text-muted-foreground">{info.withheld}</p>;
  return (
    <div className="flex h-full min-h-0 flex-col gap-2">
      {info.problem === undefined ? null : (
        <p className="text-xs break-words text-destructive">{info.problem}</p>
      )}
      <AllowWidget info={info} />
      <Frame
        // Another page or another scheme is another document.
        key={`${info.version} ${theme.dark}`}
        info={info}
        dark={theme.dark}
        theme={theme.mark}
        projectId={projectId}
      />
    </div>
  );
}

/** Asks for the person's yes to the command that makes a widget's data, and with `undo` takes one back too. */
export function AllowWidget({
  info: { id, refresh },
  undo = false,
}: {
  info: OwnWidget;
  undo?: boolean;
}) {
  const [problem, setProblem] = useState<string>();
  const on = refresh?.state === "on";
  if (refresh === undefined || (on && !undo)) return null;
  return (
    <div className="flex flex-col gap-1.5 rounded-md bg-muted/60 p-2 text-xs">
      <span className="text-muted-foreground">
        {refresh.state === "changed" ? "Changed. Runs" : "Runs"} every{" "}
        {refresh.minutes} min
      </span>
      <code className="font-mono break-all">{refresh.command}</code>
      <Button
        size="xs"
        variant={on ? "ghost" : "default"}
        className="self-start"
        onClick={() =>
          void call("PUT", widgetPath(id, "/refresh"), {
            on: !on,
            hash: refresh.hash,
          }).then(setProblem)
        }
      >
        {on ? "Don't allow" : "Allow"}
      </Button>
      {problem === undefined ? null : (
        <span className="text-destructive">{problem}</span>
      )}
    </div>
  );
}

function Frame({
  info,
  dark,
  theme,
  projectId,
}: {
  info: OwnWidget;
  dark: boolean;
  theme: string;
  projectId: string | undefined;
}) {
  const frame = useRef<HTMLIFrameElement>(null);
  const data = useWidgetData(info.id);
  const [wanted, setWanted] = useState<readonly string[]>([]);
  const [ready, setReady] = useState(false);
  const [note, setNote] = useState<{ text: string; failed?: true }>();
  const loads = useRef(0);
  const [left, setLeft] = useState(false);
  const answered = useRef(0);
  const latest = useRef(data);
  latest.current = data;
  const tell = useCallback(
    // It has an origin of its own that no address names.
    (message: object) =>
      frame.current?.contentWindow?.postMessage(message, "*"),
    [],
  );
  const { id } = info;
  const { known, refused } = useWidgetReads(wanted, tell);
  useEffect(() => () => setIdle(id, projectId, false), [id, projectId]);
  useEffect(() => {
    const onMessage = async (event: MessageEvent) => {
      if (event.source !== frame.current?.contentWindow) return;
      const said = (event.data ?? {}) as {
        ready?: true;
        error?: unknown;
        answer?: unknown;
        read?: unknown;
        open?: unknown;
        idle?: unknown;
        part?: unknown;
      };
      if (said.ready) setReady(true);
      if (said.error !== undefined)
        setNote({ text: String(said.error).slice(0, 300), failed: true });
      if (typeof said.idle === "boolean") setIdle(id, projectId, said.idle);
      if (typeof said.read === "string")
        try {
          const path = readable(said.read);
          if (path !== said.read) throw new Error(`Write it as "${path}".`);
          setWanted((now) => (now.includes(path) ? now : [...now, path]));
        } catch (error) {
          setNote({ text: (error as Error).message, failed: true });
        }
      if (said.part === null) setPointing(false);
      if (!navigator.userActivation.isActive) return;
      if (said.part && pointingNow())
        pick(WIDGET_STUDIO, id, asPart(said.part));
      if (typeof said.open === "string") {
        const problem = go(said.open, [
          ...known(),
          JSON.stringify(latest.current ?? null),
        ]);
        if (problem !== undefined) setNote({ text: problem, failed: true });
      }
      if (!("answer" in said) || Date.now() - answered.current < APART_MS)
        return;
      answered.current = Date.now();
      const problem = await call("POST", widgetPath(id, "/answer"), {
        value: said.answer ?? null,
      });
      setNote(
        problem === undefined
          ? { text: "Sent" }
          : { text: problem, failed: true },
      );
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [id, projectId, known]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: a change of theme is the reason
  useEffect(() => {
    if (ready) tell({ colors: themeColors(), project: projectId });
  }, [ready, theme, projectId, tell]);
  const pointing = usePointing();
  const taught = useRef(false);
  useEffect(() => {
    if (!ready || (!pointing && !taught.current)) return;
    tell({ pick: pointing, ...(taught.current ? {} : { code: PICKER }) });
    taught.current = true;
  }, [ready, pointing, tell]);
  useEffect(() => {
    if (ready && data !== undefined) tell({ data });
  }, [ready, data, tell]);
  useEffect(() => {
    if (note === undefined || note.failed) return;
    const timer = setTimeout(() => setNote(undefined), 2_000);
    return () => clearTimeout(timer);
  }, [note]);
  if (refused !== undefined)
    return <p className="text-xs text-muted-foreground">{refused}</p>;
  if (left)
    return (
      <p className="text-xs text-muted-foreground">
        Closed: this widget tried to open another page.
      </p>
    );
  return (
    <>
      <iframe
        ref={frame}
        title={info.title}
        src={widgetPath(id, `/page?dark=${dark ? 1 : 0}`)}
        sandbox="allow-scripts"
        referrerPolicy="no-referrer"
        className="min-h-0 w-full flex-1"
        style={{ colorScheme: dark ? "dark" : "light" }}
        onLoad={() => {
          loads.current += 1;
          if (loads.current > 1) setLeft(true);
        }}
      />
      {note === undefined ? null : (
        <p
          role="status"
          className={
            note.failed
              ? "text-xs break-words text-destructive"
              : "text-xs text-muted-foreground"
          }
        >
          {note.text}
        </p>
      )}
    </>
  );
}
