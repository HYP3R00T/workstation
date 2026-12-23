// The files that decide what runs later outside the fence, as the owner: the settings of the desktop, start files of
// shells, services, and folders whose programs the owner calls by name. An agent that writes one gets out of the fence
// with whatever reads it next, so agents and studios can only read them. The rest of the home folder stays open, for
// what tools keep there.
//
// See docs/designs/safety.md for what of this kind stays open, and why.
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { basename, delimiter, dirname, join, resolve } from "node:path";
import { realSync, STARTS, startFiles, within } from "./guard.ts";

/** Folders read by the desktop, systemd and D-Bus on every computer. One that is not there yet is made, empty. */
const MADE = [
  ".config/autostart",
  ".config/environment.d",
  ".config/systemd",
  ".local/bin",
  ".local/share/applications",
  ".local/share/dbus-1",
  ".local/share/systemd",
];

/** Hyprland as Omarchy sets it up looks for each of its files here first, in this order. */
const HYPRLAND = [".local/state/hypr", ".local/state/default"];
const HYPRLAND_TOO = [".config/default", ".config/hypr"];

/** Folders of settings that name programs to run. */
const FOLDERS = [
  // The desktop, its bar and its start.
  ...[".config/omarchy", ".local/state/omarchy", ".config/uwsm"],
  ...[".config/sway", ".config/i3", ".config/niri", ".config/waybar"],
  ...[".config/kglobalaccel", ".config/plasma-workspace"],
  // Shells and terminals.
  ...[".zsh", ".oh-my-zsh", ".config/zsh", ".config/fish", ".bashrc.d"],
  ...[".config/alacritty", ".config/foot", ".config/ghostty", ".config/kitty"],
  ...[".config/wezterm", ".config/tmux", ".tmux", ".config/direnv"],
  ...[".config/atuin", ".config/mise"],
  // Editors and what is opened with them.
  ...[".vim", ".config/nvim", ".local/share/nvim", ".config/emacs", ".emacs.d"],
  ...[
    ".config/helix",
    ".config/zed",
    ".config/Code/User",
    ".vscode/extensions",
  ],
  ...[".config/yazi", ".config/lazygit", ".config/mpv"],
  // Git, ssh, and agents that run in a terminal.
  ...[".config/git", ".ssh", ".claude/hooks", ".pi/agent/extensions"],
  // Programs called by name.
  ...["bin", ".cargo/bin", ".deno/bin", ".bun/bin", "go/bin"],
  ".local/share/pnpm/bin",
];

const FILES = [
  ...[".bashrc", ".bash_profile", ".bash_login", ".bash_logout", ".profile"],
  ...[".bash_aliases", ".inputrc", ".zshenv", ".zprofile", ".zshrc", ".zlogin"],
  ...[".zlogout", ".xprofile", ".xinitrc", ".xsession", ".xsessionrc"],
  ...[".tmux.conf", ".vimrc", ".gvimrc", ".emacs", ".gdbinit", ".envrc"],
  ...[".gitconfig", ".config/starship.toml", ".config/mimeapps.list"],
  ...[".config/xdg-terminals.list", ".claude/settings.json"],
  ...[".gnupg/gpg.conf", ".gnupg/gpg-agent.conf"],
];

/** In a folder that is closed, what programs must write all the same: ssh notes each computer it meets. */
const OPEN = [".ssh/known_hosts"];

/** Where a tool agents use each day puts programs it installs. What the owner then calls by name lies there too. */
const INSTALLED = [".local/share/mise"];

/** Colours, often a link to the project that a theme is made in, which goes on being worked on. */
const COLOURS = "themes";

/** Where files are looked into for others that they read. */
const SETTINGS = [".config", ".zsh", ".tmux", ".vim", ".bashrc.d", ".ssh"];

const isFolder = (path: string) =>
  statSync(path, { throwIfNoEntry: false })?.isDirectory() === true;
const isFile = (path: string) =>
  statSync(path, { throwIfNoEntry: false })?.isFile() === true;

/** The folders of the owner's on PATH, but those a tool must change or a project brings. */
const called = (home: string): string[] =>
  (process.env.PATH ?? "").split(delimiter).filter(
    (path) =>
      path !== home &&
      within(path, home) &&
      !path.includes("/node_modules/") &&
      !existsSync(join(path, "store")) && // pnpm's older place for programs, with all packages in it.
      !INSTALLED.some((name) => within(path, join(home, name))),
  );

