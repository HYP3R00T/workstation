// What an agent in another conversation does at this moment, in the words that its own conversation has for it.
import type { Page, Workspace } from "@workstation/protocol";
import { useFetched } from "@/lib/use-fetched.ts";
import { helperParts, nowDoing } from "./activity.ts";
import { turns } from "./work-groups.ts";

/** Enough for the step under way and what was said before it. */
const NEWEST = 12;

/** Reads it again with each step: a step is a task of its own, which the workspace tells of. Nothing for no `id`. */
export function useDoing(
  workspace: Workspace | undefined,
  id: number | undefined,
  kind: "conversations" | "agents" = "conversations",
): string | undefined {
  const step = (workspace?.tasks ?? [])
    .filter((task) => task.conversationId === id)
    .map((task) => `${task.id}${task.phase ?? ""}`)
    .join();
  const { value } = useFetched<Page>(
    id === undefined
      ? undefined
      : `/api/${kind}/${id}/messages?limit=${NEWEST}`,
    0,
    step,
  );
  if (value === undefined) return undefined;
  const last = turns(value.items).at(-1);
  return nowDoing(
    last?.kind === "agent" ? helperParts(last.items, true).parts : [],
    undefined,
  );
}
