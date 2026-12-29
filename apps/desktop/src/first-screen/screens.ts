// The first screen's words: what is the matter with Workstation on this computer, and what the one button does.
import type { FenceHelp } from "@workstation/protocol/fence-help";
import type { Screen } from "../bridge.ts";
import type { Status, Step } from "../core/command.ts";

export const looking: Screen = {
  title: "Workstation",
  text: "",
  busy: { text: "Opening" },
};

/** The README and the notes of every release say the same. */
const ALPHA =
  "Workstation is an early alpha. It changes often and things will break. It is used daily on one Linux computer (Arch); other systems are barely tested. Try it, but do not depend on it yet.";

/** Without `size` this app came without the package it could install. */
export const missing = (size: number | undefined): Screen =>
  size === undefined
    ? {
        title: "Workstation is not installed",
        text: "This app is a window on Workstation, and came without it. Install Workstation first, then look again.",
        button: { label: "Look again", deed: "look" },
      }
    : {
        title: "Install Workstation",
        text: `It works in the background on this computer, also when this window is closed. It goes in your home folder and needs no password. The download is ${Math.round(size / 1e6)} MB.`,
        note: ALPHA,
        button: { label: "Install", deed: "install" },
      };

/** Without the fence nothing is installed: agents could answer the owner's cards. */
export const unfenced = (help: FenceHelp): Screen => ({
  ...help,
  button: { label: "Look again", deed: "look" },
});

export const stopped: Screen = {
  title: "Workstation is stopped",
  text: "Your agents rest until you start it. Nothing is lost.",
  button: { label: "Start", deed: "start" },
};

/** Without a button: there is nothing to do but wait, and `workstation start` refuses until it is over. */
export const updating: Screen = {
  title: "Updating Workstation",
  text: "It opens again by itself.",
  busy: { text: "Moving to the new version" },
};

/** Whether Core is away for an update, and comes back by itself. */
export const isBetween = (status: Status): boolean =>
  status.updating === true && !status.core.running;

export const notOpened: Screen = {
  title: "Workstation did not open",
  text: "Look again in a moment.",
  button: { label: "Look again", deed: "look" },
};

export const crashed: Screen = {
  title: "The page stopped",
  text: "Workstation itself works on. Open the page again.",
  button: { label: "Open again", deed: "look" },
};

export const failed = (screen: Screen, problem: unknown): Screen => {
  const { busy: _busy, ...rest } = screen;
  return {
    ...rest,
    problem: problem instanceof Error ? problem.message : String(problem),
  };
};

/** Why the page cannot open, or undefined when it can. `protocol` is what this app speaks. */
export function screenOf(
  status: Status,
  protocol: number,
  size: number | undefined,
): Screen | undefined {
  if (status.protocol !== protocol)
    return {
      title:
        status.protocol > protocol
          ? "This app is older than Workstation"
          : "Workstation is older than this app",
      text: "They no longer understand each other. In a terminal, run: workstation update",
      button: { label: "Look again", deed: "look" },
    };
  if (status.core.running) return undefined;
  return status.core.installed === undefined ? missing(size) : stopped;
}

const STEPS: Record<string, string> = {
  packages: "Getting what it is built from",
  pack: "Putting it together",
  download: "Downloading",
  unpack: "Unpacking",
  copy: "Putting it in place",
  try: "Trying it",
  start: "Starting",
};

export const during = (screen: Screen, { step, done, total }: Step): Screen => {
  const { problem: _problem, ...rest } = screen;
  return {
    ...rest,
    busy: {
      text: STEPS[step] ?? "Installing",
      ...(done === undefined || !total ? {} : { part: done / total }),
    },
  };
};
