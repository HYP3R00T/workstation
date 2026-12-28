// The engines for sound, read once for the whole page: every answer has a button that depends on them.
import type { MediaInfo } from "@workstation/protocol";
import { useEffect } from "react";
import { read } from "@/lib/api.ts";
import { createStore } from "@/lib/store.ts";

export const media = createStore<MediaInfo | undefined>(undefined);
let asked = false;

export function useMedia(): MediaInfo | undefined {
  useEffect(() => {
    if (asked) return;
    asked = true;
    void read<MediaInfo>("/api/media").then((info) => {
      if (info === undefined) asked = false;
      else media.set(info);
    });
  }, []);
  return media.use();
}
