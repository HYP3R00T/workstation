// The coordinator's own Preferences page, in two halves. On the left, its settings: who it is (its name and its face: shape, eyes and colour), its
// Admin mode, its folder, its persona and operating text (files in that folder), its workspace folders and tools. On the
// right, the whole prompt it receives, assembled live, which follows what is typed on the left before it is saved.
// Changes save as they are made, like the rest of Preferences; clearing its conversation is the destructive icon at the
// top.

import type { CoordinatorProfile, Workspace } from "@workstation/protocol";
import type { PreferenceTab } from "@workstation/protocol/settings";
import { ProfileForm } from "./ProfileForm.tsx";

export function CoordinatorPreferences({
  profile,
  workspace,
  onTab,
}: {
  profile: CoordinatorProfile | undefined;
  workspace?: Workspace | undefined;
  /** Opens another Preferences page: the Agents page, where her profile is. */
  onTab?: ((tab: PreferenceTab) => void) | undefined;
}) {
  if (profile === undefined) return null;
  return <ProfileForm profile={profile} workspace={workspace} onTab={onTab} />;
}
