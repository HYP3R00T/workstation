// What to do where Linux does not let Workstation hold programs: bubblewrap, which keeps agents in their fence, and the
// sandbox round the desktop app's page. Both need user namespaces, which some systems keep from ordinary programs. For
// Core, its command and the desktop app alike, so that all say the same. scripts/install.sh says it once more, in its own words.

export type FenceHelp = {
  title: string;
  text: string;
  /** For the owner to run in a terminal. */
  commands?: string[];
};

/** What keeps user namespaces from ordinary programs: Ubuntu's rules, or a setting of the kernel. */
export type Blocked =
  | "apparmor"
  | "kernel.unprivileged_userns_clone"
  | "user.max_user_namespaces";

/** `read` gives a file's text, or undefined when it is not there. */
export function blockedBy(
  read: (path: string) => string | undefined,
): Blocked | undefined {
  const at = (path: string) => read(`/proc/sys/${path}`)?.trim();
  if (at("kernel/unprivileged_userns_clone") === "0")
    return "kernel.unprivileged_userns_clone";
  if (at("user/max_user_namespaces") === "0") return "user.max_user_namespaces";
  if (at("kernel/apparmor_restrict_unprivileged_userns") === "1")
    return "apparmor";
  return undefined;
}

/** Turns on the setting that is off, for good. */
const switchOn = (setting: Exclude<Blocked, "apparmor">): string[] => [
  `echo ${setting}=${setting.startsWith("user.") ? 15000 : 1} | sudo tee /etc/sysctl.d/90-user-namespaces.conf`,
  "sudo sysctl --system",
];

const WHY = "It keeps agents away from your keys and sign-ins.";

/** Why there is no fence. `said` is what bubblewrap answered; without it there is no bubblewrap. */
export function fenceHelp(
  said: string | undefined,
  blocked?: Blocked,
): FenceHelp {
  if (said === undefined)
    return {
      title: "Bubblewrap is missing",
      text: `${WHY} Install the package bubblewrap with your system's package manager.`,
    };
  const title = "Your system blocks bubblewrap";
  if (blocked === undefined)
    return { title, text: `${WHY} It does not start here: ${said}` };
  return {
    title,
    text: `${WHY} To allow it, run this in a terminal:`,
    commands:
      blocked === "apparmor"
        ? [
            "sudo apt install apparmor-profiles",
            "sudo ln -sf /usr/share/apparmor/extra-profiles/bwrap-userns-restrict /etc/apparmor.d/",
            "sudo apparmor_parser -r /etc/apparmor.d/bwrap-userns-restrict",
          ]
        : switchOn(blocked),
  };
}

const WINDOW = "Your system blocks the desktop app";
const SANDBOX =
  "Its page runs in a sandbox, and your system does not let it make one.";

/** Why the desktop app does not open. `profile` is the file with the permission that Ubuntu asks for. */
export const windowHelp = (blocked: Blocked, profile: string): FenceHelp => ({
  title: WINDOW,
  text: `${SANDBOX} To allow it, run this in a terminal:`,
  commands:
    blocked === "apparmor"
      ? [
          `sudo cp '${profile}' /etc/apparmor.d/workstation-desktop`,
          "sudo apparmor_parser -r /etc/apparmor.d/workstation-desktop",
        ]
      : switchOn(blocked),
});

/** All of it as plain text, for a terminal or a plain dialog. */
export const helpText = ({ title, text, commands = [] }: FenceHelp): string =>
  [`${title}. ${text}`, ...commands.map((line) => `  ${line}`)].join("\n");
