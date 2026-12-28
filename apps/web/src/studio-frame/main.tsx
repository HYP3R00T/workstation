// The page inside a studio's frame. Studios are code that agents write, so it never runs in the app's own page, which
// can do all the person can: the frame has an origin of its own (`sandbox` without `allow-same-origin`), no sign-in and
// no network, and only asks the app for what features/apps/studios/frame-words.ts names. The app hands it the studio's
// bundle, which takes React, the shared UI and the icons from here.
import type { PagePart, StudioInfo } from "@workstation/protocol";
import type { Component, StudioWebContext } from "@workstation/studio-api";
import { ErrorBoundary, errorReports } from "@workstation/ui/error-boundary";
import * as react from "react";
import {
  createElement,
  Fragment,
  type FunctionComponent,
  type ReactNode,
  useEffect,
  useSyncExternalStore,
} from "react";
import * as jsx from "react/jsx-runtime";
import * as dom from "react-dom";
import * as client from "react-dom/client";
import "./storage.ts";
import "@workstation/protocol/in-page";
import "@workstation/protocol/in-page-pick";
import "@/styles/index.css";
import type {
  FromFrame,
  Look,
  StudioPart,
  ToFrame,
} from "@/features/apps/studios/frame-words.ts";
import { useAppliedFonts } from "@/lib/fonts.ts";
import { onBackOrForward } from "@/lib/side-buttons.ts";
import { type App, contextOf } from "./context.ts";
import { ownHistory } from "./history.ts";
import { pageTools } from "./page.ts";

declare const workstationPick: (
  picked: ((part: PagePart | undefined) => void) | undefined,
) => void;

type Drawn = {
  studio: StudioInfo;
  look: Look;
  part: StudioPart | undefined;
};

/** What the studio registered, by kind and name. */
const parts = new Map<string, Component<never>>();
let drawn: Drawn | undefined;
const listeners = new Set<() => void>();

function draw(next: Partial<Drawn>): void {
  drawn = { ...(drawn as Drawn), ...next };
  for (const listener of listeners) listener();
}

function wear({ classes, style, motion }: Look): void {
  const root = document.documentElement;
  root.className = classes;
  root.style.cssText = style;
  root.dataset.motion = motion;
}

/** From here on nothing in the frame reaches a network, also in development, where Vite serves the page. */
function closeNetwork(): void {
  const policy = document.createElement("meta");
  policy.httpEquiv = "Content-Security-Policy";
  policy.content =
    "connect-src blob: data:; form-action 'none'; frame-src 'none'";
  document.head.append(policy);
}

/** What is drawn round a part: the tooltips' own, for a studio that uses the app's components. */
let Around: FunctionComponent<{ children: ReactNode }> = Fragment;

/** Hands the bundle what it takes from here, and loads nothing it does not name: the components and icons are large. */
async function shared(app: App, code: string): Promise<void> {
  const named = (name: string) =>
    code.includes(`__workstationShared["${name}"]`);
  const [ui, icons] = await Promise.all([
    named("@workstation/ui") ? import("@workstation/ui") : undefined,
    named("lucide-react") ? import("every-icon") : undefined,
  ]);
  if (ui !== undefined) Around = ui.TooltipProvider;
  Object.assign(window, {
    __workstationShared: {
      react,
      "react/jsx-runtime": jsx,
      "react-dom": dom,
      "react-dom/client": client,
      "@workstation/ui": ui,
      "lucide-react": icons,
      "@workstation/page": pageTools(app),
    },
  });
}

/** Runs the studio's bundle and gives what it exports. */
async function run(id: string, code: string): Promise<unknown> {
  const url = URL.createObjectURL(
    new Blob([`${code}\n//# sourceURL=studio-${id}.js`], {
      type: "text/javascript",
    }),
  );
  await new Promise<void>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = url;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error("Its screens could not be read."));
    document.head.append(script);
  });
  URL.revokeObjectURL(url);
  const name = `__workstationStudio_${id.replace(/-/g, "_")}`;
  return (
    (window as unknown as Record<string, unknown>)[name] as
      | { default?: unknown }
      | undefined
  )?.default;
}

