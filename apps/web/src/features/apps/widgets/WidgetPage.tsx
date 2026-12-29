// The page of a widget that is a file, the owner's own or a studio's: it runs in a frame that can reach neither
// Workstation nor the network (apps/widgets/page.ts and http/apart.ts in Core). The frame is given its data, the theme's
// colours and what it asks to read (widget-reads.ts), and hands back what the person did in it. An answer or a link counts
// only while the person is really pressing something, so a page cannot send or open any by itself.
import { ProjectColor, WIDGET_STUDIO } from "@workstation/protocol";
import inPage from "@workstation/protocol/in-page?raw";
import inPagePick from "@workstation/protocol/in-page-pick?raw";
import { withAccent } from "@workstation/protocol/themes";
import { useCallback, useContext, useEffect, useRef, useState } from "react";
import {
  asPart,
  pick,
  pointingNow,
  setPointing,
  usePointing,
} from "@/features/apps/studios/selection.ts";
import { activeTheme } from "@/lib/theme.ts";
import { heightOf, keepHeight, MostHeightContext } from "./heights.ts";
import { iconMarkup } from "./icons.tsx";
import { setIdle } from "./idle.ts";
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
/** A widget's page asks for icons by such a name, or an emoji. */
const ICON_NAME = /^([a-z0-9-]{1,40}|emoji:.{1,16})$/u;
/** The least time between two answers. */
const APART_MS = 500;

const themeColors = () => {
  const style = getComputedStyle(document.documentElement);
  const theme = activeTheme();
  return Object.fromEntries([
    ...COLORS.map((name) => [name, style.getPropertyValue(name)]),
    ...ProjectColor.options.map((color) => [
      `--project-${color}`,
      color === "default"
        ? style.getPropertyValue("--muted-foreground")
        : withAccent(theme, color).palette.accent,
    ]),
  ]);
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

type Props = {
  id: string;
  title: string;
  /** Where Core serves it. */
  page: string;
  /** Another page has another. */
  version: string | number;
  data?: unknown;
  projectId: string | undefined;
  /** Where Core answers what it asks to read, or why it may not; kept the same between two drawings. */
  address: (path: string) => string;
  /** The studio it is from, whose changes it follows. */
  studio?: string;
  /** Takes what the person did in it, and says what went wrong. */
  onAnswer: (value: unknown) => Promise<string | undefined>;
};

export function WidgetPage(props: Props) {
  const theme = useTheme();
  // Another page or another scheme is another document.
  return (
    <Frame
      key={`${props.version} ${theme.dark}`}
      {...props}
      dark={theme.dark}
      theme={theme.mark}
    />
  );
}

function Frame({
  id,
  title,
  page,
  data,
  dark,
  theme,
  projectId,
  address,
  studio,
  onAnswer,
}: Props & { dark: boolean; theme: string }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const [wanted, setWanted] = useState<readonly string[]>([]);
  const [ready, setReady] = useState(false);
  const [note, setNote] = useState<{ text: string; failed?: true }>();
  const most = useContext(MostHeightContext);
  const [height, setHeight] = useState(() => heightOf(id, projectId));
  const loads = useRef(0);
  const [left, setLeft] = useState(false);
  const answered = useRef(0);
  const latest = useRef(data);
  latest.current = data;
  const answer = useRef(onAnswer);
  answer.current = onAnswer;
  const tell = useCallback(
    // It has an origin of its own that no address names.
    (message: object) =>
      frame.current?.contentWindow?.postMessage(message, "*"),
    [],
  );
  const { known, refused, failed } = useWidgetReads(
    wanted,
    address,
    tell,
    studio,
  );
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
        icon?: unknown;
        height?: unknown;
        part?: unknown;
      };
      if (said.ready) setReady(true);
      if (said.error !== undefined)
        setNote({ text: String(said.error).slice(0, 300), failed: true });
      if (typeof said.idle === "boolean") setIdle(id, projectId, said.idle);
      if (typeof said.height === "number" && said.height > 0) {
        setHeight(said.height);
        keepHeight(id, projectId, said.height);
      }
      if (typeof said.icon === "string" && ICON_NAME.test(said.icon)) {
        const name = said.icon;
        void iconMarkup(name).then((markup) =>
          tell({ icon: { name, markup } }),
        );
      }
      if (typeof said.read === "string")
        try {
          const path = said.read;
          address(path);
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
      const problem = await answer.current(said.answer ?? null);
      // A studio's widget shows by itself what came of it.
      if (problem !== undefined) setNote({ text: problem, failed: true });
      else setNote(studio === undefined ? { text: "Sent" } : undefined);
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [id, projectId, known, address, studio, tell]);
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
      {/* The frame always has the most its card may take, and what it leaves empty is cut off here: were it only as high
          as its content, a page that says how high it is by its frame would never shrink. */}
      <div
        className={
          most === undefined ? "min-h-0 flex-1" : "shrink-0 overflow-clip"
        }
        style={most === undefined ? {} : { height: Math.min(height, most) }}
      >
        <iframe
          ref={frame}
          title={title}
          src={`${page}?dark=${dark ? 1 : 0}`}
          sandbox="allow-scripts"
          referrerPolicy="no-referrer"
          className="block w-full"
          style={{
            height: most ?? "100%",
            colorScheme: dark ? "dark" : "light",
          }}
          onLoad={() => {
            loads.current += 1;
            if (loads.current > 1) setLeft(true);
          }}
        />
      </div>
      {failed === undefined ? null : (
        <p role="status" className="text-xs break-words text-destructive">
          {failed}
        </p>
      )}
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
