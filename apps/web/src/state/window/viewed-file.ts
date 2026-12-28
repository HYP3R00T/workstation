// The file open beside its conversation, which any path in the app can open.

import { useContext, useSyncExternalStore } from "react";
import { useTools } from "./side-tools.ts";
import { FilesContext } from "./talk-context.ts";

type Viewing = { conversationId: number; path: string };

let viewing: Viewing | undefined;

const listeners = new Set<() => void>();

const set = (next: Viewing | undefined) => {
  viewing = next;
  for (const listen of listeners) listen();
};

/** The file the panel shows now, if any. */
export function useViewedFile(): Viewing | undefined {
  return useSyncExternalStore(
    (listen) => {
      listeners.add(listen);
      return () => listeners.delete(listen);
    },
    () => viewing,
  );
}

export const closeFile = () => set(undefined);

/** Shows a file of a conversation's project in the panel's viewer. */
export const showFile = (conversationId: number, path: string) =>
  set({ conversationId, path });

/** Opens a file of the current conversation's project in the panel; undefined outside a conversation. */
export function useOpenFile(): ((path: string) => void) | undefined {
  const conversationId = useContext(FilesContext);
  const tools = useTools();
  if (conversationId === undefined) return undefined;
  return (path) => {
    set({ conversationId, path });
    tools.open("files");
  };
}
