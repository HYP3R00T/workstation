import { call } from "@/lib/api.ts";
/** Sign this browser out of Core and go back to the sign-in page. */
export async function signOut(): Promise<void> {
  await call("POST", "/api/logout");
  window.location.assign("/");
}
