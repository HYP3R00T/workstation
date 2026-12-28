// Where the toasts (state/news/notice.ts) stand: over the foot of the window, on the right, clear of the message box. A
// browser that asks to sign in (SignInAsks.tsx) comes over them.
import { Toaster } from "@workstation/ui";
import { noticeList, unlist } from "@/state/news/notice-list.ts";

/** Closing one clears it from the bell's list too, but for a version that waits: that is still to be done. */
function dismissed(id: string): void {
  const item = noticeList.get().find((one) => one.id === id);
  if (item?.opens !== "restart" && item?.opens !== "update") unlist([id]);
}

export const Toasts = () => (
  <Toaster className="bottom-10 max-sm:bottom-16" onDismiss={dismissed} />
);
