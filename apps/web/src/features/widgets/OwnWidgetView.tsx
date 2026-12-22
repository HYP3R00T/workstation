// One of the owner's own widgets: a page an agent wrote, in a frame that can reach neither Workstation nor the network
// (widgets/page.ts and http/apart.ts in Core). The frame is given its data and the theme's colours, and hands back what
// the person did in it. An answer counts only while the person is really pressing something, so a page cannot send any by
// itself.
import type { OwnWidget } from "@workstation/protocol";
import type { StudioWidgetProps } from "@workstation/studio-api";
import { Button } from "@workstation/ui";
import { useCallback, useEffect, useRef, useState } from "react";
import { call } from "@/lib/api.ts";
import { useWidgetData, useWidgetState, widgetPath } from "./surfaces.ts";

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
  return (
    <div className="flex h-full min-h-0 flex-col gap-2">
      {info.problem === undefined ? null : (
        <p className="text-xs break-words text-destructive">{info.problem}</p>
      )}
      <Allow info={info} />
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

/** Asks for the person's yes to the command that makes a widget's data. */
function Allow({ info: { id, refresh } }: { info: OwnWidget }) {
  const [problem, setProblem] = useState<string>();
  if (refresh === undefined || refresh.state === "on") return null;
  return (
    <div className="flex flex-col gap-1.5 rounded-md bg-muted/60 p-2 text-xs">
      <span className="text-muted-foreground">
        {refresh.state === "changed" ? "Changed. Runs" : "Runs"} every{" "}
        {refresh.minutes} min
      </span>
      <code className="font-mono break-all">{refresh.command}</code>
      <Button
        size="xs"
        className="self-start"
        onClick={() =>
          void call("PUT", widgetPath(id, "/refresh"), {
            on: true,
            hash: refresh.hash,
          }).then(setProblem)
        }
      >
        Allow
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
  const [ready, setReady] = useState(false);
  const [note, setNote] = useState<{ text: string; failed?: true }>();
  const loads = useRef(0);
  const [left, setLeft] = useState(false);
  const answered = useRef(0);
  const tell = useCallback(
    // It has an origin of its own that no address names.
    (message: object) =>
      frame.current?.contentWindow?.postMessage(message, "*"),
    [],
  );
  const { id } = info;
  useEffect(() => {
    const onMessage = async (event: MessageEvent) => {
      if (event.source !== frame.current?.contentWindow) return;
      const said = (event.data ?? {}) as {
        ready?: true;
        error?: unknown;
        answer?: unknown;
      };
      if (said.ready) setReady(true);
      if (said.error !== undefined)
        setNote({ text: String(said.error).slice(0, 300), failed: true });
      if (
        !("answer" in said) ||
        !navigator.userActivation.isActive ||
        Date.now() - answered.current < APART_MS
      )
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
  }, [id]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: a change of theme is the reason
  useEffect(() => {
    if (ready) tell({ colors: themeColors(), project: projectId });
  }, [ready, theme, projectId, tell]);
  useEffect(() => {
    if (ready && data !== undefined) tell({ data });
  }, [ready, data, tell]);
  useEffect(() => {
    if (note === undefined || note.failed) return;
    const timer = setTimeout(() => setNote(undefined), 2_000);
    return () => clearTimeout(timer);
  }, [note]);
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
