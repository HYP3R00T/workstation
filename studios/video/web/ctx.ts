// What the app gives the studio's screens, and small things they share.
import type { StudioWebContext } from "@workstation/studio-api";

/** Set once in `activate`; the screens read it when they draw. */
export let ctx: StudioWebContext;
export const setContext = (context: StudioWebContext): void => {
  ctx = context;
};

/** 75.3 seconds as 1:15.3. */
export function clock(seconds: number): string {
  const m = Math.floor(seconds / 60);
  return `${m}:${(seconds - m * 60).toFixed(1).padStart(4, "0")}`;
}

export function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
