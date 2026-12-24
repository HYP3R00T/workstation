// Opening a preview of a change to Workstation: from its button in Preferences › About, and from a link to it, such as the
// one Athena sends. Core gives a link that works once, only to a page that is signed in.
import type { PreviewLink } from "@workstation/protocol";
import { request } from "@/lib/api.ts";
import { desktopApp } from "@/lib/desktop-app.ts";
import { DEV_FROM } from "@/lib/dev.ts";
import { notify } from "./notice.ts";

const linkTo = (id: string) =>
  request<PreviewLink>("POST", `/api/previews/${encodeURIComponent(id)}/open`);

/** Opens it beside this page. Resolves to a problem to show, or to a link when the browser held its tab back. */
export async function openPreview(
  id: string,
): Promise<{ problem?: string; link?: string }> {
  // Opened at once, as a browser holds back a window that comes later. The desktop app has a window for previews.
  const tab = desktopApp === undefined ? window.open("", "_blank") : undefined;
  const answer = await linkTo(id);
  if (!answer.ok) {
    tab?.close();
    return { problem: answer.problem };
  }
  if (tab === undefined) window.open(answer.value.url);
  else if (tab === null) return { link: answer.value.url };
  else {
    tab.opener = null;
    tab.location.href = answer.value.url;
  }
  return {};
}

/** Follows a link to it that this page was opened by: a browser goes there in the same tab. */
export async function followPreview(id: string): Promise<void> {
  const answer = await linkTo(id);
  if (!answer.ok) notify({ text: answer.problem, isError: true });
  else if (desktopApp === undefined) window.location.assign(answer.value.url);
  else window.open(answer.value.url);
}

/**
 * The preview a link to this Workstation names, at whichever of its addresses. Not in Workstation Dev, where such a link
 * is to the installed one.
 */
export const previewOfLink = (href: string): string | undefined =>
  DEV_FROM !== undefined
    ? undefined
    : /^http:\/\/(?:127\.0\.0\.1|localhost):\d+\/#\/preview\/([a-z0-9]+)$/.exec(
        href,
      )?.[1];
