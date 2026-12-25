// Where the toasts (state/notice.ts) stand: over the foot of the window, on the right, clear of the message box. A
// browser that asks to sign in (SignInAsks.tsx) comes over them.
import { Toaster } from "@workstation/ui";

export const Toasts = () => <Toaster className="bottom-10 max-sm:bottom-16" />;
