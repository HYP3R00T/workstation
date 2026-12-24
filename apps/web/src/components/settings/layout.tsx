// How a Preferences page is laid out, declared once so every page agrees. A page is "narrow" (a centred column, for
// forms of a few rows) or "wide" (the whole area, for pages that are tables, grids or lists). Inside a page every
// setting is a SettingsRow: the name on the left, then one control column of a fixed width, so all controls on a page
// share one right edge and one width. A setting has no reset of its own: what is set is the setting, and a page offers
// one reset for all of it.
import type { PreferenceTab } from "@workstation/protocol/settings";
import type { ReactNode } from "react";

export const PAGE_WIDTH: Record<PreferenceTab, "narrow" | "wide"> = {
  appearance: "wide",
  application: "narrow",
  keyboard: "wide",
  personalization: "wide",
  coordinator: "wide",
  memory: "narrow",
  runson: "narrow",
  providers: "wide",
  agentdefs: "wide",
  instructions: "wide",
  skills: "wide",
  tools: "wide",
  hooks: "wide",
  mcp: "wide",
  sound: "wide",
  computers: "wide",
  widgets: "wide",
  conversations: "narrow",
  advanced: "narrow",
  secrets: "narrow",
  studios: "narrow",
  about: "narrow",
};

/** The width of a narrow page; a project's settings page uses it too. */
export const NARROW = "mx-auto w-full max-w-3xl";

export function PageWidth({
  width,
  children,
}: {
  width: "narrow" | "wide";
  children: ReactNode;
}) {
  return (
    <div className={width === "narrow" ? NARROW : "w-full"}>{children}</div>
  );
}

// The row and the select are shared parts (packages/ui, preference-parts.tsx); they are named here too, where the
// pages have always found them.
export { CONTROL_WIDTH, SettingSelect, SettingsRow } from "@workstation/ui";
