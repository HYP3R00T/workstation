// What to tell when the speech model's download has ended.
import type { BuiltInSpeech } from "@workstation/protocol";

export type SpeechNews = {
  title: string;
  text: string;
  icon: "success" | "error";
  /** What is left to do about it. */
  left?: "switch-on" | "settings";
};

/** For a download that was under way when last looked; undefined while it still is. */
export function speechNews(
  { on: there, getting, problem }: BuiltInSpeech,
  /** Dictation is switched on. */
  on: boolean,
): SpeechNews | undefined {
  if (getting !== undefined) return undefined;
  if (!there)
    return {
      title: "The speech model was not downloaded",
      text: problem ?? "The download was broken off. You can start it again.",
      icon: "error",
      left: "settings",
    };
  return on
    ? {
        title: "You can dictate now",
        text: "The speech model is downloaded. Click the microphone in a message box and speak.",
        icon: "success",
      }
    : {
        title: "The speech model is downloaded",
        text: "Switch dictation on to speak instead of typing.",
        icon: "success",
        left: "switch-on",
      };
}
