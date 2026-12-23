// Short labels for the list of signed-in browsers.
import type { Session } from "@workstation/protocol";

/** "Chrome on Linux" or "Desktop app on Linux" from a user agent; the full text stays in the tooltip. */
export function shortClient({
  client: userAgent,
  program,
}: Pick<Session, "client" | "program">): string {
  if (program) return "Terminal";
  const browser =
    [
      ["Electron/", "Desktop app"],
      ["Edg/", "Edge"],
      ["Firefox/", "Firefox"],
      ["Chrome/", "Chrome"],
      ["Safari/", "Safari"],
      ["curl/", "curl"],
      ["node", "Node.js"],
    ].find(([mark]) => userAgent.includes(mark as string))?.[1] ?? "Browser";
  const system =
    [
      ["Android", "Android"],
      ["iPhone", "iOS"],
      ["iPad", "iPadOS"],
      ["Mac OS X", "macOS"],
      ["Windows", "Windows"],
      ["Linux", "Linux"],
    ].find(([mark]) => userAgent.includes(mark as string))?.[1] ?? undefined;
  return system === undefined ? browser : `${browser} on ${system}`;
}
