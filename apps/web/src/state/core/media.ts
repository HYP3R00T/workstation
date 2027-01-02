// The engines for sound, read once for the whole page: every answer has a button that depends on them.
import type { BuiltInSpeech, MediaInfo } from "@workstation/protocol";
import { useEffect } from "react";
import { read, request } from "@/lib/api.ts";
import { createStore } from "@/lib/store.ts";
import { type Look, looked, timeLeft } from "./time-left.ts";

export const media = createStore<MediaInfo | undefined>(undefined);
/** How the speech model's download went lately. */
const looks = createStore<readonly Look[]>([]);
/** Kept in this browser while the speech model is downloading, so that its end is told once (app/news/SpeechNews.tsx). */
export const DOWNLOADING = "workstation.speech-downloading";
let asked = false;
let following: ReturnType<typeof setTimeout> | undefined;

/** Something of the built-in speech to text is about to change by itself. */
const moving = (speech: BuiltInSpeech | undefined): boolean =>
  speech !== undefined &&
  (speech.getting !== undefined ||
    speech.card === undefined ||
    speech.card?.state === "trying");

/** Looks again until the speech model is there and its graphics card is known, once for the whole page. */
function follow(): void {
  const share = media.get()?.builtIn?.getting;
  looks.set(
    share === undefined ? [] : looked(looks.get(), { at: Date.now(), share }),
  );
  if (following !== undefined || !moving(media.get()?.builtIn)) return;
  following = setTimeout(async () => {
    const info = await read<MediaInfo>("/api/media");
    following = undefined;
    if (info !== undefined) media.set(info);
    follow();
  }, 700);
}

export function useMedia(): MediaInfo | undefined {
  useEffect(() => {
    if (asked) return;
    asked = true;
    void read<MediaInfo>("/api/media").then((info) => {
      if (info === undefined) asked = false;
      else media.set(info);
      follow();
    });
  }, []);
  return media.use();
}

/** Looks once more, after something was dictated: the graphics card may have been tried, or have failed. */
export function lookAgain(): void {
  void read<MediaInfo>("/api/media").then((info) => {
    if (info !== undefined) media.set(info);
    follow();
  });
}

/** Lets the speech model hear a short sound, and then says what it ran on; says why when it cannot. */
export async function testSpeech(): Promise<string | undefined> {
  const answer = await request<MediaInfo>("POST", "/api/media/built-in/test");
  if (!answer.ok) return answer.problem;
  media.set(answer.value);
  follow();
  return undefined;
}

/** Gets the speech model, or takes it away; says why when it cannot. */
export async function setBuiltInSpeech(
  on: boolean,
): Promise<string | undefined> {
  if (!on) localStorage.removeItem(DOWNLOADING);
  const answer = await request<MediaInfo>("PUT", "/api/media/built-in", { on });
  if (!answer.ok) return answer.problem;
  media.set(answer.value);
  follow();
  return undefined;
}

/** Such as "477 MB". */
export const sizeOf = (bytes: number): string =>
  `${Math.round(bytes / 1e6)} MB`;

/** Such as "372 of 477 MB, about 2 min left", while the speech model is downloading. */
export function useDownloaded(): string {
  const { bytes = 0, getting = 0 } = media.use()?.builtIn ?? {};
  const left = timeLeft(looks.use());
  const there = `${Math.floor((getting * bytes) / 1e6)} of ${sizeOf(bytes)}`;
  return left === undefined ? there : `${there}, ${left}`;
}
