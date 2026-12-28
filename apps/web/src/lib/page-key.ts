// The key that shows Core a change comes from this page. The sign-in's cookie goes to every port of this computer, so
// also to a page an agent serves; this key is kept for this address only (safety/auth/auth.ts in Core).
import type { PageKey, Session } from "@workstation/protocol";
import { PAGE_KEY, PAGE_KEY_PATH } from "@workstation/protocol/names";

const KEPT = "workstation.page";

type Kept = { session: string; key: string; held?: boolean };

function kept(): Kept | undefined {
  try {
    return JSON.parse(localStorage.getItem(KEPT) ?? "null") ?? undefined;
  } catch {
    return undefined;
  }
}

/** The headers for a request that changes something. */
export const pageHeaders = (): Record<string, string> => ({
  [PAGE_KEY]: kept()?.key ?? "",
});

/**
 * Has Core hold this page's key, the first time a sign-in's page opens. False when another address was first. The key is
 * kept before Core hears of it, so a page that closes or reloads in between does not lose it, and with it the sign-in.
 */
export async function holdKey({ id }: Session): Promise<boolean> {
  const before = kept();
  if (before?.session === id && before.held) return true;
  const mine: Kept =
    before?.session === id ? before : { session: id, key: newKey() };
  localStorage.setItem(KEPT, JSON.stringify(mine));
  const response = await fetch(PAGE_KEY_PATH, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ key: mine.key } satisfies PageKey),
  });
  if (response.ok) {
    localStorage.setItem(KEPT, JSON.stringify({ ...mine, held: true }));
    return true;
  }
  // Another tab of this address may have been first, a moment ago.
  await new Promise((done) => setTimeout(done, 500));
  const now = kept();
  return response.status !== 409 || (now?.session === id && now.held === true);
}

const newKey = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(32)), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
