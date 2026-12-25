// The coordinator's own Preferences page, in two halves. On the left, its settings: who it is (avatar and name), its
// Admin mode, its folder, its persona and operating text (files in that folder), its workspace folders and tools. On the
// right, the whole prompt it receives, assembled live, which follows what is typed on the left before it is saved.
// Changes save as they are made, like the rest of Preferences; clearing its conversation is the destructive icon at the
// top.
// Its colour is not its own: the app's accent colour is global.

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
