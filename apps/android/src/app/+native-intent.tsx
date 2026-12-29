// What opened the app, before the router reads it. A link that connects this phone holds a code, so it never becomes a
// place in the app.
import {
  CONNECT_PAGE,
  CONNECT_SCHEME,
} from "@workstation/protocol/connect-link";
import { incoming, readLink } from "@/lib/links";

export function redirectSystemPath({
  path,
  initial,
}: {
  path: string;
  initial: boolean;
}): string | null {
  // Workstation Dev has a scheme of its own (app.config.ts).
  const link = path.replace(/^workstation-dev:/, "workstation:");
  if (!link.startsWith(CONNECT_PAGE) && !link.startsWith(CONNECT_SCHEME))
    return path;
  incoming.set(readLink(link));
  return initial ? "/" : null;
}
