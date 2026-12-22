// The key that shows Core a change comes from this page. The sign-in's cookie goes to every port of this computer, so
// also to a page an agent serves; this key is kept for this address only (auth/auth.ts in Core).
import type { PageKey, Session } from "@workstation/protocol";

const KEPT = "workstation.page";

function kept(): { session: string; key: string } | undefined {
  try {
    return JSON.parse(localStorage.getItem(KEPT) ?? "null") ?? undefined;
  } catch {
    return undefined;
  }
}

/** The headers for a request that changes something. */
export const pageHeaders = (): Record<string, string> => ({
  "x-workstation-page": kept()?.key ?? "",
});

/** Takes the key of a sign-in the first time its page opens. False when another address has it. */
export async function holdKey(session: Session): Promise<boolean> {
  if (kept()?.session === session.id) return true;
  const response = await fetch("/api/session/page", { method: "POST" });
  if (response.ok) {
    const { key } = (await response.json()) as PageKey;
    localStorage.setItem(KEPT, JSON.stringify({ session: session.id, key }));
    return true;
  }
  // Another tab of this address may have taken it a moment ago.
  await new Promise((done) => setTimeout(done, 500));
  return response.status !== 409 || kept()?.session === session.id;
}