async function start(
  app: App,
  { studio, code, css, media, look, part }: ToFrame & { say: "start" },
): Promise<void> {
  wear(look);
  await shared(app, code);
  closeNetwork();
  const style = document.createElement("style");
  style.textContent = css;
  document.head.append(style);
  const activate = await run(studio.id, code);
  if (typeof activate !== "function")
    throw new Error("Its screens have no default export activate(ctx).");
  const added = { screens: [], cards: [], widgets: [] } as {
    screens: { id: string; title: string }[];
    cards: string[];
    widgets: string[];
  };
  const add = (kind: StudioPart["kind"], id: string, component: unknown) =>
    parts.set(`${kind} ${id}`, component as Component<never>);
  const context: StudioWebContext = contextOf(app, studio, media, {
    screens: {
      add: ({ id, title, component }) => {
        add("screen", id, component);
        added.screens.push({ id, title });
      },
    },
    cards: {
      tool: (id, component) => {
        add("card", id, component);
        added.cards.push(id);
      },
    },
    widgets: {
      add: (id, component) => {
        add("widget", id, component);
        added.widgets.push(id);
      },
    },
  });
  await activate(context);
  app.say({ say: "added", ...added });
  if (part === undefined) return;
  draw({ studio, look, part });
  client
    .createRoot(document.getElementById("root") as HTMLElement)
    .render(<Part app={app} />);
}

/**
 * How long the first answers may hold back the first sight of it, so that it shows whole instead of empty and then
 * full. One that takes longer shows what it draws while it waits.
 */
const FIRST_MS = 250;

/** The room each has: a card is as high as what it draws, the others as high as their place. */
const ROOM = {
  screen: "h-dvh overflow-auto",
  widget: "h-dvh overflow-x-hidden overflow-y-auto px-2",
  card: "px-2",
} as const;

function Part({ app }: { app: App }) {
  const { studio, look, part } = useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => drawn as Drawn,
  );
  useAppliedFonts(look.uiFont, look.codeFont);
  useEffect(() => {
    let live = true;
    void app.settled(FIRST_MS).then(() => live && app.say({ say: "drawn" }));
    return () => {
      live = false;
    };
  }, [app]);
  if (part === undefined) return null;
  const name = `${part.kind} ${part.id}`;
  const component = parts.get(name);
  if (component === undefined)
    return (
      <p className="text-sm text-muted-foreground">
        {`${studio.name} has no ${part.kind} "${part.id}".`}
      </p>
    );
  const props =
    part.kind === "card"
      ? {
          ...part.props,
          open: (screen: string, params?: Record<string, string>) =>
            app.say({ say: "open", screen, ...(params && { params }) }),
        }
      : part.props;
  return (
    <Around>
      <div className={ROOM[part.kind]}>
        <ErrorBoundary key={name} where={`studio ${studio.name}`}>
          {createElement(
            component as unknown as FunctionComponent<object>,
            props,
          )}
        </ErrorBoundary>
      </div>
    </Around>
  );
}

