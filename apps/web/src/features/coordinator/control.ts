// Athena opens like any conversation; the command palette's launchers only need to know how to open her, in the main
// pane or beside it.
import type { Shell } from "@/app/shell-context.ts";

export type CoordinatorControl = {
  /** Opens the coordinator in the main pane. */
  open: (shell: Shell) => void;
  /** Opens the coordinator beside the conversation in the main pane (in it when there is none), or closes it there. */
  openSide: (shell: Shell) => void;
};
