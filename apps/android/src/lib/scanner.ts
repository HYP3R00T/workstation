// Google's scanner. It is no part of the app: Google Play services fetch it, which can take a while on a phone that has
// never used it.
import { phone } from "./phone";
import { createStore } from "./store";

/** So long nothing may come before it counts as failed. Google itself waits for ever, such as without internet. */
const STALLS_MS = 45_000;

export type Scanner =
  /** `part` is how much is here, from 0 to 1. */
  { state: "getting"; part?: number } | { state: "ready" | "missing" };

export const scanner = createStore<Scanner>({ state: "getting" });

let getting: Promise<void> | undefined;

/** Resolves when the scanner can be opened. Asking again after a failure tries again. */
export function getScanner(): Promise<void> {
  getting ??= fetchIt().catch((error: unknown) => {
    getting = undefined;
    scanner.set({ state: "missing" });
    throw error;
  });
  return getting;
}

async function fetchIt(): Promise<void> {
  scanner.set({ state: "getting" });
  let timer: ReturnType<typeof setTimeout> | undefined;
  let over = false;
  try {
    await new Promise<void>((resolve, reject) => {
      const wait = () => {
        clearTimeout(timer);
        timer = setTimeout(
          () => reject(new Error("Nothing came for too long.")),
          STALLS_MS,
        );
      };
      wait();
      phone
        .getScanner((part) => {
          if (over) return;
          wait();
          scanner.set({ state: "getting", part });
        })
        .then(resolve, reject);
    });
  } finally {
    over = true;
    clearTimeout(timer);
  }
  scanner.set({ state: "ready" });
}
