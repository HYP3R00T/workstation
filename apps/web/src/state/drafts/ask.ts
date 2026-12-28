// A button that says something for the person, such as Review it on Home: it opens the conversation it is for with the
// message in its box, or sends it at once, as Preferences say.
import type { Workspace } from "@workstation/protocol";
import { call } from "@/lib/api.ts";
import { usePreferences } from "@/state/settings/preferences.tsx";
import {
  openConversation,
  openSpace,
  startDraft,
} from "@/state/window/tabs.ts";
import { leadIn } from "@/state/workspace/spaces.ts";
import { focusChatInput } from "./chat-input.ts";
import {
  conversationPlace,
  NEW_CONVERSATION,
  offerMessage,
} from "./message-drafts.ts";

export type Ask = {
  /** A project, or ATHENA. */
  space: string;
  /** A conversation of its own; the Lead when left out. */
  conversation?: number | undefined;
  text: string;
  /** The person writes the end of it, so it is never sent by itself. */
  unfinished?: boolean;
};

export function useAsk(
  workspace: Workspace | undefined,
): (ask: Ask) => Promise<void> {
  const atOnce = usePreferences().value("application.askButtons") === "send";
  return async ({ space, conversation, text, unfinished }) => {
    if (workspace === undefined) return;
    const to = conversation ?? (leadIn(workspace, space) || undefined);
    if (to === undefined) {
      startDraft(
        workspace.sections.find((item) => item.projectId === space)?.id,
      );
      offerMessage(NEW_CONVERSATION, text);
    } else {
      if (conversation === undefined) openSpace(space);
      else openConversation(to);
      if (atOnce && unfinished !== true) {
        const problem = await call(
          "POST",
          `/api/conversations/${to}/messages`,
          { clientId: crypto.randomUUID(), text },
        );
        if (problem === undefined) return;
      }
      offerMessage(conversationPlace(to), text);
    }
    // Once the page it opened is drawn.
    setTimeout(focusChatInput, 60);
  };
}
