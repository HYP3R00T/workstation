// The coordinator opens in the main area like any conversation; its launchers in the rail and the command palette
// only need to know who it is, whether it is showing, and how to open it or go back.
import type { CoordinatorProfile } from "@workstation/protocol";
import type { Shell } from "@/app/shell.tsx";

export type CoordinatorControl = {
  profile: CoordinatorProfile | undefined;
  /** Whether the main area shows the coordinator now. */
  isOpen: (shell: Shell) => boolean;
  /** Opens the coordinator, or, when it is showing, goes back to what was open before. */
  toggle: (shell: Shell) => void;
  /** Leaves the coordinator for what was open before it, staying under Projects. */
  leave: (shell: Shell) => void;
};
