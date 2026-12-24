// Opening a preview of a change to Workstation's page, from Preferences › About. Core gives a link that works once, only
// to a page that is signed in.
import type { PreviewLink } from "@workstation/protocol";
import { request } from "@/lib/api.ts";
import { desktopApp } from "@/lib/desktop-app.ts";

/** Opens it beside this page. Resolves to a problem to show, or to a link when the browser held its tab back. */
export async function openPreview(
  id: string,
): Promise<{ problem?: string; link?: string }> {
  // Opened at once, as a browser holds back a window that comes later. The desktop app has a window for previews.
  const tab = desktopApp === undefined ? window.open("", "_blank") : undefined;
  const answer = await request<PreviewLink>(
    "POST",
    `/api/previews/${encodeURIComponent(id)}/open`,
  );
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
