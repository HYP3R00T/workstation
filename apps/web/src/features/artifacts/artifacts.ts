// The artifacts as Core sends them, which one each conversation shows, and what an agent has just put in front of the
// person. Core keeps the pages themselves (artifacts/artifacts.ts there).
import type { Artifact, ServerEvent } from "@workstation/protocol";
import { useMemo } from "react";
import { call } from "@/lib/api.ts";
import { createStore } from "@/lib/store.ts";

const list = createStore<readonly Artifact[] | undefined>(undefined);
export const showArtifacts = list.set;
/** Undefined until Core has sent them; the one changed last comes first. */
export const useArtifacts = list.use;

const NONE: readonly Artifact[] = [];

export function useArtifactsOf(
  conversationId: number | undefined,
): readonly Artifact[] {
  const all = list.use();
  return useMemo(
    () => all?.filter((item) => item.conversationId === conversationId) ?? NONE,
    [all, conversationId],
  );
}

/** One of an artifact's versions; the newest, whichever that comes to be, when `n` is undefined. */
export type Picked = { id: string; n?: number | undefined };

const picked = createStore<Readonly<Record<number, Picked | undefined>>>({});

/** Which one a conversation's panel shows; with undefined, its only one or the list of them. */
export const pickArtifact = (
  conversationId: number,
  next: Picked | undefined,
): void => picked.set({ ...picked.get(), [conversationId]: next });

export const usePicked = (conversationId: number): Picked | undefined =>
  picked.use()[conversationId];

/** One to bring up in its conversation, as soon as that is on the screen. */
type Shown = Pick<
  Extract<ServerEvent, { type: "artifact-shown" }>,
  "id" | "conversationId" | "open"
>;
export const shownNow = createStore<Shown | undefined>(undefined);
export const artifactShown = ({ id, conversationId, open }: Shown): void =>
  shownNow.set({ id, conversationId, open });

/** The one over the whole window: where there is no room beside a chat, or no chat. */
export const whole = createStore<Picked | undefined>(undefined);

const path = (id: string) => `/api/artifacts/${encodeURIComponent(id)}`;
export const pageOf = (id: string, n: number) => `${path(id)}/pages/${n}`;
export const pdfOf = (id: string, n: number) => `${path(id)}/pdf/${n}`;
export const pictureOf = (id: string, n: number) => `${path(id)}/pictures/${n}`;

export const newestOf = ({ versions }: Artifact): number =>
  versions.at(-1)?.n ?? 1;

export const keepArtifact = (id: string, kept: boolean) =>
  call("PUT", path(id), { kept });
export const restoreArtifact = (id: string, n: number) =>
  call("POST", `${path(id)}/restore/${n}`);
export const deleteArtifact = (id: string) => call("DELETE", path(id));
