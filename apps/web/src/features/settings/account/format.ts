// Short labels for browsers that are signed in, or ask to be.
import type { Session } from "@workstation/protocol";

/** "Chrome on Linux" or "Desktop app on Linux" from a user agent; the full text stays in the tooltip. */
export function shortClient({
  client: userAgent,
  program,
  phone,
}: Pick<Session, "client"> & {
  program?: boolean | undefined;
  phone?: boolean | undefined;
}): string {
  if (program) return "Terminal";
  if (phone) return "Android app";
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

/** "482 913": a code to compare, in two halves. */
export const codeInTwo = (code: string): string =>
  `${code.slice(0, 3)} ${code.slice(3)}`;
