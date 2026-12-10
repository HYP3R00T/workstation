/** Sign this browser out of Core and go back to the sign-in page. */
export async function signOut(): Promise<void> {
  await fetch("/api/logout", { method: "POST" }).catch(() => undefined);
  window.location.assign("/");
}