const NAMES_ANOTHER =
  /(?:^|[\s;&|({])(?:source|\.|include|dofile|loadfile|path\s*=)(?=[\s("'])/i;

/** The files that a start file reads in turn, where it names them by a path in the home folder. */
function readBy(file: string, home: string): string[] {
  let text: string;
  try {
    text = readFileSync(file, "utf8");
  } catch {
    return [];
  }
  return text
    .split("\n")
    .flatMap((line) =>
      NAMES_ANOTHER.test(line)
        ? [
            ...line
              .replace(/os\.getenv\(["']HOME["']\)\s*\.\.\s*["']/g, "~")
              .matchAll(/(?:~|\$HOME|\$\{HOME\}|\/)(?:\/?[\w.@+-]+)+/g),
          ]
            .map(([path]) => path.replace(/^(?:~|\$HOME|\$\{HOME\})/, home))
            .filter((path) => within(path, home) && isFile(path))
        : [],
    );
}

/** What a folder of settings holds: its text files, and where its links lead. */
function inside(folder: string, home: string, depth = 3): string[] {
  if (basename(folder) === COLOURS) return [];
  try {
    return readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
      const path = join(folder, entry.name);
      if (entry.isSymbolicLink())
        return [resolve(folder, readlinkSync(path))].filter(
          (to) => within(to, home) && existsSync(to),
        );
      if (entry.isDirectory())
        return depth === 0 ? [] : inside(path, home, depth - 1);
      return /(?:\.(?:sh|bash|zsh|lua|conf|vim)|^config)$/.test(entry.name)
        ? [path]
        : [];
    });
  } catch {
    return [];
  }
}

function look(home: string): { readOnly: string[]; open: string[] } {
  const at = (names: readonly string[]) =>
    names.map((name) => join(home, name));
  const folders = [
    ...at([...MADE, ...HYPRLAND, ...HYPRLAND_TOO, ...FOLDERS]),
    ...called(home),
  ].filter(isFolder);
  const flags = (() => {
    try {
      return readdirSync(join(home, ".config"))
        .filter((name) => name.endsWith("-flags.conf"))
        .map((name) => join(home, ".config", name));
    } catch {
      return [];
    }
  })();
  const found = new Set<string>();
  const add = (path: string) => {
    const real = realSync(path);
    if (found.has(real) || real === home || !within(real, home)) return;
    found.add(real);
    if (isFile(real)) for (const next of readBy(real, home)) add(next);
  };
  for (const path of [...at(FILES), ...flags].filter(isFile)) add(path);
  for (const folder of folders) {
    add(folder);
    // Only settings: what else a folder holds, such as an editor's extensions, names no file elsewhere.
    if (SETTINGS.some((name) => within(folder, join(home, name))))
      for (const path of inside(folder, home)) add(path);
  }
  // One in a folder that is closed is closed already.
  const readOnly = [...found].filter(
    (path) =>
      ![...found].some((other) => other !== path && within(path, other)),
  );
  return { readOnly, open: at(OPEN).filter(isFile).map(realSync) };
}

let last:
  | { at: number; home: string; found: ReturnType<typeof look> }
  | undefined;

startFiles.now = () => {
  const home = realSync(homedir());
  if (last?.home !== home || Date.now() - last.at > 30_000)
    last = { at: Date.now(), home, found: look(home) };
  return last.found;
};

/** zsh reads each of these that is there. None takes the place of another, or of the computer's own. */
const ZSH = [".zshenv", ".zprofile", ".zshrc", ".zlogin", ".zlogout"];

/**
 * Makes what is not there yet and could be put there by an agent, since the fence can close only what exists: a mount
 * needs a place, also one that only the fence shows. Only what changes nothing for the owner's programs is made: empty
 * folders, and for someone who uses zsh its empty files. Not `~/.gitconfig`, to which git would write from then on in
 * place of `~/.config/git/config`, nor `~/.inputrc` or a start file of bash, which hide others.
 */
export function makeStarts(home = homedir()): void {
  const has = (name: string) => existsSync(join(home, name));
  const files = ZSH.some(has) ? ZSH : [];
  const hyprland = has(".config/hypr") ? [...HYPRLAND, ".config/default"] : [];
  for (const name of [...MADE, ...hyprland])
    try {
      mkdirSync(join(home, name), { recursive: true });
    } catch {
      // Something else has the name, or the home folder cannot be changed.
    }
  for (const name of files)
    try {
      writeFileSync(join(home, name), "", { flag: "wx" });
    } catch {
      // It is there.
    }
  last = undefined;
}

const REFUSED =
  /Read-only file system|EROFS|os error 30\b|Device or resource busy|EBUSY/i;

/** Said after a command that was refused such a file, so that the agent shows the change instead of looking on. */
export function whyClosed(command: string, output: string): string | undefined {
  if (!REFUSED.test(output)) return undefined;
  const home = homedir();
  const { readOnly } = startFiles.now();
  const named = `${command}\n${output}`.match(/(?:~|\$HOME|\/)[^\s'"`:;,)(]*/g);
  const path = named
    ?.map((one) => realSync(one.replace(/^(?:~|\$HOME)(?=\/|$)/, home)))
    .find((one) =>
      readOnly.some((closed) => within(one, closed) || within(closed, one)),
    );
  return path === undefined || path === dirname(home) || path === "/"
    ? undefined
    : `[${path} is out of reach. ${STARTS}]`;
}
