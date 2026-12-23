// What agents changed in files, as Core saw it on the disk: commands' changes too, not only `write` and `edit`.
import type { ChangedFiles } from "@workstation/protocol";
import { createStore } from "@/lib/store.ts";
import { useFetched } from "@/lib/use-fetched.ts";
import type { ChangedCall, TurnSpan } from "./outputs.ts";

/** The turn whose changes are open in the dialog. */
export const askedChanges = createStore<
  ({ conversationId: number } & TurnSpan) | undefined
>(undefined);

/** The conversation whose branch is open in the dialog. */
export const askedBranch = createStore<number | undefined>(undefined);

/** The files each call changed; read again when `again` changes. */
export function useChangedFiles(
  conversationId: number | undefined,
  again: unknown,
): readonly ChangedCall[] {
  return (
    useFetched<ChangedFiles>(
      conversationId === undefined
        ? undefined
        : `/api/conversations/${conversationId}/changes`,
      0,
      again,
    ).value?.calls ?? []
  );
}
