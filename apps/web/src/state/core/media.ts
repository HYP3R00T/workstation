// The engines for sound, read once for the whole page: every answer has a button that depends on them.
import type { MediaInfo } from "@workstation/protocol";
import { useEffect } from "react";
import { read, request } from "@/lib/api.ts";
import { createStore } from "@/lib/store.ts";

export const media = createStore<MediaInfo | undefined>(undefined);
let asked = false;
let following: ReturnType<typeof setTimeout> | undefined;

/** Looks again until the speech model is there, once for the whole page. */
function follow(): void {
  if (following !== undefined || media.get()?.builtIn?.getting === undefined)
    return;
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

/** Gets the speech model, or takes it away; says why when it cannot. */
export async function setBuiltInSpeech(
  on: boolean,
): Promise<string | undefined> {
  const answer = await request<MediaInfo>("PUT", "/api/media/built-in", { on });
  if (!answer.ok) return answer.problem;
  media.set(answer.value);
  follow();
  return undefined;
}

/** How large the model is, and how much of it is there while it is being got. */
export function speechSize({
  bytes,
  getting,
}: NonNullable<MediaInfo["builtIn"]>): string {
  const all = Math.round(bytes / 1e6);
  return getting === undefined
    ? `${all} MB`
    : `${Math.floor(getting * all)} of ${all} MB`;
}
