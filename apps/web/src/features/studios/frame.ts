// The app's end of a studio's frame: it starts the page in it (src/frame), hands it the studio's bundle, and answers what
// it asks. A frame asks as the studio, never as the person: it reaches the studio's own routes and a few readings of
// Workstation, whatever path it names.
import type { StudioInfo, StudioWeb } from "@workstation/protocol";
import { request } from "@/lib/api.ts";
import { doAction, runAction } from "./actions.tsx";
import { readable, studioPath } from "./frame-paths.ts";
import type {
  Ask,
  FromFrame,
  Look,
  StudioPart,
  ToFrame,
} from "./frame-words.ts";

export const FRAME = {
  src: "/studio-frame.html",
  sandbox: "allow-scripts allow-forms allow-downloads",
  allow: "fullscreen; autoplay; clipboard-write",
} as const;

async function asked<T>(
  method: string,
  path: string,
  body?: unknown,
): Promise<T> {
  const answer = await request<T>(method, path, body);
  if (!answer.ok) throw new Error(answer.problem);
  return answer.value;
}

/** The most of a file a studio's screen is given at once. */
const MOST_BYTES = 256 * 1024 * 1024;

/** The bytes of a file its screens may show; `media` is the start of such an address. */
async function fileOf(media: string, path: string): Promise<Blob> {
  const stop = new AbortController();
  const answer = await fetch(`${media}${encodeURIComponent(path)}`, {
    signal: stop.signal,
  });
  if (!answer.ok) {
    stop.abort();
    throw new Error(
      answer.status === 404
        ? `There is no file ${path}.`
        : `${path} cannot be read (${answer.status}).`,
    );
  }
  if (Number(answer.headers.get("content-length") ?? 0) > MOST_BYTES) {
    stop.abort();
    throw new Error(`${path} is larger than 256 MB.`);
  }
  return answer.blob();
}

async function answer(
  studio: string,
  media: string,
  ask: Ask,
): Promise<unknown> {
  switch (ask.what) {
    case "api":
      return asked(ask.method, studioPath(studio, ask.path), ask.body);
    case "fetch": {
      const said = await request(
        ask.method,
        studioPath(studio, ask.path),
        ask.body,
      );
      if (!said.ok && said.status === 0) throw new Error(said.problem);
      return said.ok
        ? { status: said.value === undefined ? 204 : 200, body: said.value }
        : { status: said.status, body: said.body ?? { error: said.problem } };
    }
    case "workstation":
      return asked("GET", readable(ask.path));
    case "run":
      return (await runAction(studio, ask.name, ask.args)).text;
    case "stopJob":
      return asked(
        "POST",
        `/api/studios/${studio}/jobs/${Number(ask.job)}/stop`,
      );
    case "file":
      return fileOf(media, String(ask.path));
    case "press":
      return doAction(studio, ask.name, ask.args);
  }
}

/** Starts the page in `frame` and hears what it says. Returns how to tell it more, and what ends it. */
export function connect(
  frame: HTMLIFrameElement,
  start: () => {
    studio: StudioInfo;
    web: StudioWeb;
    look: Look;
    part?: StudioPart;
  },
  hear: (said: Exclude<FromFrame, Ask>) => void,
): {
  tell: (message: ToFrame) => void;
  /** Why nothing is drawn yet. */
  waits: () => string;
  end: () => void;
} {
  let port: MessagePort | undefined;
  let waits = "Its page did not open.";
  let loads = 0;
  const end = () => {
    window.removeEventListener("message", onMessage);
    frame.removeEventListener("load", onLoad);
    port?.close();
    port = undefined;
  };
  const onMessage = ({ source, data }: MessageEvent) => {
    if (source !== frame.contentWindow || data !== "studio-frame") return;
    // Once: a page it goes to later gets nothing.
    window.removeEventListener("message", onMessage);
    const { studio, web, look, part } = start();
    const channel = new MessageChannel();
    port = channel.port1;
    waits = "Its page opened, but its screens did not start.";
    port.onmessage = ({ data: said }: MessageEvent<FromFrame>) => {
      if (said.say === "added") waits = "It started, but drew nothing.";
      if (said.say !== "ask") return hear(said);
      const { id } = said;
      void answer(studio.id, web.media, said).then(
        (value) => port?.postMessage({ say: "answer", id, value }),
        (error: unknown) =>
          port?.postMessage({
            say: "answer",
            id,
            problem: error instanceof Error ? error.message : String(error),
          }),
      );
    };
    // It has an origin of its own that no address names.
    frame.contentWindow?.postMessage("start", "*", [channel.port2]);
    port.postMessage({
      say: "start",
      studio,
      ...web,
      look,
      ...(part === undefined ? {} : { part }),
    } satisfies ToFrame);
  };
  const onLoad = () => {
    loads += 1;
    if (loads < 2) return;
    end();
    hear({ say: "failed", problem: "It tried to open another page." });
  };
  window.addEventListener("message", onMessage);
  frame.addEventListener("load", onLoad);
  return {
    tell: (message) => port?.postMessage(message),
    waits: () => waits,
    end,
  };
}

/** How the app looks now. */
export function lookNow(uiFont: string, codeFont: string): Look {
  const root = document.documentElement;
  return {
    classes: root.className,
    style: root.style.cssText,
    motion: root.dataset.motion ?? "",
    uiFont,
    codeFont,
  };
}
