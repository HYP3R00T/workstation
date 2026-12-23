// The page an agent has open: its pictures and state over a live line, and what the person does with it.
import type {
  PageAct,
  PageEvent,
  PagePart,
  PagePoint,
  PageState,
} from "@workstation/protocol";
import { useEffect, useState } from "react";
import { call, request } from "@/lib/api.ts";
import { openLine } from "@/lib/live.ts";

const AGAIN_MS = 2_000;

/** The page as it is now: its state, and the newest picture as an address for an image. */
export function useLivePage(conversationId: number) {
  const [state, setState] = useState<PageState>();
  const [frame, setFrame] = useState<string>();
  useEffect(() => {
    let again: ReturnType<typeof setTimeout> | undefined;
    let leave = () => {};
    const follow = () => {
      leave = openLine<PageEvent>(
        `/api/conversations/${conversationId}/page/live`,
        {
          event: (event) => {
            if (event.type === "frame")
              setFrame(`data:image/jpeg;base64,${event.data}`);
            if (event.type !== "state") return;
            setState(event.state);
            if (!event.state.open) setFrame(undefined);
          },
          lost: () => {
            again = setTimeout(follow, AGAIN_MS);
          },
        },
      );
    };
    follow();
    return () => {
      clearTimeout(again);
      leave();
    };
  }, [conversationId]);
  return { state, frame };
}

/** Does it, and gives the problem when it could not. */
export const act = (
  conversationId: number,
  what: PageAct,
): Promise<string | undefined> =>
  call("POST", `/api/conversations/${conversationId}/page`, what);

export async function pointAt(
  conversationId: number,
  at: PagePoint,
): Promise<PagePart | undefined> {
  const answer = await request<{ part?: PagePart }>(
    "POST",
    `/api/conversations/${conversationId}/page/at`,
    at,
  );
  return answer.ok ? answer.value.part : undefined;
}