/** The app's own shortcuts keep working while the frame has the keyboard, instead of the browser's for those keys. */
const TAKEN = /^[kijb\\`/,pehsfmt]$/i;

function follow(app: App): void {
  document.addEventListener(
    "pointerdown",
    ({ button }) => button === 0 && app.say({ say: "used" }),
    true,
  );
  onBackOrForward((by) => app.say({ say: "side", by }));
  document.addEventListener("keydown", (event) => {
    if (event.defaultPrevented || !(event.ctrlKey || event.metaKey)) return;
    const typing = (event.target as Element | null)?.closest?.(
      "input, textarea, [contenteditable]",
    );
    if (event.key.toLowerCase() === "z" ? typing : !TAKEN.test(event.key))
      return;
    // Plain Ctrl with these is the browser's: print, find, save, new tab.
    if (/^[pehsfmt]$/i.test(event.key) && !event.shiftKey && !event.altKey)
      return;
    event.preventDefault();
    const { key, code, ctrlKey, metaKey, shiftKey, altKey } = event;
    app.say({ say: "key", key, code, ctrlKey, metaKey, shiftKey, altKey });
  });
  document.addEventListener("click", (event) => {
    const link = (event.target as Element | null)?.closest?.("a[href]");
    if (!(link instanceof HTMLAnchorElement) || event.defaultPrevented) return;
    if (!/^https?:$/.test(link.protocol) || link.download !== "") return;
    event.preventDefault();
    app.say({ say: "link", url: link.href });
  });
  const root = document.getElementById("root") as HTMLElement;
  new ResizeObserver(() =>
    app.say({ say: "height", height: Math.ceil(root.scrollHeight) }),
  ).observe(root);
}

let seen = true;
for (const [name, value] of [
  ["visibilityState", () => (seen ? "visible" : "hidden")],
  ["hidden", () => !seen],
] as const) {
  // The app may be hidden as a whole, too.
  const own = Object.getOwnPropertyDescriptor(Document.prototype, name)?.get;
  Object.defineProperty(document, name, {
    get: () => (seen ? own?.call(document) : value()),
  });
}

/** The person left it, or is back: a page hears that as it does in any browser, and out of sight nothing plays. */
function see(on: boolean): void {
  if (seen === on) return;
  seen = on;
  if (!on)
    for (const media of document.querySelectorAll<HTMLMediaElement>(
      "audio, video",
    ))
      media.pause();
  document.dispatchEvent(new Event("visibilitychange", { bubbles: true }));
}

window.addEventListener("message", (event) => {
  if (event.source === window.parent && event.data === "warm")
    return void Promise.all([import("@workstation/ui"), import("every-icon")]);
  // The first message brings the port; nobody but the page around the frame may send it.
  const [port] = event.ports;
  if (event.source !== window.parent || port === undefined) return;
  const answers = new Map<
    number,
    { resolve: (value: never) => void; reject: (error: Error) => void }
  >();
  const events = new Set<(type: string, data: unknown) => void>();
  let asked = 0;
  /** What it still waits for: answers, and a page that is being put up. */
  let waits = 0;
  const say = (message: FromFrame) => port.postMessage(message);
  const app: App = {
    say,
    ask: (what, args) =>
      app.during(
        new Promise((resolve, reject) => {
          const id = ++asked;
          answers.set(id, { resolve, reject });
          say({ say: "ask", id, what, ...args } as FromFrame);
        }),
      ),
    during: async (work) => {
      waits += 1;
      try {
        return await work;
      } finally {
        waits -= 1;
      }
    },
    settled: async (most) => {
      const until = Date.now() + most;
      // Quiet twice in a row: an answer is drawn, or leads to the next question, a moment after it came.
      for (let quiet = 0; quiet < 2 && Date.now() < until; ) {
        await new Promise((done) => setTimeout(done, 4));
        quiet = waits === 0 ? quiet + 1 : 0;
      }
    },
    events,
    studio: () => drawn?.studio,
    onStudio: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  errorReports.send = ({ where, message, stack }) =>
    say({ say: "error", where, message, stack });
  const goTo = ownHistory(say);
  port.onmessage = ({ data }: MessageEvent<ToFrame>) => {
    switch (data.say) {
      case "start":
        follow(app);
        start(app, data).catch((error: unknown) =>
          say({
            say: "failed",
            problem: error instanceof Error ? error.message : String(error),
          }),
        );
        return;
      case "part":
        return draw({ part: data.part });
      case "go":
        return goTo(data.to);
      case "point":
        return workstationPick(
          data.on ? (part) => say({ say: "picked", part }) : undefined,
        );
      case "shown":
        return see(data.on);
      case "look":
        wear(data.look);
        return draw({ look: data.look });
      case "studio":
        return draw({ studio: data.studio });
      case "event":
        for (const listener of events)
          try {
            listener(data.type, data.data);
          } catch (error) {
            console.error(error);
          }
        return;
      case "answer": {
        const waiting = answers.get(data.id);
        answers.delete(data.id);
        if (data.problem === undefined) waiting?.resolve(data.value as never);
        else waiting?.reject(new Error(data.problem));
      }
    }
  };
});
window.parent.postMessage("studio-frame", "*");
