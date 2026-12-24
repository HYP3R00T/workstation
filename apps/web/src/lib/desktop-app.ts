// The desktop app (apps/desktop) that shows this page; nothing in a browser.
import type { DesktopApp } from "@workstation/protocol";

export const desktopApp: DesktopApp | undefined =
  typeof window === "undefined"
    ? undefined
    : (window as { workstationDesktop?: DesktopApp }).workstationDesktop;
