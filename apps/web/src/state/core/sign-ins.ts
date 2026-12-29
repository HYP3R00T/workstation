// New sign-ins that wait until the owner allows them here, and browsers that ask to be signed in, as Core's live line
// tells them (Preferences › Connect a device, and features/settings/account/SignInAsks.tsx).
import type { Session, SignInAsk } from "@workstation/protocol";
import { useSyncExternalStore } from "react";

let waiting: readonly Session[] = [];
let asks: readonly SignInAsk[] = [];
const listeners = new Set<() => void>();

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export function showSignIns(
  next: readonly Session[],
  asking: readonly SignInAsk[],
): void {
  if (next.length > 0 || waiting.length > 0) waiting = next;
  if (asking.length > 0 || asks.length > 0) asks = asking;
  for (const listener of listeners) listener();
}

export const useSignIns = () => useSyncExternalStore(subscribe, () => waiting);
export const useSignInAsks = () => useSyncExternalStore(subscribe, () => asks);
